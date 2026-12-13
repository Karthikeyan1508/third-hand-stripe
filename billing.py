"""Stripe layer. Two money flows:

Parts: a technician's buyer pays for spare parts through Checkout.
Minutes: only the OEM (Gulf Pump Services) pays Third Hand. Each machine it sells costs a one-time onboarding fee,
charged to its saved card and turned into a Stripe credit grant. Every guided repair-minute its buyers use is a meter
event for the OEM's customer; Stripe burns the credits first and bills the rest as overage on the monthly invoice.
Which buyer used what is kept in store.py (sessions), not in Stripe.

Keys come from .env.local: STRIPE_SECRET_KEY (sandbox sk_test_...), optional STRIPE_WEBHOOK_SECRET.
Without a key every function degrades to a demo answer, so the voice flow still works.
Run `uv run billing.py setup` once (see main below).
"""

import json
import logging
import os
import sys
import time
from pathlib import Path

import stripe
from dotenv import load_dotenv

import store

load_dotenv(Path(__file__).parent / ".env.local")
stripe.api_key = os.getenv("STRIPE_SECRET_KEY")
logger = logging.getLogger("third-hand.billing")

IDS_FILE = store.DB.parent / "stripe_ids.json"
METER_EVENT = "repair_minutes"
CENTS_PER_MINUTE = store.CENTS_PER_MINUTE
MONTH = 32 * 86400  # one clock jump: past the end of the billing period


def enabled() -> bool:
    # Sandbox only: a live key leaves billing off so a demo can never move real money.
    return bool(stripe.api_key) and stripe.api_key.startswith(("sk_test_", "rk_test_"))


def ids() -> dict:
    return json.loads(IDS_FILE.read_text()) if IDS_FILE.exists() else {}


def _save(i: dict) -> None:
    IDS_FILE.parent.mkdir(exist_ok=True)
    IDS_FILE.write_text(json.dumps(i, indent=2))


def create_checkout(order: dict, base_url: str) -> dict:
    """Create a Stripe Checkout Session for a parts order and store its URL. Returns the updated order."""
    if not enabled():
        return order
    item = store.CATALOG[order["sku"]]
    session = stripe.checkout.Session.create(
        mode="payment",
        line_items=[{
            "quantity": order["qty"],
            "price_data": {"currency": "usd", "unit_amount": item["cents"], "product_data": {"name": item["name"]}},
        }],
        metadata={"order_id": str(order["id"]), "serial": order["serial"]},
        client_reference_id=str(order["id"]),
        success_url=f"{base_url}/?serial={order['serial']}&order={order['id']}",
        cancel_url=f"{base_url}/?serial={order['serial']}",
    )
    store.set_order(order["id"], checkout_id=session.id, url=session.url)
    return store.order(order["id"])


def refresh_order(order: dict) -> dict:
    """Ask Stripe whether a pending order was paid (works without a webhook, e.g. local demos)."""
    if enabled() and order["status"] == "pending" and order["checkout_id"]:
        session = stripe.checkout.Session.retrieve(order["checkout_id"])
        if session.payment_status == "paid":
            store.set_order(order["id"], status="paid")
            return store.order(order["id"])
    return order


# ---- OEM: customer, card, credits -------------------------------------------------------------

def grant_credits(oem: dict, cents: int, source: str, ref: str) -> bool:
    """Turn money the OEM paid into credits for metered usage. `ref` makes a repeat (webhook after poll) a no-op."""
    if store.rows("select 1 from credits where ref = ?", ref):
        return False
    if enabled() and oem["stripe_customer"]:
        stripe.billing.CreditGrant.create(
            customer=oem["stripe_customer"], name=f"{source}: {ref}", category="paid",
            amount={"type": "monetary", "monetary": {"currency": "usd", "value": cents}},
            applicability_config={"scope": {"price_type": "metered"}},
            metadata={"ref": ref}, idempotency_key=f"grant-{ref}",
        )
    return store.add_credit(oem["id"], cents, source, ref)


def ensure_customer(oem: dict) -> dict:
    """Create the OEM's Stripe customer. In the sandbox it sits on a test clock so month end can be jumped to."""
    if oem["stripe_customer"]:
        return oem
    clock = stripe.test_helpers.TestClock.create(frozen_time=int(time.time()), name=f"{oem['name']} demo clock")
    c = stripe.Customer.create(name=oem["name"], description=f"OEM using Third Hand, {oem['city']}", test_clock=clock.id,
                               metadata={"oem_id": str(oem["id"])})
    store.set_oem(oem["id"], stripe_customer=c.id, stripe_clock=clock.id)
    return store.oem(oem["id"])


