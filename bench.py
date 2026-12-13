"""Latency check against the live Sarvam APIs (needs SARVAM_API_KEY in .env.local). Run: uv run python bench.py

Per prompt: LLM time to first token, time until the first sentence is out, and TTS time to first audio chunk.
Text goes in directly, so STT latency (see `session.end` / partials in the STT docs) is not included."""
import asyncio
import statistics
import time

import aiohttp

import agent
import sarvam
import voice

PROMPTS = ["Show me the front bearing.", "What is the torque for the end shield bolts?", "The motor is running hot, what should I check?",
           "Two bearings, front and rear. Actually only the front one. Zoom in."]


async def one(http, prompt):
    t0, first_token, first_sentence, first_audio = time.perf_counter(), None, None, None
    got = asyncio.Event()

    async def on_audio(pcm):
        nonlocal first_audio
        if first_audio is None and first_sentence is not None:
            first_audio = time.perf_counter() - first_sentence
            got.set()

    tts = sarvam.TTS(http, "en-IN", on_audio)
    await tts.open()  # connection setup is paid once per session, not per turn
    text = ""
    a = agent.ThirdHand()
    async for choice in sarvam.chat_stream(http, [{"role": "system", "content": a.instructions}, {"role": "user", "content": prompt}], agent.TOOLS):
        delta = choice.get("delta") or {}
        if (piece := delta.get("content")) or delta.get("tool_calls"):
            first_token = first_token or time.perf_counter() - t0
        text += piece or ""
        if first_sentence is None and (m := voice.SENTENCE.match(text)):
            first_sentence = time.perf_counter()
            await tts.say(voice.spoken(m.group(1)))
            await tts.flush()
            break
    if first_sentence is not None:
        await asyncio.wait_for(got.wait(), 10)
    await tts.close()
    return first_token, first_sentence and first_sentence - t0, first_audio


async def main():
    async with aiohttp.ClientSession() as http:
        rows = [await one(http, p) for p in PROMPTS]
    for p, r in zip(PROMPTS, rows):
        print(f"{p[:44]:44} " + "  ".join(f"{x * 1000:6.0f} ms" if x else "     n/a" for x in r))
    print("columns: LLM first token | first sentence done | TTS first audio after sentence")
    ok = [r for r in rows if all(r)]
    if ok:
        print("median to first audio:", round(statistics.median(r[1] + r[2] for r in ok) * 1000), "ms (after the user's turn ends)")


asyncio.run(main())
