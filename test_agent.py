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
assert "SERVICE MANUAL" in agent.ThirdHand("").instructions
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

# --- OEM portal: products, knowledge base, files, buyers, demo usage ---
prods = {p["name"]: p for p in store.products()}
assert set(prods) == {"TH-132M", "Pump", "Large pump", "Compressor"} and prods["TH-132M"]["manual_chars"] > 3000
tw = store.add_product("Twin screw", "Compressor", 25000, "test product")
assert tw["prefix"] == "TWI" and store.add_machine(1, "Twin screw")["fee_cents"] == 25000
try:
    store.add_product("Twin screw", "", 1, "")
    raise SystemExit("duplicate product accepted")
except ValueError:
    pass
sn = store.add_machine(2, "Pump")["serial"]
assert "6 bar BOILER LIMIT" not in agent.ThirdHand(sn).instructions
store.save_product(prods["Pump"]["id"], manual="# Pump\n- Boiler limit: 6 bar BOILER LIMIT.")
assert "6 bar BOILER LIMIT" in agent.ThirdHand(sn).instructions and "Rated current" not in agent.ThirdHand(sn).instructions  # the OEM's edit is what the agent reads
assert "14.5 A" in agent.ThirdHand("TH132-2407-0193").instructions  # the motor keeps its own manual
assert "6 bar BOILER LIMIT" not in agent.ThirdHand("").instructions and "Rated current" in agent.ThirdHand("").instructions  # unknown machine: built-in manual
store.save_product(prods["Pump"]["id"], name="Pump X")  # rename keeps sold machines attached
assert store.machine(sn)["model"] == "Pump X" and "6 bar BOILER LIMIT" in agent.ThirdHand(sn).instructions
try:
    store.delete_product(prods["Pump"]["id"])
    raise SystemExit("deleted a product with machines in the field")
except ValueError:
    pass
d = store.add_doc(tw["id"], "../../evil.svg", b"<svg/>")
assert d["name"] == "evil.svg" and d["kind"] == "diagram" and store.add_doc(tw["id"], "x.step", b"1")["kind"] == "cad"
try:
    store.add_doc(tw["id"], "big.pdf", b"0" * (store.MAX_DOC + 1))
    raise SystemExit("oversized file accepted")
except ValueError:
    pass
assert store.add_buyer("Delta Mining")["label"] == "D"
n0 = store.credit_summary()["minutes"]
try:
    store.seed_usage()
    raise SystemExit("seeded over existing usage")
except ValueError:
    pass
store.run("delete from sessions")
made = store.seed_usage()
assert sum(m for _, m in made) == 100 and {b["label"]: b["minutes"] for b in store.dashboard()["buyers"]}["B"] == 60
assert store.dashboard()["daily"] and n0 > 0
print("portal ok")

# --- onboarding a new buyer, parts orders with who ordered ---
nb = len(store.dashboard()["buyers"])
r = billing.onboard_buyer("Delta Shipyard", "Large pump", "Port yard 3", "Ghana")
assert r["buyer"]["name"] == "Delta Shipyard" and r["machine"]["site"] == "Port yard 3" and r["machine"]["fee_cents"] == 20000 and r["machine"]["serial"].startswith("LPM-")
assert len(store.dashboard()["buyers"]) == nb + 1
try:
    billing.onboard_buyer("Ghost Ltd", "No such product", "x", "y")
    raise SystemExit("onboarded with an unknown product")
except Exception as e:
    assert not isinstance(e, SystemExit)
assert len(store.dashboard()["buyers"]) == nb + 1, "a failed onboarding must not leave a buyer behind"
o = store.add_order(r["machine"]["serial"], "bearing_kit", 2)
placed = store.order_list()[0]
assert placed["id"] == o["id"] and placed["buyer"] == "Delta Shipyard" and placed["cents"] == 11800 and placed["site"] == "Port yard 3" and "Bearing kit" in placed["name"]
assert store.dashboard()["onboarded"] >= 3
assert billing.PLANS["growth"]["credit"] > billing.PLANS["growth"]["fee"] and billing.PLANS["payg"]["fee"] == 0
print("onboarding ok")

# the agent is told what the technician selected on screen
_a = agent.ThirdHand(); assert _a.screen() == ""
_a.view = {"selected": "rear_end_shield", "highlighted": ["rear_end_shield"], "exploded": True}
assert "rear end shield" in _a.screen() and "exploded" in _a.screen()
print("screen context ok")
