"""Play the business story against the running server (uv run server.py), no voice needed.
Buyer A purchases a pump -> Gulf pays the $100 onboarding fee -> credits. A, B, C use minutes (like real voice sessions:
same billing rule, same Stripe meter events). Optional: --c-minutes 50 makes C overshoot so the extra shows as overage.
Then open /?view=maker and click "Jump to month end" for the invoice. Reset the story with: uv run billing.py reset-demo --test-card"""
import argparse
import asyncio
import json
import time
import urllib.request

import store
import voice

p = argparse.ArgumentParser()
p.add_argument("--c-minutes", type=int, default=30)
p.add_argument("--base", default="http://127.0.0.1:8000")
args = p.parse_args()


def post(path, data):
    req = urllib.request.Request(args.base + path, json.dumps(data).encode(), {"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{path}: {e.code} {e.read().decode()}")


async def use(label, serial, minutes):
    sid = store.start_session(serial)
    store.run("update sessions set started = ? where id = ?", time.time() - (minutes * 60 - 5), sid)  # a session this long
    await voice.bill(sid, "ok")
    c = store.credit_summary()
    print(f"  {label}: {minutes:>3} min -> credits left ${c['balance'] / 100:.0f}, overage ${c['overage'] / 100:.0f}")


async def main():
    buyers = {b["label"]: b for b in store.dashboard()["buyers"]}
    sold = post("/api/purchase", {"buyer_id": buyers["A"]["id"], "model": "Pump"})
    print(f"Buyer A bought {sold['machine']['serial']}: onboarding fee ${sold['machine']['fee_cents'] / 100:.0f} charged={sold['charged']} "
          f"-> credits ${sold['credits']['balance'] / 100:.0f}")
    serials = {l: store.rows("select serial from machines where buyer_id = ? order by rowid limit 1", b["id"])[0]["serial"] for l, b in buyers.items()}
    for label, minutes in (("A", 10), ("B", 60), ("C", args.c_minutes)):
        await use(label, serials[label], minutes)


asyncio.run(main())
