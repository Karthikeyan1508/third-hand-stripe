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

METER_EVENT = "repair_minutes"
CENTS_PER_MINUTE = store.CENTS_PER_MINUTE
MONTH = 32 * 86400  # one clock jump: past the end of the billing period


def enabled() -> bool:
    # Sandbox only: a live key leaves billing off so a demo can never move real money.
    return bool(stripe.api_key) and stripe.api_key.startswith(("sk_test_", "rk_test_"))


_core: dict = {}


def core() -> dict:
    """The meter and the metered price, found in Stripe or created once. Nothing is kept on disk, so a fresh host works."""
    if not _core:
        meter = next((m for m in stripe.billing.Meter.list(status="active", limit=100).auto_paging_iter() if m.event_name == METER_EVENT), None)
        meter = meter or stripe.billing.Meter.create(display_name="Repair minutes", event_name=METER_EVENT, default_aggregation={"formula": "sum"})
        key = f"third_hand_minute_{CENTS_PER_MINUTE}"
        price = next(iter(stripe.Price.list(lookup_keys=[key], active=True).data), None) or stripe.Price.create(
            product=stripe.Product.create(name="Third Hand guided repair-minutes").id, currency="usd", unit_amount=CENTS_PER_MINUTE,
            lookup_key=key, recurring={"interval": "month", "usage_type": "metered", "meter": meter.id})
        _core.update(meter=meter.id, price=price.id)
    return _core


PLAN_KEY = "third_hand_plan_"
PLANS = {  # monthly platform plan. Its fee comes back as guided-minute credits, with a bonus on the bigger plans.
    "payg": {"name": "Pay as you go", "fee": 0, "credit": 0},
    "starter": {"name": "Starter", "fee": 9900, "credit": 12000},
    "growth": {"name": "Growth", "fee": 29900, "credit": 40000},
    "scale": {"name": "Scale", "fee": 79900, "credit": 120000},
}


def publishable() -> str:
    """The Stripe publishable key (pk_test_..., public by design). Set it to open Checkout inside the portal."""
    key = os.getenv("STRIPE_PUBLISHABLE_KEY", "")
    return key if key.startswith("pk_test_") else ""


def plan_price(plan: str) -> str:
    """The monthly price of a plan: found by lookup key, or created once."""
    p = PLANS[plan]
    key = f"{PLAN_KEY}{plan}_{p['fee']}"
    found = stripe.Price.list(lookup_keys=[key], active=True).data
    return found[0].id if found else stripe.Price.create(
        product=stripe.Product.create(name=f"Third Hand {p['name']} plan").id, currency="usd", unit_amount=p["fee"],
        lookup_key=key, recurring={"interval": "month"}).id


def _session(base_url: str, **params) -> dict:
    """Checkout for the OEM: embedded in the portal when a publishable key is set, else Stripe's hosted page."""
    back = f"{base_url}/?view=maker&confirm={{CHECKOUT_SESSION_ID}}#billing"
    if publishable():
        s = stripe.checkout.Session.create(ui_mode="embedded_page", redirect_on_completion="never", **params)  # the portal polls /api/confirm
        return {"id": s.id, "client_secret": s.client_secret}
    s = stripe.checkout.Session.create(success_url=back, cancel_url=f"{base_url}/?view=maker#billing", **params)
    return {"id": s.id, "url": s.url}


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
    name = f"{oem['name']} demo clock"
    for old in stripe.test_helpers.TestClock.list(limit=100).auto_paging_iter():
        if old.name == name:
            stripe.test_helpers.TestClock.delete(old.id)  # leftover from a previous host or database; the sandbox allows few clocks
    clock = stripe.test_helpers.TestClock.create(frozen_time=int(time.time()), name=name)
    c = stripe.Customer.create(name=oem["name"], description=f"OEM using Third Hand, {oem['city']}", test_clock=clock.id,
                               metadata={"oem_id": str(oem["id"])})
    store.set_oem(oem["id"], stripe_customer=c.id, stripe_clock=clock.id)
    return store.oem(oem["id"])


def test_card_signup(oem: dict) -> dict:
    """Sandbox shortcut for the Checkout sign-up: Stripe's test Visa as the saved card, then the metered subscription."""
    oem = ensure_customer(oem)
    pm = stripe.PaymentMethod.attach("pm_card_visa", customer=oem["stripe_customer"])
    stripe.Customer.modify(oem["stripe_customer"], invoice_settings={"default_payment_method": pm.id})
    sub = stripe.Subscription.create(customer=oem["stripe_customer"], items=[{"price": core()["price"]}])
    store.set_oem(oem["id"], stripe_subscription=sub.id)
    return store.oem(oem["id"])