def test_card_signup(oem: dict) -> dict:
    """Sandbox shortcut for the Checkout sign-up: Stripe's test Visa as the saved card, then the metered subscription."""
    oem = ensure_customer(oem)
    pm = stripe.PaymentMethod.attach("pm_card_visa", customer=oem["stripe_customer"])
    stripe.Customer.modify(oem["stripe_customer"], invoice_settings={"default_payment_method": pm.id})
    sub = stripe.Subscription.create(customer=oem["stripe_customer"], items=[{"price": ids()["price"]}])
    store.set_oem(oem["id"], stripe_subscription=sub.id)
    return store.oem(oem["id"])


def signup_checkout(oem: dict, base_url: str) -> str:
    """Checkout in subscription mode: saves the OEM's card and starts the metered subscription. Billing address required."""
    oem = ensure_customer(oem)
    s = stripe.checkout.Session.create(
        mode="subscription", customer=oem["stripe_customer"], line_items=[{"price": ids()["price"]}],
        billing_address_collection="required", metadata={"kind": "signup", "oem_id": str(oem["id"])},
        success_url=f"{base_url}/?view=maker&confirm={{CHECKOUT_SESSION_ID}}", cancel_url=f"{base_url}/?view=maker",
    )
    return s.url


def topup_checkout(oem: dict, cents: int, base_url: str) -> str:
    """One-time payment that becomes another credit grant."""
    oem = ensure_customer(oem)
    s = stripe.checkout.Session.create(
        mode="payment", customer=oem["stripe_customer"],
        line_items=[{"quantity": 1, "price_data": {"currency": "usd", "unit_amount": cents, "product_data": {"name": "Third Hand credits"}}}],
        metadata={"kind": "topup", "oem_id": str(oem["id"]), "cents": str(cents)},
        success_url=f"{base_url}/?view=maker&confirm={{CHECKOUT_SESSION_ID}}", cancel_url=f"{base_url}/?view=maker",
    )
    return s.url


def confirm_session(session_id: str) -> str:
    """Apply a finished sign-up or top-up Checkout (the return URL calls this; no webhook needed). Returns what happened."""
    s = stripe.checkout.Session.retrieve(session_id, expand=["subscription"])
    oem = store.oem(int(s.metadata.get("oem_id", 1)))
    if s.metadata.get("kind") == "signup" and s.status == "complete" and s.subscription:
        pm = s.subscription.default_payment_method
        if pm:  # the saved card also pays the one-off onboarding invoices
            stripe.Customer.modify(oem["stripe_customer"], invoice_settings={"default_payment_method": pm})
        store.set_oem(oem["id"], stripe_subscription=s.subscription.id)
        return "signed up"
    if s.metadata.get("kind") == "topup" and s.payment_status == "paid":
        return "credits added" if grant_credits(oem, int(s.metadata["cents"]), "top-up", s.id) else "already applied"
    return "not completed"


def purchase_machine(buyer_id: int, model: str) -> dict:
    """A buyer purchases a machine from the OEM: the OEM is charged the onboarding fee, which becomes credits."""
    oem = store.oem()
    if enabled() and not (oem["stripe_customer"] and oem["stripe_subscription"]):
        raise ValueError(f"{oem['name']} has not signed up yet: it has no saved card")
    machine = store.add_machine(buyer_id, model)
    fee, ref = machine["fee_cents"], f"local-{machine['serial']}"
    try:
        if enabled():
            inv = stripe.Invoice.create(customer=oem["stripe_customer"], collection_method="charge_automatically",
                                        pending_invoice_items_behavior="exclude", auto_advance=False,
                                        metadata={"kind": "onboarding", "oem_id": str(oem["id"]), "serial": machine["serial"]})
            stripe.InvoiceItem.create(customer=oem["stripe_customer"], invoice=inv.id, amount=fee, currency="usd",
                                      description=f"Machine onboarding: {model} {machine['serial']} ({machine['owner']})")
            inv = stripe.Invoice.pay(stripe.Invoice.finalize_invoice(inv.id).id)
            ref = inv.id
        grant_credits(oem, fee, "onboarding", ref)
    except Exception:
        store.run("delete from machines where serial = ?", machine["serial"])  # not charged, so not sold
        raise
    return {"machine": machine, "charged": enabled(), "invoice": ref, "credits": store.credit_summary()}


def handle_webhook(payload: bytes, signature: str) -> None:
    """Verify and apply a Stripe webhook. Raises ValueError / SignatureVerificationError on bad input."""
    secret = os.getenv("STRIPE_WEBHOOK_SECRET")
    if not secret:
        raise ValueError("STRIPE_WEBHOOK_SECRET not set")
    event = stripe.Webhook.construct_event(payload, signature, secret)
    obj = event.data.object
    if event.type == "checkout.session.completed":
        if obj.payment_status == "paid" and obj.metadata.get("order_id"):
            store.set_order(int(obj.metadata["order_id"]), status="paid")
        elif obj.metadata.get("kind") == "topup":
            confirm_session(obj.id)
    elif event.type == "invoice.paid" and obj.metadata.get("kind") == "onboarding":
        oem = store.oem(int(obj.metadata["oem_id"]))
        grant_credits(oem, obj.amount_paid, "onboarding", obj.id)


