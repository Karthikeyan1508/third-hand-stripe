"""Pipeline check with fake Sarvam endpoints (no network, no key): turn flow, tool round trip, barge-in.
Run: uv run python test_voice.py"""
import asyncio
import json

import aiohttp

import sarvam
import store
import tempfile
from pathlib import Path

store.DB = Path(tempfile.mkdtemp()) / "t.db"
import voice  # noqa: E402  (after the temp DB so nothing touches the demo data)


class FakeBrowser:
    """The browser side of /voice: records what the server sends, plays viewer replies."""
    closed = False

    def __init__(self):
        self.out, self.audio, self.inbox = [], [], asyncio.Queue()

    async def send_json(self, m):
        self.out.append(m)
        if m["type"] == "command":  # the viewer answers every command
            self.inbox.put_nowait(aiohttp.WSMessage(aiohttp.WSMsgType.TEXT, json.dumps({"type": "result", "id": m["id"], "result": "ok"}), None))

    async def send_bytes(self, b):
        self.audio.append(b)

    def __aiter__(self):
        return self

    async def __anext__(self):
        return await self.inbox.get()


class FakeTTS:
    made = []

    def __init__(self, http, lang, on_audio):
        self.on_audio, self.lang, self.said, self.closed = on_audio, lang, [], False
        self.flushes = self.finals = 0
        FakeTTS.made.append(self)

    async def open(self): pass
    async def set_lang(self, lang): self.lang = lang
    def reset(self): self.flushes = self.finals = 0
    async def say(self, t): self.said.append(t)

    async def flush(self):
        self.flushes += 1
        await self.on_audio(b"\x01\x00" * 10)
        self.finals += 1

    async def wait_done(self, timeout=30): pass
    async def close(self): self.closed = True


class FakeSTT:
    def __init__(self, http, terms): self.q = asyncio.Queue()
    async def open(self): pass
    async def audio(self, pcm): pass
    async def close(self): pass

    async def events(self):
        while True:
            yield await self.q.get()


def script(rounds):
    """Fake chat_stream: each call plays the next scripted round of delta chunks."""
    it = iter(rounds)

    async def chat(http, messages, tools):
        chat.seen.append([m["role"] for m in messages])
        for d in next(it):
            yield {"delta": d, "finish_reason": None}
    chat.seen = []
    return chat


async def settle():
    await asyncio.sleep(0.05)


async def main():
    sarvam.TTS, sarvam.STT = FakeTTS, FakeSTT
    ws = FakeBrowser()
    v = voice.Voice(ws, None, "TH132-2411-0087")
    run = asyncio.create_task(v.run())
    await settle()
    assert ws.out[0]["type"] == "ready" and ws.out[0]["agent"] == "third-hand-stripe"
    assert "Ikorodu feed mill" in FakeTTS.made[0].said[0], FakeTTS.made[0].said  # greeting spoken with no LLM call

    spoken = FakeTTS.made[0].said[0]
    assert v.is_echo(spoken) and v.is_echo(spoken.lower().rstrip(".")), "greeting heard back must be dropped"
    assert not v.is_echo("zoom in") and not v.is_echo("show me the rear bearing please"), "real commands must pass"

    # turn with a tool call: spoken preamble, tool runs against the viewer, then the final sentence
    sarvam.chat_stream = script([
        [{"content": "Showing it. "}, {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "focus_part", "arguments": '{"part": "rear_'}}]},
         {"tool_calls": [{"index": 0, "function": {"arguments": 'bearing"}'}}]}],
        [{"content": "Here is the rear bearing. "}, {"content": "Anything else?"}],
    ])
    stt_q = v_stt(run, v)
    await stt_q.put({"event": "transcript.final", "text": "show me the rear bearing", "language": "en-IN"})
    await asyncio.sleep(0.3)
    cmds = [m for m in ws.out if m["type"] == "command"]
    assert cmds and cmds[0]["cmd"] == {"action": "focus", "part": "rear_bearing"}, ws.out
    said = FakeTTS.made[0].said
    assert said[1:] == ["Showing it.", "Here is the rear bearing.", "Anything else?"], said
    roles = [m["role"] for m in v.history]
    assert roles == ["user", "assistant", "tool", "assistant"], roles  # greeting trimmed: history starts on a user turn
    assert ws.out[-1] == {"type": "state", "state": "listening"} and any(m["type"] == "turn_done" for m in ws.out)

    # noise: one stray word is dropped before the LLM; an IGNORE reply is silent and leaves no history
    before, spoken_before = len(v.history), len(FakeTTS.made[0].said)
    await stt_q.put({"event": "transcript.final", "text": "hmm", "language": "en-IN"})
    sarvam.chat_stream = script([[{"content": "IGNORE"}]])
    await stt_q.put({"event": "transcript.final", "text": "so then he said we should leave", "language": "en-IN"})
    await asyncio.sleep(0.3)
    assert len(v.history) == before and len(FakeTTS.made[0].said) == spoken_before, (v.history[before:], FakeTTS.made[0].said)
    assert ws.out[-1] == {"type": "state", "state": "listening"}

    # barge-in while the LLM is mid-reply: turn cancelled, client told to clear, TTS socket replaced
    gate = asyncio.Event()

    async def slow(http, messages, tools):
        yield {"delta": {"content": "This is a long answer. "}, "finish_reason": None}
        await gate.wait()
        yield {"delta": {"content": "never spoken."}, "finish_reason": None}

    sarvam.chat_stream = slow
    await stt_q.put({"event": "transcript.final", "text": "tell me about bearings"})
    await settle()
    assert v.busy()
    await stt_q.put({"event": "vad.speech_start"})
    await settle()
    assert any(m["type"] == "clear" for m in ws.out)
    assert FakeTTS.made[0].closed and len(FakeTTS.made) >= 2
    assert v.history[-1] == {"role": "assistant", "content": "This is a long answer."}, v.history[-1]
    assert not v.busy()
    run.cancel()
    print("voice pipeline ok")


def v_stt(run, v):
    """Reach into the running session's fake STT queue."""
    for t in asyncio.all_tasks():
        c = t.get_coro()
        if getattr(c, "__qualname__", "") == "Voice.from_stt":
            return c.cr_frame.f_locals["stt"].q
    raise AssertionError("from_stt not running")


asyncio.run(main())
