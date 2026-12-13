"""Self-check for the agent tools, manual and billing rules (no network). Run: uv run python test_agent.py"""
import asyncio

import agent

sent = []


async def fake_send(cmd):
    sent.append(cmd)
    return "ok"


async def main():
    a = agent.ThirdHand()
    a.send = fake_send
    r = await a.next_step()
    assert r.startswith("Step 1 of 8"), r
    assert sent[-1]["parts"] == ["terminal_box"]
    await a.next_step()
    assert a.step == 1
    r = await a.previous_step()
    assert r.startswith("Step 1 of 8"), r
    r = await a.previous_step()  # stays on step 1
    assert r.startswith("Step 1 of 8"), r
    assert "only 8" in await a.go_to_step(9)
    await a.go_to_step(8)
    assert "last step" in await a.next_step()
    assert sent[-1]["number"] == 8 and len(sent[-1]["parts"]) == len(agent.PARTS)
    print("ok")


asyncio.run(main())

# Manual must cover every part the 3D model has, and be in the agent's prompt.
for pid in agent.PARTS:
    assert pid in agent.MANUAL, f"manual misses part {pid}"
assert "SERVICE MANUAL" in agent.INSTRUCTIONS
print("manual ok")

# --- Stripe x OpenAI layer: repair log, orders, billing rule (temp DB, Stripe off) ---
import tempfile
from pathlib import Path

import billing
import store

store.DB = Path(tempfile.mkdtemp()) / "test.db"
billing.stripe.api_key = None
for sku, item in store.CATALOG.items():
    assert all(p in agent.PARTS for p in item["parts"]), sku

assert store.billable_minutes(29, "ok") == 0  # short sessions are free
assert store.billable_minutes(31, "ok") == 1
assert store.billable_minutes(61, "ok") == 2  # rounds up
assert store.billable_minutes(600, "error") == 0  # crashed sessions are free
billing.stripe.api_key = "sk_live_x"
assert not billing.enabled()  # live keys never enable billing
billing.stripe.api_key = None


async def stripe_layer():
    sent.clear()
    a = agent.ThirdHand("TH132-2411-0087")
    a.send = fake_send
    assert "Lagoon Agro" in a.instructions
    r = await a.log_repair("front_bearing", "DE bearing 95 C", "replaced both bearings")
    assert r.startswith("Logged repair"), r
    assert store.machine("TH132-2411-0087")["repairs"][0]["symptom"] == "DE bearing 95 C"
    r = await a.order_part("bearing_kit", 2)
    assert "118.00 US dollars" in r and "Payments are off" in r, r
    assert sent[-1]["action"] == "checkout" and sent[-1]["order"]["cents"] == 11800
    assert "scan the QR" in await agent.ThirdHand().log_repair("shaft", "x", "y")
    # LLM-supplied arguments are validated before any tool runs
    assert "Invalid part" in await a.call("focus_part", {"part": "flux_capacitor"})
    assert "Missing argument" in await a.call("zoom", {})
    assert "Unknown tool" in await a.call("rm_rf", {})
    assert (await a.call("set_exploded_view", {"exploded": True})) == "ok" and sent[-1] == {"action": "explode", "on": True}
    assert (await a.call("rotate_view", {"direction": "left", "degrees": 999})) == "ok" and sent[-1]["degrees"] == 180
    sid = store.start_session("TH132-2411-0087")
    assert store.end_session(sid, "ok") == 0
    d = store.dashboard()
    assert d["top_parts"][0]["part"] == "front_bearing" and d["sessions"]["unbilled"] == 1
    print("stripe layer ok")


asyncio.run(stripe_layer())

# --- OEM credits model (Stripe off): fee -> credits -> minutes burn credits -> overage ---
import time

A, B, C = "TH132-2407-0193", "TH132-2409-0412", "TH132-2411-0087"  # the OEM's three buyers' machines


def use(serial, minutes):
    sid = store.start_session(serial)
    store.run("update sessions set minutes = ?, ended = ?, outcome = 'ok' where id = ?", minutes, time.time(), sid)


assert store.oem()["name"] == "Gulf Pump Services LLC" and [b["label"] for b in store.dashboard()["buyers"]] == ["A", "B", "C"]
base = store.credit_summary()
assert base["granted"] == 0
sold = billing.purchase_machine(1, "Pump")  # buyer A buys a pump: OEM owes the $100 onboarding fee
assert sold["machine"]["serial"].startswith("PMP-") and sold["credits"]["granted"] == 10000 and not sold["charged"]
for serial, minutes in ((A, 10), (B, 60), (C, 30)):
    use(serial, minutes)
cs = store.credit_summary()
assert (cs["used"], cs["balance"], cs["overage"]) == (10000, 0, 0), cs  # 100 minutes eat the $100: Gulf owes $0
assert {b["label"]: b["minutes"] for b in store.dashboard()["buyers"]} == {"A": 10, "B": 60, "C": 30}
use(C, 20)  # C would have used 50: the 20 extra minutes are overage
assert store.credit_summary()["overage"] == 2000
assert billing.purchase_machine(3, "Compressor")["credits"]["granted"] == 10000 + 30000
assert not store.add_credit(1, 5, "x", f"local-{sold['machine']['serial']}")  # same reference twice is a no-op
use("unknown-serial", 5)  # no machine, no OEM: nobody is billed
assert store.credit_summary()["minutes"] == 120
print("oem credits ok")