def plan_checkout(oem: dict, plan: str, base_url: str) -> dict:
    """Subscribe the OEM: the plan fee (if any) plus the metered per-minute price, saving the card."""
    oem = ensure_customer(oem)
    items = [{"price": core()["price"]}]
    if PLANS[plan]["fee"]:
        items.insert(0, {"price": plan_price(plan), "quantity": 1})
    return _session(base_url, mode="subscription", customer=oem["stripe_customer"], line_items=items,
                    billing_address_collection="required", metadata={"kind": "plan", "oem_id": str(oem["id"]), "plan": plan})


def topup_checkout(oem: dict, cents: int, base_url: str) -> dict:
    """One-time payment that becomes another credit grant."""
    oem = ensure_customer(oem)
    return _session(base_url, mode="payment", customer=oem["stripe_customer"],
                    line_items=[{"quantity": 1, "price_data": {"currency": "usd", "unit_amount": cents, "product_data": {"name": "Third Hand credits"}}}],
                    metadata={"kind": "topup", "oem_id": str(oem["id"]), "cents": str(cents)})


def change_plan(oem: dict, plan: str) -> None:
    """Move a subscribed OEM to another plan. A paid-for upgrade is invoiced now, prorated; its credits arrive with the invoice."""
    sub = stripe.Subscription.retrieve(oem["stripe_subscription"])
    cur = next((i for i in sub["items"].data if (i.price.lookup_key or "").startswith(PLAN_KEY)), None)
    if not PLANS[plan]["fee"]:
        if cur:
            stripe.Subscription.modify(sub.id, items=[{"id": cur.id, "deleted": True}], proration_behavior="none")
    else:
        item = {"id": cur.id, "price": plan_price(plan)} if cur else {"price": plan_price(plan)}
        stripe.Subscription.modify(sub.id, items=[item], proration_behavior="always_invoice", payment_behavior="error_if_incomplete")
    store.set_oem(oem["id"], plan=plan)
    _grant_plan_credits(store.oem(oem["id"]), stripe.Invoice.list(customer=oem["stripe_customer"], limit=12).data)


_plan_by_price: dict = {}


def _price_id(line) -> str:
    """The Stripe price a line item was billed with (the field moved between API versions)."""
    d = line.to_dict()
    return (d.get("pricing") or {}).get("price_details", {}).get("price") or (d.get("price") or {}).get("id") or ""


def _grant_plan_credits(oem: dict, invoices) -> None:
    """Plan fees come back as usage credits: one grant per paid invoice line of a plan (the ref is the invoice id, so repeats are no-ops)."""
    if not _plan_by_price:
        _plan_by_price.update({plan_price(p): v for p, v in PLANS.items() if v["fee"]})
    for inv in invoices:
        if inv.status != "paid":
            continue
        cents = sum(plan["credit"] * line.amount // plan["fee"] for line in inv.lines.data
                    if (plan := _plan_by_price.get(_price_id(line))))  # an upgrade nets its unused-time refund (a negative line) off the new credit
        if cents:
            grant_credits(oem, cents, "plan", f"plan-{inv.id}")


def _meta(obj) -> dict:
    return obj.metadata.to_dict() if obj.metadata else {}


def confirm_session(session_id: str) -> str:
    """Apply a finished sign-up or top-up Checkout (the return URL calls this; no webhook needed). Returns what happened."""
    s = stripe.checkout.Session.retrieve(session_id, expand=["subscription"])
    meta = _meta(s)
    oem = store.oem(int(meta.get("oem_id", 1)))
    if meta.get("kind") in ("signup", "plan") and s.status == "complete" and s.subscription:
        pm = s.subscription.default_payment_method
        if pm:  # the saved card also pays the one-off onboarding invoices
            stripe.Customer.modify(oem["stripe_customer"], invoice_settings={"default_payment_method": pm})
        store.set_oem(oem["id"], stripe_subscription=s.subscription.id, plan=meta.get("plan") or "payg")
        oem = store.oem(oem["id"])
        _grant_plan_credits(oem, stripe.Invoice.list(customer=oem["stripe_customer"], limit=12).data)
        return "signed up"
    if meta.get("kind") == "topup" and s.payment_status == "paid":
        return "credits added" if grant_credits(oem, int(meta["cents"]), "top-up", s.id) else "already applied"
    return "not completed"


