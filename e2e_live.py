"""Live end-to-end: synthesize a caller with Bulbul, stream it into /voice, print what happens. Needs the server running."""
import asyncio, base64, json, time, sys
import aiohttp
from dotenv import load_dotenv
import sarvam
load_dotenv(".env.local")

async def say(http, text):
    pcm = bytearray()
    async with http.ws_connect("wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true", headers=sarvam.headers()) as ws:
        await ws.send_json({"type": "config", "data": {"language_code": "en-IN", "speaker": sarvam.SPEAKER, "output_audio_codec": "linear16", "speech_sample_rate": 16000}})
        await ws.send_json({"type": "text", "data": {"text": text}}); await ws.send_json({"type": "flush"})
        async for m in ws:
            d = json.loads(m.data)
            if d["type"] == "audio": pcm += base64.b64decode(d["data"]["audio"])
            elif d["type"] == "event": break
            elif d["type"] == "error": raise RuntimeError(d)
    return bytes(pcm)

async def main(phrase):
    async with aiohttp.ClientSession() as http:
        pcm = await say(http, phrase)
        print(f"caller audio: {len(pcm)/32000:.1f}s")
        async with http.ws_connect("http://127.0.0.1:8000/voice?serial=TH132-2407-0193") as ws:
            t0 = None; spoke = 0; seen = set(); greeted = asyncio.Event()
            async def send():
                nonlocal t0
                await greeted.wait()  # let the greeting finish
                for i in range(0, len(pcm), 3200):
                    await ws.send_bytes(pcm[i:i+3200]); await asyncio.sleep(0.1)
                t0 = time.perf_counter()
                for _ in range(80): await ws.send_bytes(b"\0" * 3200); await asyncio.sleep(0.1)  # silence so VAD ends the turn
            task = asyncio.create_task(send())
            end = time.time() + 30
            first_you = None; last = ''
            while time.time() < end:
                try: m = await ws.receive(timeout=2)
                except asyncio.TimeoutError: continue
                now = (time.perf_counter() - t0) * 1000 if t0 else -1
                if m.type == aiohttp.WSMsgType.BINARY:
                    if not getattr(main, "fa", None): main.fa = now; print(f"  +{now:5.0f} ms FIRST AUDIO")
                elif m.type == aiohttp.WSMsgType.TEXT:
                    d = json.loads(m.data)
                    if d["type"] == "command": print(f"  +{now:5.0f} ms COMMAND {d['cmd']}"); await ws.send_json({"type": "result", "id": d["id"], "result": "ok"})
                    elif d["type"] == "you" and not d.get("final"):
                        if first_you is None and t0: first_you = now; print(f"  +{now:5.0f} ms first partial")
                    elif d["type"] == "agent":
                        if d.get("text") and "agent1" not in seen and t0: seen.add("agent1"); print(f"  +{now:5.0f} ms first LLM text: {d['text'][:50]}")
                        if d.get("text"): last = d["text"]
                    else: print(f"  +{now:5.0f} ms {d['type']} {d.get('state', '')} {str(d.get('text', ''))[:60]}")
                    if d["type"] == "error": break
                    if d["type"] == "turn_done" and not t0: greeted.set()
                    if d["type"] == "turn_done" and t0 and getattr(main, "fa", None): break
                else: break
            print('  FULL REPLY:', locals().get('last'))
            task.cancel()
asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "Show me the rear bearing."))
