"""Local dev server: serves the built UI (ui/dist), the voice WebSocket (Sarvam), and the Stripe + repair-log API.

WS   /voice?serial=                          -> live voice session (see voice.py)
GET  /api/machine?serial=                    -> machine, repair history, orders
GET  /api/catalog                            -> orderable parts
POST /api/checkout        {serial, sku, qty} -> order with a Stripe Checkout URL
GET  /api/order?id=                          -> order status (asks Stripe if still pending)
POST /stripe/webhook                         -> checkout.session.completed marks the order paid
GET  /api/dashboard                          -> OEM dashboard: credits, usage per buyer, fleet, invoices, clock
POST /api/purchase        {buyer_id, model}  -> a buyer purchases a machine: OEM pays the onboarding fee, it becomes credits
POST /api/oem/signup | /api/oem/topup {cents} -> Stripe Checkout URL (save the OEM's card | buy more credits)
GET  /api/confirm?session=                   -> apply a finished sign-up or top-up Checkout
POST /api/clock/advance                      -> sandbox: jump the OEM's test clock to month end

shortcut: no auth on these routes, fine for a local demo; add auth before exposing them publicly.
"""

import asyncio
import hmac
import logging
import os
from pathlib import Path

import aiohttp
import stripe
from aiohttp import web
from dotenv import load_dotenv

import agent
import billing
import store
import voice

ROOT = Path(__file__).parent
os.chdir(ROOT)  # run from anywhere
load_dotenv(".env.local")
PORT = int(os.getenv("PORT", "8000"))
HOST = os.getenv("HOST", "127.0.0.1")  # 0.0.0.0 when deployed
ORIGINS = {o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()}  # browser origins of the hosted UI
PASSCODE = os.getenv("DEMO_PASSCODE", "")
OPEN = os.getenv("DEMO_OPEN") == "1"  # shortcut: no login at all, for judges; remove the variable to lock again
LOCKED = not OPEN and bool(PASSCODE or os.getenv("RENDER"))  # on Render without a passcode: refuse unless explicitly open
logging.basicConfig(level=logging.INFO)
log = logging.getLogger("third-hand")


def base_url(request: web.Request) -> str:
    """Where Stripe sends people back to: the hosted UI if PUBLIC_URL is set, else this server."""
    return os.getenv("PUBLIC_URL") or f"{request.scheme}://{request.host}"


