"""Raw-protocol clients for Sarvam's realtime STT, streaming TTS and chat completions (one aiohttp session, no SDK).

STT  saaras:v4 over wss://api.sarvam.ai/speech-to-text-realtime/ws   (16 kHz mono linear16 in)
LLM  sarvam-105b-conversations, /v1/chat/completions, SSE stream with tool calls
TTS  bulbul:v4-flash over wss://api.sarvam.ai/text-to-speech/ws      (24 kHz linear16 out)
"""

import asyncio
import base64
import json
import logging
import os
import time
from typing import AsyncIterator, Callable

import aiohttp

logger = logging.getLogger("third-hand.sarvam")

HOST = "api.sarvam.ai"
STT_RATE, TTS_RATE = 16000, 24000
LLM_MODEL = os.getenv("SARVAM_MODEL", "sarvam-105b-conversations")
SPEAKER = os.getenv("SARVAM_SPEAKER", "simran_en_customer")  # must be valid for bulbul:v4-flash
STT_LANG = os.getenv("SARVAM_LANG", "en-IN")  # or "auto" to follow whatever the technician speaks
TTS_LANGS = {"hi-IN", "bn-IN", "ta-IN", "te-IN", "gu-IN", "kn-IN", "ml-IN", "mr-IN", "pa-IN", "od-IN", "en-IN"}


def headers() -> dict:
    return {"Api-Subscription-Key": os.environ["SARVAM_API_KEY"]}


def tts_lang(stt_code: str | None) -> str:
    """STT code -> a language Bulbul can speak (Odia differs: or-IN vs od-IN); anything else falls back to English."""
    code = "od-IN" if stt_code == "or-IN" else stt_code
    return code if code in TTS_LANGS else "en-IN"


class STT:
    """Realtime transcription. Server-side VAD marks turns, so there is no client endpointing code."""

    def __init__(self, http: aiohttp.ClientSession, keyterms: list[str]):
        self.http, self.keyterms = http, keyterms

    async def open(self) -> None:
        q = {
            "language_code": STT_LANG, "model": "saaras:v4", "stream_type": "fast",  # fast = lowest-latency partials
            "endpointing": "vad", "silence_duration_ms": 450, "threshold": 0.65, "min_speech_duration_ms": 300,
            "sample_rate": STT_RATE, "encoding": "linear16", "keyterms": json.dumps(self.keyterms),
        }
        self.ws = await self.http.ws_connect(f"wss://{HOST}/speech-to-text-realtime/ws", params=q, headers=headers())

    async def audio(self, pcm: bytes) -> None:
        await self.ws.send_json({"event": "audio_input", "audio": base64.b64encode(pcm).decode()})

    async def events(self) -> AsyncIterator[dict]:
        async for msg in self.ws:
            if msg.type == aiohttp.WSMsgType.TEXT:
                yield json.loads(msg.data)
        raise ConnectionError(f"speech-to-text closed (code {self.ws.close_code})")

    async def close(self) -> None:
        await self.ws.close()


class TTS:
    """One warm WebSocket. Text in sentence by sentence, raw PCM out. No cancel message exists: barge-in closes it."""

    def __init__(self, http: aiohttp.ClientSession, lang: str, on_audio: Callable[[bytes], object]):
        self.http, self.lang, self.on_audio = http, lang, on_audio
        self.last_audio = self.turn_start = time.monotonic()
        self.flushes = self.finals = 0
        self.closed = False

    def _config(self) -> dict:
        return {"type": "config", "data": {
            "language_code": self.lang, "speaker": SPEAKER, "output_audio_codec": "linear16",
            "speech_sample_rate": TTS_RATE, "min_buffer_size": 30, "enable_preprocessing": True,
        }}

    async def open(self) -> None:
        url = f"wss://{HOST}/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true"
        self.ws = await self.http.ws_connect(url, headers=headers())
        await self.ws.send_json(self._config())
        self._tasks = [asyncio.create_task(self._read()), asyncio.create_task(self._ping())]

    async def _read(self) -> None:
        try:
            async for msg in self.ws:
                if msg.type != aiohttp.WSMsgType.TEXT:
                    continue
                m = json.loads(msg.data)
                if m["type"] == "audio":
                    pcm = base64.b64decode(m["data"]["audio"])
                    self.last_audio = time.monotonic()
                    if pcm[:4] == b"RIFF":  # tolerate a WAV header on the first chunk
                        pcm = pcm[44:]
                    await self.on_audio(pcm)
                elif m["type"] == "event" and m["data"].get("event_type") == "final":
                    self.finals += 1
                elif m["type"] == "error":
                    logger.warning("TTS error: %s", m["data"])
        finally:
            self.closed = True

    async def _ping(self) -> None:  # the server drops sockets idle for 60 s
        while not self.closed:
            await asyncio.sleep(20)
            if not self.closed:
                await self.ws.send_json({"type": "ping"})

    async def set_lang(self, lang: str) -> None:
        if lang != self.lang:
            self.lang = lang
            await self.ws.send_json(self._config())

    async def say(self, text: str) -> None:
        await self.ws.send_json({"type": "text", "data": {"text": text}})

    async def flush(self) -> None:
        self.flushes += 1
        await self.ws.send_json({"type": "flush"})

    def reset(self) -> None:
        """Start of a turn: completion counts are per turn."""
        self.flushes = self.finals = 0
        self.turn_start = time.monotonic()

    async def wait_done(self, timeout: float = 30.0) -> None:
        """Until every flush has completed. Backstop if a completion event is missed: audio flowed, then went quiet."""
        end = time.monotonic() + timeout
        while self.finals < self.flushes and not self.closed and (now := time.monotonic()) < end:
            heard = self.last_audio > self.turn_start
            if (heard and now - self.last_audio > 1.0) or (not heard and now - self.turn_start > 8):
                break
            await asyncio.sleep(0.05)

    async def close(self) -> None:
        self.closed = True
        for t in self._tasks:
            t.cancel()
        await self.ws.close()


async def chat_stream(http: aiohttp.ClientSession, messages: list[dict], tools: list[dict]) -> AsyncIterator[dict]:
    """Yield each streamed choice ({delta, finish_reason}) of one completion."""
    body = {"model": LLM_MODEL, "messages": messages, "tools": tools, "tool_choice": "auto",
            "stream": True, "max_tokens": 400, "temperature": 0.3}
    async with http.post(f"https://{HOST}/v1/chat/completions", json=body, headers=headers()) as r:
        if r.status != 200:
            raise RuntimeError(f"Sarvam chat {r.status}: {(await r.text())[:300]}")
        async for raw in r.content:
            line = raw.decode().strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                return
            chunk = json.loads(data)
            if chunk.get("choices"):
                yield chunk["choices"][0]