# ---- Usage ------------------------------------------------------------------------------------

def meter_minutes(session_id: int, minutes: int) -> bool:
    """Report billable repair-minutes to Stripe for the OEM that sold the machine. The identifier makes retries safe."""
    oem = store.session_oem(session_id)
    if not (enabled() and oem and oem["stripe_customer"] and minutes > 0):
        return False
    stripe.billing.MeterEvent.create(
        event_name=METER_EVENT,
        payload={"stripe_customer_id": oem["stripe_customer"], "value": str(minutes)},
        identifier=f"third-hand-{oem['stripe_customer']}-session-{session_id}",  # unique per customer, so a reset cannot collide
    )
    return True


def _lines(inv) -> list[dict]:
    return [{"description": line.description, "amount": line.amount} for line in inv.lines.data]


def invoice_preview(oem: dict) -> dict | None:
    """What Stripe would bill the OEM now (meter events take a little while to show up here)."""
    if not (enabled() and oem["stripe_customer"] and oem["stripe_subscription"]):
        return None
    inv = stripe.Invoice.create_preview(customer=oem["stripe_customer"], subscription=oem["stripe_subscription"])
    return {"total": inv.total, "currency": inv.currency, "lines": _lines(inv)}


def recent_invoices(oem: dict) -> list[dict]:
    if not (enabled() and oem["stripe_customer"]):
        return []
    return [{"id": inv.id, "reason": inv.billing_reason, "status": inv.status, "subtotal": inv.subtotal, "total": inv.total,
             "due": inv.amount_due, "lines": _lines(inv)}
            for inv in stripe.Invoice.list(customer=oem["stripe_customer"], limit=6).data if inv.status != "draft"]


def clock_state(oem: dict) -> dict | None:
    if not (enabled() and oem["stripe_clock"]):
        return None
    c = stripe.test_helpers.TestClock.retrieve(oem["stripe_clock"])
    return {"time": c.frozen_time, "status": c.status}


def jump_to_month_end(oem: dict) -> dict:
    """Sandbox demo: move the OEM's test clock past the period end so Stripe issues the month-end invoice."""
    c = stripe.test_helpers.TestClock.retrieve(oem["stripe_clock"])
    c = stripe.test_helpers.TestClock.advance(c.id, frozen_time=c.frozen_time + MONTH)
    return {"time": c.frozen_time, "status": c.status}


# ---- Setup ------------------------------------------------------------------------------------

def setup(test_card: bool = False) -> dict:
    """Idempotently create the meter and the $1/minute metered price, and the OEM's Stripe customer (on a test clock).
    test_card=True also saves Stripe's test Visa and starts the subscription, skipping the Checkout sign-up."""
    i = ids()
    for legacy in ("customer", "subscription", "onboarding"):  # from the single-maker version
        i.pop(legacy, None)
    if "meter" not in i:
        i["meter"] = stripe.billing.Meter.create(
            display_name="Repair minutes", event_name=METER_EVENT, default_aggregation={"formula": "sum"},
        ).id
    if i.get("price_cents") != CENTS_PER_MINUTE:
        product = stripe.Product.create(name="Third Hand guided repair-minutes")
        i["price"] = stripe.Price.create(
            product=product.id, currency="usd", unit_amount=CENTS_PER_MINUTE,
            recurring={"interval": "month", "usage_type": "metered", "meter": i["meter"]},
        ).id
        i["price_cents"] = CENTS_PER_MINUTE
    _save(i)
    oem = ensure_customer(store.oem())
    if test_card and not oem["stripe_subscription"]:
        oem = test_card_signup(oem)
    return {**i, "customer": oem["stripe_customer"], "clock": oem["stripe_clock"], "subscription": oem["stripe_subscription"]}


def reset_demo() -> None:
    """Start the story over: a new Stripe customer for the OEM, and forget local credits and sessions. Sandbox only."""
    oem = store.oem()
    if enabled() and oem["stripe_clock"]:
        stripe.test_helpers.TestClock.delete(oem["stripe_clock"])  # also removes its customer and subscription
    store.run("delete from credits where oem_id = 1")
    store.run("delete from sessions where oem_id = 1")
    seeded = tuple(m[0] for m in store.SEED_MACHINES)
    store.run(f"delete from machines where serial not in ({','.join('?' * len(seeded))})", *seeded)  # machines sold during the demo
    store.set_oem(1, stripe_customer=None, stripe_subscription=None, stripe_clock=None)


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] not in ("setup", "reset-demo") or not set(args[1:]) <= {"--test-card"}:
        sys.exit("usage: uv run billing.py setup [--test-card] | reset-demo [--test-card]")
    if not enabled():
        sys.exit("Set STRIPE_SECRET_KEY to your sandbox test key (sk_test_...) in .env.local first.")
    if args[0] == "reset-demo":
        reset_demo()
    print(json.dumps(setup("--test-card" in args), indent=2))
