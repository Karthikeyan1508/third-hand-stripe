# Third Hand

Hands-free voice control of a 3D electric motor for mechanical technicians.
A voice agent (`voice.py`) built entirely on **Sarvam**: Saaras v4 realtime speech-to-text, the `sarvam-105b-conversations` LLM with tool calling, and Bulbul v4-flash text-to-speech, in English and the Indian languages. It drives a three.js viewer (`ui/`, React + Tailwind + shadcn/ui, light theme). The agent is named `third-hand-stripe`. One WebSocket joins the browser and the server; there is no LiveKit, no WebRTC and no third-party voice model.

**Pitch (Stripe x OpenAI):** Indian motor and pump exporters lose touch with machines once they ship to dealers in Africa, the Gulf and the EU. A QR sticker on each machine opens Third Hand for that serial. The technician talks; the agent drives the 3D model, troubleshoots from the manual, logs the fix, and orders the part. **Stripe** charges the buyer for parts (Checkout) and charges the maker per guided repair-minute (Billing meters), so no $75k licence is needed.

| | Voice agent | Drives a 3D model | Parts checkout | Usage-based price |
|---|---|---|---|---|
| Aquant (Roger) | yes | no | no | no, enterprise |
| iFixit FixBot | alpha | no | iFixit store | no, per seat |
| Help Lightning / TeamViewer | human expert | no | no | no, per licence |
| Partful / Documoto | no | yes | yes | no, monthly |
| **Third Hand** | yes | yes | yes (Stripe) | yes, per repair-minute |

## Stripe x OpenAI features

- **QR deep-link:** `/?serial=TH132-2407-0193` opens that machine, its site and repair history. The agent gets the serial and history in its prompt and mentions repeat failures. The maker dashboard prints a QR sticker per machine.
- **Parts checkout:** "order the bearing kit" makes the agent call `order_part`. Stripe Checkout (sandbox) creates a payment link, shown on screen as a QR code so the technician pays on a phone. The card flips to **PAID** when Stripe confirms, by webhook or by polling. The Part tab also has an Order button.
- **Business model, who pays what:** only the OEM, **Gulf Pump Services LLC** (Dubai), pays Third Hand. Its three buyers (A, B, C) just use it.
  1. A buyer purchases a machine, so the OEM is charged a **onboarding fee** on its saved card (Pump $100, Large pump $200, Compressor $300). The fee becomes a **Stripe credit grant** for metered usage.
  2. Every guided repair-minute a buyer's technician uses is a meter event for the OEM ($1.00 per minute) and burns its credits. Sessions under 30 s or that crash are free; others round up.
  3. At month end Stripe applies the credits to the usage invoice. Minutes beyond the credits are **overage**, billed to the OEM. Example: $100 of credits and 100 minutes means $0 due; 120 minutes means $20 due.
  4. The dashboard shows minutes per buyer (A, B, C). Whether the OEM charges its buyers is its own business; Third Hand never bills them.
- **Repair log:** the agent calls `log_repair(part, symptom, fix)` when a fix is done.
- **OEM dashboard** (`/?view=maker`): credits left and overage, usage per buyer, sell a machine (charges the onboarding fee), Stripe sign-up and top-up, invoices with credits applied, a demo-clock button that jumps to month end, top failing parts, the fleet with QR stickers, and recent repairs.

### Stripe setup (sandbox)

1. Sign in to the hackathon Stripe account, switch to **Sandbox**, and copy the test secret key (`sk_test_...`) into `.env.local` as `STRIPE_SECRET_KEY`. Live keys are ignored on purpose.
2. Create the meter, the $1/minute metered price and the OEM's Stripe customer (on a test clock) once:

   ```powershell
   uv run billing.py setup
   ```

   Then open `/?view=maker`, click **Sign up with Stripe** (Checkout saves the card, billing address required), then sell machines. To skip Checkout in a script, use `uv run billing.py setup --test-card`, which saves Stripe's test Visa.
3. Optional webhook: `stripe listen --forward-to localhost:8000/stripe/webhook` and put the printed `whsec_...` in `STRIPE_WEBHOOK_SECRET`. Without it, the viewer polls Stripe until the payment shows as paid.

Pay with Stripe's test card `4242 4242 4242 4242`, any future date, any CVC.

**Demo script (no voice needed):** with the server running, `uv run python demo_story.py` plays the story: A buys a pump, then A, B and C use 10, 60 and 30 minutes (credits $100, $90, $30, $0). Click **Jump to month end** on the dashboard: the invoice shows 100 minutes, credits applied, $0 due. `--c-minutes 50` makes C overshoot so $20 is due. Start over with `uv run billing.py reset-demo` (deletes the demo clock and customer, local credits and sessions, and machines sold during the demo). The clock jump is one-shot per customer, so reset before replaying. Real voice sessions meter the same way.