@web.middleware
async def guard(request: web.Request, handler):
    """CORS for the hosted UI, plus the demo passcode on /api and /voice (the webhook stays open: Stripe signs it)."""
    origin = request.headers.get("Origin", "")
    cors = {"Access-Control-Allow-Origin": origin, "Vary": "Origin", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, X-Demo-Key"} if origin in ORIGINS else {}
    if request.method == "OPTIONS":
        return web.Response(status=204, headers=cors)
    if request.path == "/voice" and origin and ORIGINS and origin not in ORIGINS:
        return web.json_response({"error": "origin not allowed"}, status=403)
    if LOCKED and (request.path.startswith("/api/") or request.path == "/voice"):
        sent = request.headers.get("X-Demo-Key") or request.query.get("key", "")
        if not PASSCODE:
            return web.json_response({"error": "DEMO_PASSCODE is not set on the server"}, status=503, headers=cors)
        if not hmac.compare_digest(sent.encode(), PASSCODE.encode()):
            return web.json_response({"error": "passcode required"}, status=401, headers=cors)
    try:
        resp = await handler(request)
    except web.HTTPException as e:
        e.headers.update(cors)
        raise
    if not resp.prepared:  # a websocket is already upgraded; browsers do not apply CORS to it
        resp.headers.update(cors)
    return resp


async def machine(request: web.Request) -> web.Response:
    m = await asyncio.to_thread(store.machine, request.query.get("serial"))
    return web.json_response(m) if m else web.json_response({"error": "unknown serial"}, status=404)


async def catalog(request: web.Request) -> web.Response:
    return web.json_response(store.CATALOG)


async def order(request: web.Request) -> web.Response:
    q = request.query.get("id", "0")
    o = await asyncio.to_thread(store.order, int(q) if q.isdigit() else 0)
    if not o:
        return web.json_response({"error": "unknown order"}, status=404)
    try:
        o = await asyncio.to_thread(billing.refresh_order, o)
    except stripe.StripeError as e:
        o["stripe_error"] = str(e)
    return web.json_response(o)


async def dashboard(request: web.Request) -> web.Response:
    d = await asyncio.to_thread(store.dashboard)
    o = d["oem"]
    d["stripe"] = billing.enabled()
    d["cents_per_minute"] = billing.CENTS_PER_MINUTE
    d["signed_up"] = bool(o["stripe_subscription"])
    try:
        d["invoice"] = await asyncio.to_thread(billing.invoice_preview, o)
        d["invoices"] = await asyncio.to_thread(billing.recent_invoices, o)
        d["clock"] = await asyncio.to_thread(billing.clock_state, o)
    except stripe.StripeError as e:
        d["invoice"], d["invoices"], d["clock"], d["stripe_error"] = None, [], None, str(e)
    return web.json_response(d)


async def body(request: web.Request) -> dict:
    try:
        data = await request.json()
    except ValueError:
        raise web.HTTPBadRequest(text="invalid JSON")
    return data if isinstance(data, dict) else {}


async def stripe_call(fn, *args) -> web.Response:
    """Run a blocking billing call; Stripe or validation errors become JSON for the dashboard."""
    try:
        return web.json_response(await asyncio.to_thread(fn, *args))
    except (stripe.StripeError, ValueError) as e:
        return web.json_response({"error": str(e)}, status=402)


async def purchase(request: web.Request) -> web.Response:
    data = await body(request)
    buyer_id, model = data.get("buyer_id"), data.get("model")
    if model not in store.MODELS or not store.rows("select 1 from buyers where id = ?", buyer_id):
        return web.json_response({"error": "unknown buyer or model"}, status=400)
    return await stripe_call(billing.purchase_machine, buyer_id, model)


async def signup(request: web.Request) -> web.Response:
    if not billing.enabled():
        return web.json_response({"error": "Stripe is off"}, status=400)
    base, oem = base_url(request), store.oem()
    return await stripe_call(lambda: {"url": billing.signup_checkout(oem, base)})


async def topup(request: web.Request) -> web.Response:
    cents = (await body(request)).get("cents")
    if not billing.enabled() or not isinstance(cents, int) or not 1000 <= cents <= 100000:
        return web.json_response({"error": "Stripe is off, or the top-up is outside $10 to $1000"}, status=400)
    base, oem = base_url(request), store.oem()
    return await stripe_call(lambda: {"url": billing.topup_checkout(oem, cents, base)})


async def confirm(request: web.Request) -> web.Response:
    sid = request.query.get("session", "")
    if not sid.startswith("cs_") or not billing.enabled():
        return web.json_response({"error": "bad session"}, status=400)
    return await stripe_call(lambda: {"result": billing.confirm_session(sid)})


async def advance_clock(request: web.Request) -> web.Response:
    if not (billing.enabled() and store.oem()["stripe_clock"]):
        return web.json_response({"error": "no test clock (Stripe off or customer not created)"}, status=400)
    return await stripe_call(billing.jump_to_month_end, store.oem())


async def checkout(request: web.Request) -> web.Response:
    try:
        data = await request.json()
    except ValueError:
        return web.json_response({"error": "invalid JSON"}, status=400)
    serial, sku, qty = str(data.get("serial") or ""), str(data.get("sku") or ""), data.get("qty", 1)
    if sku not in store.CATALOG or not isinstance(qty, int) or not 1 <= qty <= 20:
        return web.json_response({"error": "unknown part or bad quantity"}, status=400)
    o = await asyncio.to_thread(store.add_order, serial, sku, qty)
    try:
        o = await asyncio.to_thread(billing.create_checkout, o, base_url(request))
    except stripe.StripeError as e:
        return web.json_response({**o, "error": str(e)}, status=502)
    return web.json_response({**o, "stripe": billing.enabled()}, status=201)


async def webhook(request: web.Request) -> web.Response:
    try:
        await asyncio.to_thread(billing.handle_webhook, await request.read(), request.headers.get("Stripe-Signature", ""))
    except (ValueError, stripe.SignatureVerificationError) as e:
        return web.json_response({"error": str(e)}, status=400)
    return web.json_response({"received": True})


async def voice_ws(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(max_msg_size=2**20)
    await ws.prepare(request)
    if not os.getenv("SARVAM_API_KEY"):
        await ws.send_json({"type": "error", "message": "SARVAM_API_KEY is missing in .env.local"})
        await ws.close()
        return ws
    serial = request.query.get("serial", "")
    if serial and not await asyncio.to_thread(store.machine, serial):
        serial = ""  # unknown serial: still talk, just without machine history
    sid = await asyncio.to_thread(store.start_session, serial)
    outcome = "ok"
    try:
        await voice.Voice(ws, request.app["http"], serial).run()
    except Exception as e:
        outcome = "error"  # crashed sessions are never billed
        log.exception("voice session failed")
        if not ws.closed:
            await ws.send_json({"type": "error", "message": str(e)})
    finally:
        await voice.bill(sid, outcome)
        await ws.close()
    return ws


async def index(request: web.Request) -> web.FileResponse:
    return web.FileResponse(ROOT / "ui" / "dist" / "index.html")


async def http_session(app: web.Application):
    async with aiohttp.ClientSession() as s:
        app["http"] = s
        yield


def make_app() -> web.Application:
    app = web.Application(middlewares=[guard])
    app.cleanup_ctx.append(http_session)
    app.add_routes([
        web.get("/voice", voice_ws), web.get("/api/machine", machine), web.get("/api/catalog", catalog),
        web.get("/api/order", order), web.get("/api/dashboard", dashboard),
        web.post("/api/checkout", checkout), web.post("/api/purchase", purchase), web.get("/api/confirm", confirm),
        web.post("/api/oem/signup", signup), web.post("/api/oem/topup", topup),
        web.post("/api/clock/advance", advance_clock), web.post("/stripe/webhook", webhook), ])
    if (ROOT / "ui" / "dist").exists():  # the hosted backend has no UI build; Vercel serves it
        app.router.add_get("/", index)
        app.router.add_static("/", ROOT / "ui" / "dist")
    return app


if __name__ == "__main__":
    store.db()  # create and seed the demo fleet
    print(f"{agent.AGENT_NAME} viewer: http://localhost:{PORT}  (maker dashboard: /?view=maker)")
    print(f"Stripe: {'sandbox on' if billing.enabled() else 'off (set STRIPE_SECRET_KEY=sk_test_... to enable)'}")
    print(f"Sarvam: {'key set' if os.getenv('SARVAM_API_KEY') else 'OFF (set SARVAM_API_KEY in .env.local to enable voice)'}")
    web.run_app(make_app(), host=HOST, port=PORT, print=None)
