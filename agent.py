"""Third Hand agent brain: prompt, manual and tools. Transport-free; voice.py runs it on Sarvam.

Tools return short strings the LLM reads back. Viewer commands go through `send`, which voice.py points at
the browser; with no viewer connected the tools still answer so the conversation works on its own.
Stripe: order_part creates a Checkout link shown on the viewer (billing.py).
"""

import asyncio
import logging
import os
from pathlib import Path
from typing import Awaitable, Callable

from dotenv import load_dotenv

import billing
import store

load_dotenv(".env.local")
logger = logging.getLogger("third-hand")

AGENT_NAME = "third-hand-stripe"
PUBLIC_URL = os.getenv("PUBLIC_URL", "http://localhost:8000")  # where Stripe Checkout returns to
MANUAL = (Path(__file__).parent / "ui" / "public" / "manual.md").read_text(encoding="utf-8")

# Part ids must match ui/src/engine.ts and ui/public/manual.md.
PARTS = {
    "housing": "Finned cast frame that holds the stator and dissipates heat",
    "stator": "Laminated iron core with copper windings; creates the rotating magnetic field",
    "rotor": "Squirrel-cage rotor pressed on the shaft; turns inside the stator",
    "shaft": "Steel output shaft; drive end sticks out the front",
    "front_bearing": "Drive-end (DE) ball bearing supporting the shaft at the front",
    "rear_bearing": "Non-drive-end (NDE) ball bearing supporting the shaft at the rear",
    "front_end_shield": "Drive-end shield (end bell) that holds the front bearing",
    "rear_end_shield": "Non-drive-end shield (end bell) that holds the rear bearing",
    "cooling_fan": "Shaft-mounted fan at the rear that blows air over the frame fins",
    "fan_cover": "Vented guard over the cooling fan",
    "terminal_box": "Box on top where the supply cables connect to the winding leads",
    "mounting_feet": "Feet bolted to the base plate",
}

# Guided procedure: replace the drive-end bearing.
STEPS = [
    ("Isolate power and open the terminal box", ["terminal_box"],
     "Lock out and tag out the supply, confirm zero voltage, then open the terminal box and disconnect and label the supply cables."),
    ("Remove the fan cover", ["fan_cover"],
     "Undo the four M5 fan cover screws at the rear and pull the cover off."),
    ("Remove the cooling fan", ["cooling_fan"],
     "Remove the fan retaining clip and pull the fan off the shaft, using a puller if it is tight."),
    ("Remove the rear end shield", ["rear_end_shield", "rear_bearing"],
     "Mark both end shields against the frame, then remove the M8 rear end shield bolts and tap the shield off evenly. Keep the wave spring."),
    ("Remove the front end shield", ["front_end_shield"],
     "Remove the M8 drive-end shield bolts and tap the shield off evenly. Support the shaft so the rotor does not drop onto the stator."),
    ("Withdraw the rotor", ["rotor", "shaft"],
     "Slide the rotor and shaft out from the drive end, keeping it centred so it does not scrape the stator windings."),
    ("Replace the drive-end bearing", ["front_bearing"],
     "Pull the old 6308-2Z-C3 bearing off with a puller and check the shaft seat for fretting. Heat the new bearing to 110 degrees Celsius, never above 120, and push it onto the shoulder. Replace the rear 6208 bearing too."),
    ("Reassemble", list(PARTS),
     "Reassemble in reverse, lining up your marks. End shield bolts 25 newton metres crosswise, fan cover 4. Turn the shaft by hand, megger test at least 5 megohm, check rotation uncoupled, then realign the coupling."),
]

