"""One technician's voice session: browser mic -> Sarvam STT -> Sarvam LLM (tools) -> Sarvam TTS -> browser speaker.

Browser <-> server WebSocket /voice:
  browser -> server  binary: 16 kHz mono PCM16 in ~100 ms frames;  text: {"type":"result","id":n,"result":"..."}
  server -> browser  binary: 24 kHz mono PCM16 speech;  text: ready | state | you | agent | command | clear | turn_done | error
Latency choices: fast partials, 450 ms VAD silence, greeting needs no LLM, TTS socket kept warm, each sentence
is flushed to TTS as soon as the LLM finishes it, raw PCM out (no decoding in the browser).
Barge-in: VAD speech_start cancels the LLM turn, drops queued audio and replaces the TTS socket.
"""

import asyncio
import json
import logging
import re

import aiohttp
from aiohttp import web

import agent
import billing
import sarvam
import store

logger = logging.getLogger("third-hand.voice")

KEYTERMS = ([p.replace("_", " ") for p in agent.PARTS]
            + ["DE", "NDE", "drive end", "non-drive end", "6308-2Z-C3", "6208-2Z-C3", "megger", "wave spring", "lockout tagout", "Third Hand"])
SENTENCE = re.compile(r"(.+?[.!?।]+)(\s+|$)", re.S)
MAX_ROUNDS = 6  # LLM <-> tool round trips per user turn


def spoken(text: str) -> str:
    """The TTS reads symbols aloud: strip markdown the LLM slips in."""
    return re.sub(r"[*_`#>|]+", "", text).strip()


IGNORE = re.compile(r"\s*ignore\b", re.I)  # the LLM's word for "that was noise"
SHORT = {"yes", "no", "next", "back", "previous", "stop", "reset", "repeat", "again", "okay", "ok", "start", "explode", "left", "right", "up", "down"}  # one-word commands worth keeping