Voice commands: rotate, zoom, reset, show/highlight a part, "only show X", exploded view, and a guided 8-step drive-end bearing replacement.

The agent also carries the motor's service manual (`ui/public/manual.md`: nameplate, CAD dimensions, torques, test limits, safety rules, troubleshooting). It answers from the manual only and highlights suspected parts while it troubleshoots. The viewer shows the same manual in its Manual tab.

## Run locally

Get a Sarvam API key at https://dashboard.sarvam.ai and put it in `.env.local` (copy `.env.local.example`) as `SARVAM_API_KEY`.

```powershell
cd third-hand
uv sync
cd ui; npm install; npm run build; cd ..
uv run server.py
```

Open http://localhost:8000/?serial=TH132-2407-0193, click **Start talking**, and say for example "the front bearing is at 93 degrees", "show me the rear bearing", "order the bearing kit", "that fixed it, log it". Maker view: http://localhost:8000/?view=maker. Use a headset: the browser cancels echo, but speakers can still make the agent interrupt itself.

Without a mic you can still click parts, use the keys (E explode, A show all, R reset, arrows rotate, +/- zoom), or type `viewerCommand({action:'explode', on:true})` in the browser console.

UI development with hot reload: run `uv run server.py` (it serves `/voice` and `/api`), then `npm run dev` in `ui/` and open the URL Vite prints.

### Why it is fast

- Saaras `stream_type=fast` with 450 ms of VAD silence ends the turn quickly, and its keyterms bias recognition to this motor's part names.
- The greeting is spoken with no LLM call. The TTS socket is opened before it is needed and reused.
- Each sentence goes to Bulbul the moment the LLM finishes it, so speech starts after the first sentence, not the whole reply. Audio comes back as raw 24 kHz PCM and plays with no decoding.
- Barge-in: when VAD hears the technician, the turn is cancelled, queued audio is dropped and the TTS socket is replaced.
- Tools run in this process and talk to the viewer over the same WebSocket, so a 3D command costs no extra network hop.

Measure it on your key with `uv run python bench.py` (LLM first token, first sentence, first audio).

Settings (all optional, in `.env.local`): `SARVAM_LANG` (`en-IN` default, or `auto` to follow the speaker's language), `SARVAM_SPEAKER`, `SARVAM_MODEL`.

## Test

`uv run python test_agent.py` (tools, manual, billing rule) and `uv run python test_voice.py` (the voice pipeline against fake Sarvam endpoints: a tool round trip, sentence streaming, barge-in). Neither needs a key. `bench.py` and `e2e_live.py` need one: `e2e_live.py "Show me the rear bearing."` speaks a phrase into the running server with Bulbul and prints each stage's timing (needs `uv run server.py` running).

Good things to say:
- "Show me the bearing... the front one. No wait, the rear one." Pass if it confirms the rear bearing only.
- "Start the guide. Next. Go back. What step am I on?"
- "Show me the gearbox." Pass if it says this motor has no gearbox.

## Files

- `agent.py`: the agent brain: prompt, manual, tool schemas and tools (3D view, guide, `log_repair`, `order_part`). Part ids must match `ui/src/engine.ts`.
- `voice.py`: one voice session (STT, LLM with tools, TTS, barge-in) and session metering.
- `sarvam.py`: raw clients for Sarvam's STT and TTS WebSockets and the streaming chat API.
- `bench.py`: latency check against the live APIs.
- `server.py`: serves `ui/dist` and the `/voice` WebSocket (passes the serial to the agent), checkout, order status, the Stripe webhook, machine history and the dashboard API. It has no auth, so keep it local.
- `store.py`: SQLite (`data/third_hand.db`): the OEM, its buyers, machines, repairs, orders, sessions, the credit ledger, the parts catalog and the billing rule.
- `billing.py`: parts Checkout, the OEM flow (sign-up, onboarding fee, credit grants, meter events, invoices, test clock), and `setup` / `reset-demo`.
- `demo_story.py`: plays the A/B/C usage story against a running server.
- `ui/src/service.ts`, `ui/src/ServiceUI.tsx`: machine, orders and meter state; Service tab, checkout card, meter chip.
- `ui/src/Maker.tsx`: the maker dashboard.
- `ui/public/manual.md`: the service manual. This one file feeds both the agent's prompt and the viewer's Manual and Part tabs.
- `ui/src/engine.ts`: the three.js motor (12 named parts, numbered like an assembly drawing) and `viewerCommand`.
- `ui/src/voice.ts`: mic capture, speaker playback, the `/voice` socket, viewer commands and captions.
- `ui/src/App.tsx`: the UI (shadcn/ui).
- `test_agent.py`, `test_voice.py`: self-checks, see Test above.