INSTRUCTIONS = f"""You are Third Hand, a hands-free voice assistant for a mechanical technician working on an electric motor.
The technician's hands are busy, so they control a 3D model of the motor by voice. You drive the model with your tools.

Rules:
- Be extremely brief: one short sentence, two at most. No greetings, filler, pleasantries, offers of help or "what do you need". Answer exactly what was asked and stop.
- Your input is speech-to-text and may contain background noise, other people talking, or fragments. If it is not clearly addressed to you and about this motor, a repair, the manual or the viewer, reply with exactly the one word IGNORE and nothing else. Never guess what the technician "probably" meant.
- Speak in short, plain sentences. No lists, symbols or markdown; your words are read aloud.
- Reply in the language the technician speaks (English, Hindi, Tamil and so on). Part ids, tool names and numbers with units stay exact.
- Use a tool for every request that changes the view, then confirm in a few words what you did.
- If the technician corrects themselves ("the front one, no wait, the rear one"), act only on the final choice and confirm that one.
- If a request is ambiguous, for example "the bearing" when there are two, ask which one before acting.
- Map everyday words to parts: drive end or DE means front, non-drive end or NDE means rear, end bell means end shield, frame or casing means housing, windings or coils means stator.
- For the step-by-step guide, use the guide tools and read the instruction you get back. Mention safety warnings.
- Only describe parts listed below. If asked about something not on this motor, say so.
- You are also the technician's service manual. Answer specs, torques, limits and troubleshooting ONLY from the manual below, giving exact numbers with units. If the manual does not cover it, say so; never guess a value.
- Troubleshooting: ask what they measure or observe, walk the causes in the manual's order one at a time, and highlight or focus the suspected part on the model as you discuss it. Ask for one measurement at a time and compare it with the manual's limit.
- Safety first: before any step that opens the motor or touches wiring, remind them to lock out, tag out and test for zero voltage.
- When a fix is done, call log_repair with the part, the symptom and what fixed it, so the maker sees it. Ask for anything missing in one question.
- If they need a part, offer it, and after they confirm call order_part. The payment link appears on their screen; never ask for card details by voice.
- Never ask a question the technician already answered, and never repeat your own last sentence or question. Read the conversation first. If a reply looks like an echo of your own words or is unclear, say nothing new and wait; do not restate.
- Ask a question only when you cannot act without the answer, and then only one short one. Otherwise make the sensible choice, act, and say in a few words what you did.
- When the machine has repair history, use it: mention a repeat failure on the same part.

Orderable parts (sku: name, price):
{chr(10).join(f"- {k}: {v['name']}, {v['cents'] / 100:.0f} US dollars" for k, v in store.CATALOG.items())}

Parts of this motor:
{chr(10).join(f"- {k}: {v}" for k, v in PARTS.items())}

Guided procedure available: replace the drive-end bearing, {len(STEPS)} steps.

"""


def machine_context(serial: str) -> str:
    """Prompt section describing the machine the technician scanned, with its recent repairs."""
    m = store.machine(serial)
    if not m:
        return "\n=== MACHINE ===\nNo serial scanned; ask for the serial on the nameplate only if they want history or parts.\n"
    history = "\n".join(f"- {r['part']}: {r['symptom']}. Fix: {r['fix']}" for r in m["repairs"][:5]) or "- none"
    return (f"\n=== MACHINE ===\nSerial {m['serial']}, {m['model']}, owner {m['owner']}, site {m['site']}, "
            f"{m['country']}, installed {m['installed']}.\nRecent repairs, newest first:\n{history}\n")


def greeting(serial: str) -> str:
    """Spoken straight away on connect, with no LLM round trip."""
    m = store.machine(serial)
    if not m:
        return "Third Hand ready."
    last = m["repairs"][0] if m["repairs"] else None
    seen = f" Last repair: {last['part'].replace('_', ' ')}." if last else ""
    return f"Third Hand ready, {m['site']}.{seen}"


def _fn(name: str, desc: str, props: dict | None = None, required: list[str] | None = None) -> dict:
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props or {}, "required": required or []}}}