class Voice:
    def __init__(self, ws: web.WebSocketResponse, http: aiohttp.ClientSession, serial: str):
        self.ws, self.http = ws, http
        self.agent = agent.ThirdHand(serial)
        self.agent.send = self.to_viewer
        self.history: list[dict] = []
        self.lang = sarvam.tts_lang(sarvam.STT_LANG)
        self.tts: sarvam.TTS | None = None
        self.tts_lock = asyncio.Lock()
        self.turn: asyncio.Task | None = None
        self.replies: dict[int, asyncio.Future] = {}
        self.counter = 0
        self.speaking = False
        self.partial = ""
        self.opening = ""

    async def emit(self, **msg) -> None:
        if not self.ws.closed:
            await self.ws.send_json(msg)

    async def to_viewer(self, command: dict) -> str:
        """Run a 3D command in the browser and return its reply for the LLM."""
        self.counter += 1
        cid = self.counter
        fut = self.replies[cid] = asyncio.get_running_loop().create_future()
        await self.emit(type="command", id=cid, cmd=command)
        try:
            return await asyncio.wait_for(fut, 5)
        except asyncio.TimeoutError:
            return "viewer did not respond; describe the result verbally"
        finally:
            self.replies.pop(cid, None)

    async def on_audio(self, pcm: bytes) -> None:
        if not self.speaking:
            self.speaking = True
            await self.emit(type="state", state="speaking")
        if not self.ws.closed:
            await self.ws.send_bytes(pcm)

    async def get_tts(self) -> sarvam.TTS:
        async with self.tts_lock:
            if self.tts is None or self.tts.closed:
                t = sarvam.TTS(self.http, self.lang, self.on_audio)
                await t.open()
                self.tts = t
            await self.tts.set_lang(self.lang)
            return self.tts

    async def warm(self) -> None:
        try:
            await self.get_tts()
        except Exception as e:  # the next turn retries and reports the error itself
            logger.warning("TTS warm-up failed: %s", e)

    async def interrupt(self) -> None:
        """Barge-in: stop thinking and talking now, then warm a fresh TTS socket in the background."""
        if self.turn and not self.turn.done():
            self.turn.cancel()
        self.speaking = False
        await self.emit(type="clear")
        old, self.tts = self.tts, None
        if old:
            asyncio.create_task(old.close())
        asyncio.create_task(self.warm())
        await self.emit(type="state", state="listening")

    def busy(self) -> bool:
        return self.speaking or bool(self.turn and not self.turn.done())

    async def run(self) -> None:
        stt = sarvam.STT(self.http, KEYTERMS)
        await stt.open()
        await self.get_tts()  # warm before the greeting
        await self.emit(type="ready", agent=agent.AGENT_NAME)
        text = agent.greeting(self.agent.serial)
        self.history.append({"role": "assistant", "content": text})
        self.turn = asyncio.create_task(self.say_only(text))
        tasks = [asyncio.create_task(self.from_browser(stt)), asyncio.create_task(self.from_stt(stt))]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in done:
                t.result()  # a failed pump raises here and fails the session
        finally:
            for t in [*tasks, self.turn]:
                if t:
                    t.cancel()
            await stt.close()
            if self.tts:
                await self.tts.close()

    async def from_browser(self, stt: sarvam.STT) -> None:
        async for msg in self.ws:
            if msg.type == aiohttp.WSMsgType.BINARY:
                await stt.audio(msg.data)
            elif msg.type == aiohttp.WSMsgType.TEXT:
                m = json.loads(msg.data)
                if m.get("type") == "result" and (fut := self.replies.get(m.get("id"))) and not fut.done():
                    fut.set_result(str(m.get("result", "")))
                elif m.get("type") == "view" and isinstance(m.get("view"), dict):
                    self.agent.view = m["view"]  # what the technician has selected or highlighted on screen

    def is_echo(self, text: str) -> bool:
        """True when a transcript is the agent's own voice coming back through the speakers (no headset)."""
        words = set(re.findall(r"\w+", text.lower()))
        if len(words) < 3:
            return False  # short commands like "yes" or "zoom in" are never dropped
        said = [m["content"] for m in self.history[-6:] if m["role"] == "assistant" and m.get("content")] + [self.partial, self.opening]
        return any(len(words & set(re.findall(r"\w+", a.lower()))) / len(words) >= 0.8 for a in said)

    async def from_stt(self, stt: sarvam.STT) -> None:
        async for ev in stt.events():
            kind = ev.get("event")
            if kind == "vad.speech_start" and self.busy():
                await self.interrupt()
            elif kind == "transcript.partial":
                await self.emit(type="you", text=ev.get("text", ""), final=False)
            elif kind == "transcript.final":
                text = (ev.get("text") or "").strip()
                if not text:
                    continue
                if len(text.split()) < 2 and text.lower().strip(" .,!?") not in SHORT:
                    logger.info("dropped noise: %s", text)
                    continue
                if self.is_echo(text):
                    logger.info("dropped echo: %s", text)
                    continue
                self.lang = sarvam.tts_lang(ev.get("language") or sarvam.STT_LANG)
                await self.emit(type="you", text=text, final=True)
                if self.turn and not self.turn.done():
                    self.turn.cancel()
                self.turn = asyncio.create_task(self.respond(text))
            elif kind == "error":
                logger.warning("STT error: %s", ev)
                if ev.get("is_fatal"):
                    raise RuntimeError(f"speech-to-text: {ev.get('message')}")

    async def say_only(self, text: str) -> None:
        self.opening = text  # not in history, but the speakers can still echo it
        await self.emit(type="agent", text=text)
        tts = await self.get_tts()
        tts.reset()
        await tts.say(text)
        await tts.flush()
        await self.finish(tts)

    async def finish(self, tts: sarvam.TTS) -> None:
        await tts.wait_done()
        self.speaking = False
        await self.emit(type="turn_done")
        await self.emit(type="state", state="listening")

    async def respond(self, user_text: str) -> None:
        said, self.partial = "", ""  # said: finished rounds; partial: the round being streamed (kept if interrupted)
        try:
            self.speaking = False
            await self.emit(type="state", state="thinking")
            await self.emit(type="agent", text="")
            self.history.append({"role": "user", "content": user_text})
            tts = await self.get_tts()
            tts.reset()
            for _ in range(MAX_ROUNDS):
                content, calls = await self.llm_round(tts, said)
                if content == "IGNORE" and not said:
                    self.history.pop()  # noise: forget it ever happened
                    await self.emit(type="agent", text="")
                    await self.emit(type="state", state="listening")
                    return
                if not calls:
                    self.history.append({"role": "assistant", "content": content})
                    self.partial = ""
                    break
                results = [await self.agent.call(c["function"]["name"], _args(c)) for c in calls]
                self.history.append({"role": "assistant", "content": content or None, "tool_calls": calls})
                self.history += [{"role": "tool", "tool_call_id": c["id"], "content": r} for c, r in zip(calls, results)]
                said, self.partial = f"{said} {content}".strip(), ""
            await self.finish(tts)
        except asyncio.CancelledError:  # barge-in or a newer utterance: keep what was said so far
            if self.partial.strip():
                self.history.append({"role": "assistant", "content": self.partial.strip()})
            raise
        except Exception as e:
            logger.exception("turn failed")
            await self.emit(type="error", message=str(e))
            await self.emit(type="state", state="listening")
        finally:
            del self.history[:-30]
            while self.history and self.history[0]["role"] != "user":
                del self.history[0]  # never start on an orphaned assistant/tool message

    async def llm_round(self, tts: sarvam.TTS, said: str) -> tuple[str, list[dict]]:
        """Stream one completion; speak each finished sentence immediately. Returns (text, tool_calls)."""
        messages = [{"role": "system", "content": self.agent.instructions + self.agent.screen()}, *self.history]
        text, pending, calls = "", "", {}
        async for choice in sarvam.chat_stream(self.http, messages, agent.TOOLS):
            delta = choice.get("delta") or {}
            for tc in delta.get("tool_calls") or []:
                c = calls.setdefault(tc.get("index", 0), {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
                c["id"] = tc.get("id") or c["id"]
                fn = tc.get("function") or {}
                c["function"]["name"] += fn.get("name") or ""
                c["function"]["arguments"] += fn.get("arguments") or ""
            if piece := delta.get("content"):
                text += piece
                if IGNORE.match(text):
                    break  # not addressed to us: say nothing
                pending += piece
                self.partial = text
                await self.emit(type="agent", text=f"{said} {text}".strip())
                while m := SENTENCE.match(pending):
                    if s := spoken(m.group(1)):
                        await tts.say(s)
                        await tts.flush()  # first audio starts after the first sentence, not the whole reply
                    pending = pending[m.end():]
        if IGNORE.match(text):
            return "IGNORE", []
        if s := spoken(pending):
            await tts.say(s)
            await tts.flush()
        return text.strip(), [{**c, "id": c["id"] or f"call_{i}"} for i, c in sorted(calls.items())]


def _args(call: dict) -> dict:
    try:
        return json.loads(call["function"]["arguments"] or "{}")
    except json.JSONDecodeError:
        return {}


async def bill(sid: int, outcome: str) -> None:
    """Close the session record and meter its repair-minutes to the maker (billing rules live in store/billing)."""
    minutes = await asyncio.to_thread(store.end_session, sid, outcome)
    try:
        metered = await asyncio.to_thread(billing.meter_minutes, sid, minutes)
        logger.info("session %s: %s billable minutes (metered=%s)", sid, minutes, metered)
    except Exception as e:  # minutes stay in the store; re-send later with the same identifier
        logger.warning("meter event failed for session %s: %s", sid, e)
