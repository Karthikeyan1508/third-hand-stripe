"""Guard check: passcode, CORS and fail-closed behaviour (no network, no keys). Run: uv run python test_server.py"""
import asyncio
import os
import tempfile
from pathlib import Path

os.environ.update(DEMO_PASSCODE="pw", ALLOWED_ORIGINS="https://ui.example")
os.environ.pop("STRIPE_SECRET_KEY", None)

import store  # noqa: E402

store.DB = Path(tempfile.mkdtemp()) / "t.db"
import server  # noqa: E402
from aiohttp.test_utils import TestClient, TestServer  # noqa: E402


async def main():
    async with TestClient(TestServer(server.make_app())) as c:
        ui = {"Origin": "https://ui.example"}
        assert (await c.get("/api/catalog")).status == 401  # no passcode
        assert (await c.get("/api/catalog", headers={"X-Demo-Key": "nope"})).status == 401
        ok = await c.get("/api/catalog", headers={"X-Demo-Key": "pw", **ui})
        assert ok.status == 200 and ok.headers["Access-Control-Allow-Origin"] == "https://ui.example"
        pre = await c.options("/api/catalog", headers={**ui, "Access-Control-Request-Headers": "x-demo-key"})
        assert pre.status == 204 and "X-Demo-Key" in pre.headers["Access-Control-Allow-Headers"]
        other = await c.get("/api/catalog", headers={"X-Demo-Key": "pw", "Origin": "https://evil.example"})
        assert other.status == 200 and "Access-Control-Allow-Origin" not in other.headers  # browser would block it
        assert (await c.get("/voice", headers={"Origin": "https://evil.example"})).status == 403
        assert (await c.get("/voice")).status == 401
        assert (await c.post("/stripe/webhook", data=b"{}")).status == 400  # reached the handler: Stripe signs this route
        h = {"X-Demo-Key": "pw"}
        pid = (await (await c.get("/api/catalog", headers=h)).json()) and store.products()[0]["id"]
        up = await c.post(f"/api/docs?product={pid}&name=part.svg", data=b"<svg onload=alert(1)/>", headers=h)
        assert up.status == 200, await up.text()
        got = await c.get(f"/api/doc?id={(await up.json())['id']}&key=pw")  # <img src> cannot send headers: the key rides in the URL
        assert got.status == 200 and "sandbox" in got.headers["Content-Security-Policy"] and got.headers["X-Content-Type-Options"] == "nosniff"
        assert (await c.post(f"/api/docs?product={pid}&name=a.pdf", data=b"x" * (store.MAX_DOC + 1), headers=h)).status in (400, 413)
        assert (await c.post("/api/product", json={"id": pid, "manual": "x" * (store.MAX_MANUAL + 1)}, headers=h)).status == 400
        assert (await c.post("/api/product", json={"id": pid, "fee_cents": -5}, headers=h)).status == 400
        assert (await c.post("/api/product", json={"id": pid, "manual": "# edited"}, headers=h)).status == 200
        assert (await c.get(f"/api/product?id={pid}", headers=h)).status == 200
        assert (await c.post("/api/buyers", json={"name": " "}, headers=h)).status == 400
        server.LOCKED, server.OPEN = False, True  # same as DEMO_OPEN=1
        assert (await c.get("/api/catalog")).status == 200
        server.LOCKED, server.OPEN = True, False
        server.PASSCODE = ""  # deployed without a passcode: refuse everything guarded
        assert (await c.get("/api/catalog", headers={"X-Demo-Key": ""})).status == 503
    print("server guard ok")


asyncio.run(main())