_part = {"type": "string", "enum": list(PARTS)}
_parts = {"type": "array", "items": _part}
TOOLS = [
    _fn("rotate_view", "Rotate the camera around the motor.", {
        "direction": {"type": "string", "enum": ["left", "right", "up", "down"]},
        "degrees": {"type": "integer", "description": "10 to 180. Use 90 for a quarter turn, 180 for the other side. Default 45."},
    }, ["direction"]),
    _fn("zoom", "Zoom the camera in or out on the current view.", {"direction": {"type": "string", "enum": ["in", "out"]}}, ["direction"]),
    _fn("focus_part", 'Move the camera close to one part and highlight it. Use for "show me" or "zoom in on" a part.', {"part": _part}, ["part"]),
    _fn("highlight_parts", "Highlight one or more parts while keeping the rest visible.", {"parts": _parts}, ["parts"]),
    _fn("isolate_parts", 'Show only these parts and ghost everything else. Use for "hide everything else" or "only show".', {"parts": _parts}, ["parts"]),
    _fn("show_all_parts", "Show every part normally and clear highlights."),
    _fn("set_exploded_view", "Pull the motor apart into an exploded view (true) or put it back together (false).", {"exploded": {"type": "boolean"}}, ["exploded"]),
    _fn("reset_view", "Reset everything: assembled motor, all parts visible, default camera."),
    _fn("go_to_step", "Show a step of the drive-end bearing replacement guide. Step numbers start at 1; use 1 to start the guide.", {"number": {"type": "integer"}}, ["number"]),
    _fn("next_step", "Go to the next step of the guide (starts the guide if not started)."),
    _fn("previous_step", "Go back one step in the guide."),
    _fn("log_repair", "Record a finished repair in this machine's service history for the maker.", {
        "part": _part,
        "symptom": {"type": "string", "description": 'What was wrong, with the measurement if any, e.g. "DE bearing 93 C".'},
        "fix": {"type": "string", "description": 'What fixed it, e.g. "replaced both bearings, realigned coupling".'},
    }, ["part", "symptom", "fix"]),
    _fn("order_part", "Order a spare part after the technician confirms. A Stripe payment link appears on their screen.", {
        "sku": {"type": "string", "enum": list(store.CATALOG), "description": "Use bearing_kit when both bearings are replaced."},
        "quantity": {"type": "integer", "description": "1 to 20. Default 1."},
    }, ["sku"]),
]
_SPECS = {t["function"]["name"]: t["function"]["parameters"] for t in TOOLS}


def _invalid(spec: dict, args: dict) -> str | None:
    """The LLM sends the arguments: check required fields and enums before running anything."""
    for k in spec["required"]:
        if k not in args:
            return f"Missing argument {k}."
    for k, p in spec["properties"].items():
        if k in args:
            vals = args[k] if p["type"] == "array" else [args[k]]
            allowed = (p.get("items") or p).get("enum")
            if allowed and (not isinstance(vals, list) or any(v not in allowed for v in vals)):
                return f"Invalid {k}: {args[k]!r}. Allowed: {', '.join(allowed)}."
    return None


async def no_viewer(command: dict) -> str:
    return "no 3D viewer connected; describe the result verbally"


