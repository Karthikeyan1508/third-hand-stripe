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
        server.LOCKED, server.OPEN = False, True  # same as DEMO_OPEN=1
        assert (await c.get("/api/catalog")).status == 200
        server.LOCKED, server.OPEN = True, False
        server.PASSCODE = ""  # deployed without a passcode: refuse everything guarded
        assert (await c.get("/api/catalog", headers={"X-Demo-Key": ""})).status == 503
    print("server guard ok")


asyncio.run(main())