def purchase_machine(buyer_id: int, model: str, site: str = "", country: str = "") -> dict:
    """A buyer purchases a machine from the OEM: the OEM is charged the onboarding fee, which becomes credits."""
    oem = store.oem()
    if enabled() and not (oem["stripe_customer"] and oem["stripe_subscription"]):
        raise ValueError(f"{oem['name']} has not signed up yet: it has no saved card")
    machine = store.add_machine(buyer_id, model, site, country)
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


def onboard_buyer(name: str, model: str, site: str, country: str) -> dict:
    """Sign up a new buyer with their first machine: the buyer, the sale and the onboarding fee in one step (all undone on failure)."""
    oem = store.oem()
    if enabled() and not (oem["stripe_customer"] and oem["stripe_subscription"]):
        raise ValueError(f"{oem['name']} has no payment method yet: choose a plan in Billing first")
    buyer = store.add_buyer(name)
    try:
        return {**purchase_machine(buyer["id"], model, site, country), "buyer": buyer}
    except Exception:
        store.delete_buyer(buyer["id"])
        raise


def handle_webhook(payload: bytes, signature: str) -> None:
    """Verify and apply a Stripe webhook. Raises ValueError / SignatureVerificationError on bad input."""
    secret = os.getenv("STRIPE_WEBHOOK_SECRET")
    if not secret:
        raise ValueError("STRIPE_WEBHOOK_SECRET not set")
    event = stripe.Webhook.construct_event(payload, signature, secret)
    obj = event.data.object
    if event.type == "checkout.session.completed":
        meta = _meta(obj)
        if obj.payment_status == "paid" and meta.get("order_id"):
            store.set_order(int(meta["order_id"]), status="paid")
        elif meta.get("kind") in ("topup", "plan", "signup"):
            confirm_session(obj.id)
    elif event.type == "invoice.paid" and _meta(obj).get("kind") == "onboarding":
        oem = store.oem(int(_meta(obj)["oem_id"]))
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
    invs = stripe.Invoice.list(customer=oem["stripe_customer"], limit=12).data
    _grant_plan_credits(oem, invs)  # a renewal or an upgrade is noticed here: no webhook needed
    return [{"id": inv.id, "reason": inv.billing_reason, "status": inv.status, "subtotal": inv.subtotal, "total": inv.total,
             "due": inv.amount_due, "lines": _lines(inv), "created": inv.created, "url": inv.hosted_invoice_url}
            for inv in invs if inv.status != "draft"][:6]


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
    """Make sure the meter, the $1/minute price and the OEM's Stripe customer (on a test clock) exist.
    test_card=True also saves Stripe's test Visa and starts the subscription, skipping the Checkout sign-up."""
    oem = ensure_customer(store.oem())
    if test_card and not oem["stripe_subscription"]:
        oem = test_card_signup(oem)
    return {**core(), "customer": oem["stripe_customer"], "clock": oem["stripe_clock"], "subscription": oem["stripe_subscription"]}


def reset_demo() -> None:
    """Start the story over: a new Stripe customer for the OEM, and forget local credits and sessions. Sandbox only."""
    oem = store.oem()
    if enabled() and oem["stripe_clock"]:
        stripe.test_helpers.TestClock.delete(oem["stripe_clock"])  # also removes its customer and subscription
    store.run("delete from credits where oem_id = 1")
    store.run("delete from sessions where oem_id = 1")
    seeded = tuple(m[0] for m in store.SEED_MACHINES)
    store.run(f"delete from machines where serial not in ({','.join('?' * len(seeded))})", *seeded)  # machines sold during the demo
    store.set_oem(1, stripe_customer=None, stripe_subscription=None, stripe_clock=None, plan=None)


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] not in ("setup", "reset-demo") or not set(args[1:]) <= {"--test-card"}:
        sys.exit("usage: uv run billing.py setup [--test-card] | reset-demo [--test-card]")
    if not enabled():
        sys.exit("Set STRIPE_SECRET_KEY to your sandbox test key (sk_test_...) in .env.local first.")
    if args[0] == "reset-demo":
        reset_demo()
    print(json.dumps(setup("--test-card" in args), indent=2))