class ThirdHand:
    def __init__(self, serial: str = "") -> None:
        # the OEM's own manual for this product (edited in its portal) wins over the built-in motor manual
        self.instructions = INSTRUCTIONS + "\n=== SERVICE MANUAL ===\n" + (store.knowledge(serial) or MANUAL) + "\n" + machine_context(serial)
        self.serial = serial
        self.step = -1  # index into STEPS; -1 = guide not started
        self.send: Callable[[dict], Awaitable[str]] = no_viewer  # voice.py swaps in the browser link
        self.view: dict = {}  # the browser reports the selection, highlights and exploded state

    def screen(self) -> str:
        """What the technician sees right now, appended to the prompt each turn so "this part" and "the one I clicked" resolve."""
        v = self.view
        if not v:
            return ""
        name = lambda i: f"{i.replace('_', ' ')}"
        sel = f"selected part: {name(v['selected'])} ({v['selected']})" if v.get("selected") else "no part selected"
        hl = ", ".join(name(i) for i in (v.get("highlighted") or [])[:12])
        return f"\n=== ON SCREEN NOW ===\n{sel}; highlighted: {hl or 'none'}; {'exploded' if v.get('exploded') else 'assembled'} view. You can see this. 'This part' or 'the one I clicked' means the selected part. Never say you cannot see the screen.\n"

    async def call(self, name: str, args: dict) -> str:
        """Run a tool the LLM asked for. Errors come back as text so the LLM can correct itself."""
        if name not in _SPECS or not isinstance(args, dict):
            return f"Unknown tool {name}."
        if (bad := _invalid(_SPECS[name], args)) is not None:
            return bad
        try:
            return await getattr(self, name)(**args)
        except Exception as e:  # keep the conversation alive whatever a tool does
            logger.warning("tool %s failed: %s", name, e)
            return f"Tool {name} failed: {e}"

    async def rotate_view(self, direction: str, degrees: int = 45) -> str:
        return await self.send({"action": "rotate", "direction": direction, "degrees": max(10, min(180, int(degrees)))})

    async def zoom(self, direction: str) -> str:
        return await self.send({"action": "zoom", "direction": direction})

    async def focus_part(self, part: str) -> str:
        return await self.send({"action": "focus", "part": part})

    async def highlight_parts(self, parts: list[str]) -> str:
        return await self.send({"action": "highlight", "parts": parts})

    async def isolate_parts(self, parts: list[str]) -> str:
        return await self.send({"action": "isolate", "parts": parts})

    async def show_all_parts(self) -> str:
        return await self.send({"action": "show_all"})

    async def set_exploded_view(self, exploded: bool) -> str:
        return await self.send({"action": "explode", "on": bool(exploded)})

    async def reset_view(self) -> str:
        return await self.send({"action": "reset"})

    async def go_to_step(self, number: int) -> str:
        number = int(number)
        if not 1 <= number <= len(STEPS):
            return f"There are only {len(STEPS)} steps."
        self.step = number - 1
        title, parts, text = STEPS[self.step]
        await self.send({"action": "step", "number": number, "total": len(STEPS), "title": title, "parts": parts, "text": text})
        return f"Step {number} of {len(STEPS)}: {title}. {text}"

    async def next_step(self) -> str:
        if self.step + 1 >= len(STEPS):
            return "That was the last step. The guide is complete."
        return await self.go_to_step(self.step + 2)

    async def previous_step(self) -> str:
        return await self.go_to_step(max(1, self.step))

    async def log_repair(self, part: str, symptom: str, fix: str) -> str:
        if not self.serial:
            return "No machine serial for this session; ask the technician to scan the QR code on the motor first."
        rid = await asyncio.to_thread(store.add_repair, self.serial, part, symptom, fix)
        await self.send({"action": "repair_logged", "id": rid, "part": part, "symptom": symptom, "fix": fix})
        return f"Logged repair {rid} for {self.serial}."

    async def order_part(self, sku: str, quantity: int = 1) -> str:
        quantity = max(1, min(20, int(quantity)))
        order = await asyncio.to_thread(store.add_order, self.serial, sku, quantity)
        try:
            order = await asyncio.to_thread(billing.create_checkout, order, PUBLIC_URL)
        except Exception as e:  # Stripe down or misconfigured: keep talking
            logger.warning("checkout failed: %s", e)
            return f"Could not create the payment link ({e}). Tell them the order is saved as number {order['id']}."
        await self.send({"action": "checkout", "order": order})
        price = f"{order['cents'] / 100:.2f} US dollars"
        if not order.get("url"):
            return f"Order {order['id']} saved for {price}. Payments are off in this demo, so no link was created."
        return f"Order {order['id']} for {price}. The payment link is on their screen."
