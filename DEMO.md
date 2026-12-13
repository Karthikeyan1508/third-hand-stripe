# Third Hand: demo script

Use a **headset**. Speakers let the mic hear the agent and it answers itself. Say each line, wait for the agent to finish (or interrupt it on purpose in Scene 6).

Open the machine with history: `https://third-hand-stripe.karthikeyant.in/?serial=TH132-2407-0193` (Nakuru water works, Kenya; the front bearing has failed before). Click the mic, enter the demo passcode if asked.

## Scene 1: hands-free control of the 3D model (30 s)
1. "Rotate left." The motor turns.
2. "Zoom in." then "Zoom out."
3. "Show me the front bearing. No wait, the rear one." Only the **rear** bearing is highlighted. Shows self-correction.
4. "Only show the stator and the rotor."
5. "Exploded view." then "Show everything" then "Reset."
6. "What is the DE bearing?" Agent maps DE to front bearing.

## Scene 2: the service manual by voice (30 s)
Expected answers come only from the manual.
1. "What is the rated current?" 14.5 amps at 400 volts.
2. "What torque for the end shield bolts?" M8, 25 Nm, crosswise.
3. "What bearing is on the drive end?" 6308-2Z-C3.
4. "What is the minimum insulation resistance?" 5 megohms at 500 volts DC.
5. "What is the torque for the clutch?" Not in the manual: the agent must say so and not guess.

## Scene 3: troubleshooting conversation (60 s)
Agent walks the causes one at a time and highlights parts.
- You: "The motor is overheating."
- Agent asks what you measure, or starts with blocked airflow and highlights the fan cover.
- You: "The grill is clean." Agent moves to the cooling fan, then overload.
- You: "Current is 17 amps." Agent: above the 14.5 A rated current, so the load is too heavy or binding.
- You: "Bearing is hot and noisy." Agent mentions the front bearing limits (alarm 90 C, stop 100 C) and the **repeat failure** on this machine from its repair history.

## Scene 4: guided repair, then log it (60 s)
1. "Guide me through replacing the drive-end bearing." Step 1 starts with the lock-out, tag-out warning and highlights the terminal box.
2. "Next." (repeat; it highlights fan cover, fan, rear shield, and so on)
3. "Go back one step." then "Repeat that."
4. "Skip to the last step." Reassembly: 25 Nm crosswise, megger test.
5. "Log this repair: front bearing, rumbling and hot, replaced the bearing." The agent calls `log_repair`; the repair appears in the dashboard.

## Scene 5: order a part, pay with Stripe (45 s)
1. "I need a bearing kit." Agent offers the bearing kit at 59 US dollars and asks to confirm.
2. "Yes, order it." A payment link and QR code appear on screen.
3. Pay on the Stripe page with test card `4242 4242 4242 4242`, any future date, any CVC. The card flips to **PAID**.

## Scene 6: interruption and a second language (30 s)
1. Ask "Explain how to replace the bearing in detail." While it talks, say "Stop. Show the rotor." It stops and obeys (barge-in).
2. In Hindi (set `SARVAM_LANG=auto` on Render first): "Bearing kahan hai?" The agent answers in Hindi and highlights the part.

## Scene 7: the business model (60 s, dashboard)
Open `/?view=maker`.
1. Click **Sign up with Stripe** (test card), come back.
2. Buyer A buys a Pump for $100: credits are $100.
3. Run `uv run python demo_story.py` locally, or use real voice sessions: A 10 min, B 60 min, C 30 min. Credits fall $90, $30, $0.
4. Click **Jump to month end**: invoice shows 100 minutes, credits applied, $0 due. With C at 50 minutes: $20 due.

## Pitch line
"The OEM sells a pump to a dealer in Kenya. Its technician scans the QR sticker and talks to the machine's manual and 3D model with dirty hands. The OEM pays $1 a minute, covered by the fee it paid at sale. Overage bills at month end."
