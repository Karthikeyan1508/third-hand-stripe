"""SQLite store shared by server.py and voice.py: OEMs, buyers, machines, repairs, part orders, voice sessions, credits.

shortcut: one local SQLite file, fine for a demo; move to Postgres when more than one host writes.
"""

import sqlite3
import time
from pathlib import Path

DB = Path(__file__).parent / "data" / "third_hand.db"

# Business model: the OEM (the only paying customer) pays a one-time onboarding fee per machine it sells.
# The fee becomes credits; every guided repair-minute any of its buyers uses burns those credits; the rest is overage.
CENTS_PER_MINUTE = 100  # $1.00 per guided repair-minute, billed to the OEM
OEM_NAME = "Gulf Pump Services LLC"
KB = Path(__file__).parent / "knowledge"
SEED_PRODUCTS = [  # name, serial prefix, category, onboarding fee in cents, description, manual file
    ("TH-132M", "TH132", "Motor", 10000, "IEC 132M, 7.5 kW, 4-pole TEFC induction motor", Path(__file__).parent / "ui" / "public" / "manual.md"),
    ("Pump", "PMP", "Pump", 10000, "Close-coupled end-suction centrifugal pump, 60 m3/h", KB / "pump.md"),
    ("Large pump", "LPM", "Pump", 20000, "Split-case double-suction pump, 400 m3/h", KB / "large-pump.md"),
    ("Compressor", "CMP", "Compressor", 30000, "Oil-injected screw compressor, 15 m3/min", KB / "compressor.md"),
]
MAX_MANUAL = 30000  # characters: the agent reads the whole manual on every call
MAX_DOC = 2 * 1024 * 1024  # bytes per uploaded file; shortcut: files live in SQLite, move them to object storage when they grow
MAX_DOCS = 20  # per product

# Parts a technician can order. Keys are part ids (engine.ts) or kits. Prices in US cents.
CATALOG = {
    "bearing_kit": {"name": "Bearing kit: 6308-2Z-C3 + 6208-2Z-C3 + wave spring", "cents": 5900, "parts": ["front_bearing", "rear_bearing"]},
    "front_bearing": {"name": "DE bearing 6308-2Z-C3", "cents": 3800, "parts": ["front_bearing"]},
    "rear_bearing": {"name": "NDE bearing 6208-2Z-C3", "cents": 2400, "parts": ["rear_bearing"]},
    "cooling_fan": {"name": "Cooling fan, polypropylene, 38 mm bore", "cents": 1800, "parts": ["cooling_fan"]},
    "fan_cover": {"name": "Fan cover, steel, IEC 132", "cents": 3200, "parts": ["fan_cover"]},
    "terminal_box": {"name": "Terminal box kit: gasket, 6 brass studs, links", "cents": 1500, "parts": ["terminal_box"]},
    "front_end_shield": {"name": "DE end shield, IEC 132, machined bore", "cents": 8900, "parts": ["front_end_shield"]},
    "rear_end_shield": {"name": "NDE end shield, IEC 132, with wave spring", "cents": 7900, "parts": ["rear_end_shield"]},
}

SCHEMA = """
create table if not exists oems (id integer primary key, name text, city text, stripe_customer text, stripe_subscription text,
  stripe_clock text, plan text);
create table if not exists buyers (id integer primary key, oem_id integer, label text, name text);
create table if not exists credits (id integer primary key, oem_id integer, cents integer, source text, ref text unique, created real);
create table if not exists products (id integer primary key, oem_id integer, name text, model text, prefix text, category text,
  fee_cents integer, description text default '', manual text default '', updated real);
create table if not exists docs (id integer primary key, product_id integer, name text, kind text, mime text, size integer, data blob, created real);
create table if not exists machines (serial text primary key, model text, owner text, site text, country text, installed text);
create table if not exists repairs (id integer primary key, serial text, part text, symptom text, fix text, created real);
create table if not exists orders (id integer primary key, serial text, sku text, qty integer, cents integer,
  status text default 'pending', checkout_id text, url text, created real);
create table if not exists sessions (id integer primary key, serial text, started real, ended real,
  seconds real, minutes integer default 0, outcome text);
"""

# Demo fleet: an Indian maker's motors installed at dealers abroad.
SEED_MACHINES = [
    ("TH132-2407-0193", "TH-132M", "Rift Valley Pumps", "Nakuru water works", "Kenya", "2024-07-18"),
    ("TH132-2409-0412", "TH-132M", "Gulf Cooling LLC", "Jebel Ali chiller plant", "UAE", "2024-09-02"),
    ("TH132-2411-0087", "TH-132M", "Lagoon Agro Ltd", "Ikorodu feed mill", "Nigeria", "2024-11-25"),
]
SEED_REPAIRS = [
    ("TH132-2407-0193", "front_bearing", "DE bearing 93 C, rumble", "Realigned coupling, replaced DE and NDE bearings", 120),
    ("TH132-2407-0193", "fan_cover", "Overheating, frame 95 C", "Cleared blocked fan cover grill", 64),
    ("TH132-2409-0412", "terminal_box", "Trips on start", "Retightened loose W1 lug to 3 Nm", 51),
    ("TH132-2409-0412", "front_bearing", "Vibration 4.8 mm/s", "Shimmed soft foot, replaced DE bearing", 23),
    ("TH132-2411-0087", "cooling_fan", "Rattle at rear", "Refitted loose fan, new retaining clip", 9),
]


def _add_column(con: sqlite3.Connection, table: str, column: str, decl: str) -> None:
    if column not in [r["name"] for r in con.execute(f"pragma table_info({table})")]:
        con.execute(f"alter table {table} add column {column} {decl}")


def db() -> sqlite3.Connection:
    DB.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DB, timeout=10)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    for table, column, decl in [("machines", "buyer_id", "integer"), ("machines", "fee_cents", "integer"),
                                ("sessions", "buyer_id", "integer"), ("sessions", "oem_id", "integer"), ("oems", "plan", "text")]:
        _add_column(con, table, column, decl)  # upgrades a database made before the OEM model
    if not con.execute("select 1 from oems limit 1").fetchone():
        con.execute("insert into oems (id, name, city) values (1, ?, 'Dubai')", (OEM_NAME,))
        owners = [r[0] for r in con.execute("select distinct owner from machines order by rowid")] or [m[2] for m in SEED_MACHINES]
        for label, name in zip("ABC", owners):
            con.execute("insert into buyers (oem_id, label, name) values (1, ?, ?)", (label, name))
        con.commit()
    if not con.execute("select 1 from machines limit 1").fetchone():
        con.executemany("insert into machines (serial, model, owner, site, country, installed) values (?,?,?,?,?,?)", SEED_MACHINES)
        now = time.time()
        con.executemany(
            "insert into repairs (serial, part, symptom, fix, created) values (?,?,?,?,?)",
            [(s, p, sy, f, now - days * 86400) for s, p, sy, f, days in SEED_REPAIRS],
        )
        con.commit()
    if not con.execute("select 1 from products limit 1").fetchone():
        for name, prefix, category, fee, desc, file in SEED_PRODUCTS:
            manual = file.read_text(encoding="utf-8") if file.exists() else ""
            con.execute("insert into products (oem_id, name, model, prefix, category, fee_cents, description, manual, updated) values (1,?,?,?,?,?,?,?,?)",
                        (name, name, prefix, category, fee, desc, manual, time.time()))
    first = con.execute("select id from products order by id limit 1").fetchone()
    if first and not con.execute("select 1 from docs where product_id = ?", (first[0],)).fetchone():  # sample files so a fresh database is not empty
        for f in sorted((KB / "files").glob("*")):
            ext = f.suffix.lstrip(".").lower()
            kind = next((k for k, exts in DOC_KINDS.items() if ext in exts), "document")
            con.execute("insert into docs (product_id, name, kind, mime, size, data, created) values (?,?,?,?,?,?,?)",
                        (first[0], f.name, kind, DOC_MIME.get(ext, "text/plain"), f.stat().st_size, f.read_bytes(), time.time()))
    con.execute("update machines set fee_cents = ? where fee_cents is null", (SEED_PRODUCTS[0][3],))
    con.execute("update machines set buyer_id = (select id from buyers where buyers.name = machines.owner) where buyer_id is null")
    con.commit()
    return con


def rows(sql: str, *args) -> list[dict]:
    with db() as con:
        return [dict(r) for r in con.execute(sql, args)]


def run(sql: str, *args) -> int:
    with db() as con:
        return con.execute(sql, args).lastrowid


def machine(serial: str | None) -> dict | None:
    if not serial:
        return None
    found = rows("select * from machines where serial = ?", serial)
    if not found:
        return None
    m = found[0]
    m["repairs"] = rows("select * from repairs where serial = ? order by created desc limit 10", serial)
    m["orders"] = rows("select * from orders where serial = ? order by created desc limit 10", serial)
    return m


def add_repair(serial: str, part: str, symptom: str, fix: str) -> int:
    return run("insert into repairs (serial, part, symptom, fix, created) values (?,?,?,?,?)",
               serial, part, symptom, fix, time.time())


def add_order(serial: str, sku: str, qty: int) -> dict:
    item = CATALOG[sku]
    oid = run("insert into orders (serial, sku, qty, cents, created) values (?,?,?,?,?)",
              serial, sku, qty, item["cents"] * qty, time.time())
    return order(oid)


def order(oid: int) -> dict | None:
    found = rows("select * from orders where id = ?", oid)
    if not found:
        return None
    o = found[0]
    o["name"] = CATALOG.get(o["sku"], {}).get("name", o["sku"])
    return o


def set_order(oid: int, **fields) -> None:
    cols = ", ".join(f"{k} = ?" for k in fields)
    run(f"update orders set {cols} where id = ?", *fields.values(), oid)


# Billing rule: sessions under 30 s or that ended in an error are never billed; others round up to whole minutes.
MIN_BILLABLE_SECONDS = 30


def billable_minutes(seconds: float, outcome: str) -> int:
    if outcome == "error" or seconds < MIN_BILLABLE_SECONDS:
        return 0
    return int(-(-seconds // 60))  # ceil


def start_session(serial: str) -> int:
    """Record a voice session. Its minutes are billed to the OEM that sold the machine (none if the serial is unknown)."""
    m = rows("select m.buyer_id, b.oem_id from machines m join buyers b on b.id = m.buyer_id where m.serial = ?", serial)
    buyer_id, oem_id = (m[0]["buyer_id"], m[0]["oem_id"]) if m else (None, None)
    return run("insert into sessions (serial, buyer_id, oem_id, started) values (?,?,?,?)", serial, buyer_id, oem_id, time.time())


def end_session(sid: int, outcome: str) -> int:
    s = rows("select started from sessions where id = ?", sid)[0]
    ended = time.time()
    minutes = billable_minutes(ended - s["started"], outcome)
    run("update sessions set ended = ?, seconds = ?, minutes = ?, outcome = ? where id = ?",
        ended, ended - s["started"], minutes, outcome, sid)
    return minutes


def oem(oid: int = 1) -> dict:
    return rows("select * from oems where id = ?", oid)[0]


def set_oem(oid: int, **fields) -> None:
    cols = ", ".join(f"{k} = ?" for k in fields)
    run(f"update oems set {cols} where id = ?", *fields.values(), oid)


def session_oem(sid: int) -> dict | None:
    found = rows("select o.* from sessions s join oems o on o.id = s.oem_id where s.id = ?", sid)
    return found[0] if found else None


def add_machine(buyer_id: int, model: str, site: str = "", country: str = "") -> dict:
    """Sell a machine to a buyer. Returns the new machine; the caller charges its onboarding fee."""
    p = rows("select * from products where oem_id = 1 and model = ?", model)[0]
    prefix, fee = p["prefix"], p["fee_cents"]
    b = rows("select * from buyers where id = ?", buyer_id)[0]
    n = len(rows("select serial from machines where serial like ?", prefix + "-%")) + 1
    serial = f"{prefix}-{time.strftime('%y%m')}-{n:04d}"
    with db() as con:
        con.execute("insert into machines (serial, model, owner, site, country, installed, buyer_id, fee_cents) values (?,?,?,?,?,?,?,?)",
                    (serial, model, b["name"], site or "Site to be confirmed", country, time.strftime("%Y-%m-%d"), buyer_id, fee))
    return machine(serial)


def delete_buyer(bid: int) -> None:
    if rows("select 1 from machines where buyer_id = ?", bid):
        raise ValueError("this buyer has machines")
    run("delete from buyers where id = ? and oem_id = 1", bid)


def order_list(limit: int = 100) -> list[dict]:
    """Parts orders with who placed them: the buyer that owns the machine the technician was working on."""
    out = rows("""select o.id, o.serial, o.sku, o.qty, o.cents, o.status, o.created, m.site, m.country, m.model,
                  b.id buyer_id, b.label, b.name buyer from orders o
                  left join machines m on m.serial = o.serial left join buyers b on b.id = m.buyer_id
                  order by o.created desc limit ?""", limit)
    for o in out:
        o["name"] = CATALOG.get(o["sku"], {}).get("name", o["sku"])
    return out


def add_buyer(name: str) -> dict:
    n = len(rows("select id from buyers where oem_id = 1"))
    label = chr(65 + n) if n < 26 else f"B{n + 1}"
    bid = run("insert into buyers (oem_id, label, name) values (1, ?, ?)", label, name)
    return rows("select * from buyers where id = ?", bid)[0]


PRODUCT_COLS = "id, name, model, prefix, category, fee_cents, description, length(manual) manual_chars, updated"


def products() -> list[dict]:
    return rows(f"""select {PRODUCT_COLS},
                    (select count(*) from docs d where d.product_id = p.id) docs,
                    (select count(*) from machines m where m.model = p.model) machines
                    from products p where oem_id = 1 order by id""")


def product(pid: int) -> dict | None:
    found = rows("select * from products where oem_id = 1 and id = ?", pid)
    if not found:
        return None
    return {**found[0], "files": rows("select id, name, kind, mime, size, created from docs where product_id = ? order by id", pid)}


def add_product(name: str, category: str, fee_cents: int, description: str) -> dict:
    if rows("select 1 from products where oem_id = 1 and model = ?", name):
        raise ValueError(f"a product named {name} already exists")
    stem = "".join(c for c in name.upper() if c.isalnum())[:3] or "PRD"
    prefix = stem if not rows("select 1 from products where prefix = ?", stem) else f"{stem[:2]}{len(products())}"
    pid = run("insert into products (oem_id, name, model, prefix, category, fee_cents, description, manual, updated) values (1,?,?,?,?,?,?,'',?)",
              name, name, prefix, category, fee_cents, description, time.time())
    return product(pid)


def save_product(pid: int, **fields) -> dict:
    """Edit a product. Renaming keeps the machines already sold under the old model name."""
    p = product(pid)
    if not p:
        raise ValueError("unknown product")
    if "name" in fields and fields["name"] != p["name"]:
        if rows("select 1 from products where oem_id = 1 and model = ? and id != ?", fields["name"], pid):
            raise ValueError(f"a product named {fields['name']} already exists")
        run("update machines set model = ? where model = ?", fields["name"], p["model"])
        fields["model"] = fields["name"]
    fields["updated"] = time.time()
    run(f"update products set {', '.join(f'{k} = ?' for k in fields)} where id = ?", *fields.values(), pid)
    return product(pid)


def delete_product(pid: int) -> None:
    p = product(pid)
    if p and rows("select 1 from machines where model = ?", p["model"]):
        raise ValueError("machines of this product are in the field; edit it instead")
    run("delete from docs where product_id = ?", pid)
    run("delete from products where id = ? and oem_id = 1", pid)


DOC_KINDS = {"cad": {"dwg", "dxf", "step", "stp", "iges", "igs", "stl", "obj"}, "diagram": {"png", "jpg", "jpeg", "gif", "webp", "svg"}}
DOC_MIME = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "svg": "image/svg+xml", "pdf": "application/pdf"}


def add_doc(pid: int, name: str, data: bytes) -> dict:
    if not product(pid):
        raise ValueError("unknown product")
    if not data or len(data) > MAX_DOC:
        raise ValueError(f"file must be 1 byte to {MAX_DOC // 1024 // 1024} MB")
    if rows("select count(*) n from docs where product_id = ?", pid)[0]["n"] >= MAX_DOCS:
        raise ValueError(f"at most {MAX_DOCS} files per product")
    name = Path(name).name[:120] or "file"
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    kind = next((k for k, exts in DOC_KINDS.items() if ext in exts), "document")
    did = run("insert into docs (product_id, name, kind, mime, size, data, created) values (?,?,?,?,?,?,?)",
              pid, name, kind, DOC_MIME.get(ext, "application/octet-stream"), len(data), data, time.time())
    return rows("select id, name, kind, mime, size, created from docs where id = ?", did)[0]


def doc(did: int) -> dict | None:
    found = rows("select * from docs where id = ?", did)
    return found[0] if found else None


def delete_doc(did: int) -> None:
    run("delete from docs where id = ?", did)


def knowledge(serial: str) -> str | None:
    """The OEM-edited manual for the product this machine is, or None (the agent then uses the built-in motor manual)."""
    found = rows("select p.manual from machines m join products p on p.model = m.model and p.oem_id = 1 where m.serial = ?", serial)
    return found[0]["manual"].strip() or None if found else None


DEMO_USAGE = {"A": [(12, 4), (6, 3), (2, 3)], "B": [(13, 12), (11, 9), (9, 8), (7, 10), (5, 6), (3, 9), (1, 6)], "C": [(10, 8), (8, 6), (4, 9), (0, 7)]}


def seed_usage() -> list[tuple[int, int]]:
    """Sandbox demo: two weeks of guided sessions for buyers A, B, C (10, 60 and 30 minutes). Returns (session id, minutes)."""
    if rows("select 1 from sessions limit 1"):
        raise ValueError("usage already exists; reset the demo first")
    out, now = [], time.time()
    for b in rows("select id, label from buyers where oem_id = 1"):
        m = rows("select serial from machines where buyer_id = ? order by serial limit 1", b["id"])
        for days, minutes in DEMO_USAGE.get(b["label"], []) if m else []:
            started, seconds = now - days * 86400 - 3600, minutes * 60 - 10
            sid = run("insert into sessions (serial, buyer_id, oem_id, started, ended, seconds, minutes, outcome) values (?,?,1,?,?,?,?,'ok')",
                      m[0]["serial"], b["id"], started, started + seconds, seconds, minutes)
            out.append((sid, minutes))
    return out


def add_credit(oem_id: int, cents: int, source: str, ref: str) -> bool:
    """Add credits to the OEM. `ref` (Stripe invoice or session id) makes retries and webhook repeats harmless."""
    try:
        run("insert into credits (oem_id, cents, source, ref, created) values (?,?,?,?,?)", oem_id, cents, source, ref, time.time())
        return True
    except sqlite3.IntegrityError:
        return False


def credit_summary(oem_id: int = 1) -> dict:
    """Credits granted vs minutes used (all buyers). balance and overage never go below zero."""
    granted = rows("select coalesce(sum(cents),0) c from credits where oem_id = ?", oem_id)[0]["c"]
    minutes = rows("select coalesce(sum(minutes),0) m from sessions where oem_id = ?", oem_id)[0]["m"]
    used = minutes * CENTS_PER_MINUTE
    return {"granted": granted, "minutes": minutes, "used": used, "balance": max(0, granted - used), "overage": max(0, used - granted)}


def dashboard() -> dict:
    return {
        "oem": oem(),
        "credits": credit_summary(),
        "products": products(),
        "order_list": order_list(),
        "onboarded": rows("select count(*) n from credits where source = 'onboarding'")[0]["n"],
        "buyers": rows("""select b.id, b.label, b.name,
                          (select count(*) from machines m where m.buyer_id = b.id) machines,
                          coalesce((select sum(s.minutes) from sessions s where s.buyer_id = b.id), 0) minutes,
                          (select count(*) from sessions s where s.buyer_id = b.id and s.ended is not null) calls,
                          (select count(*) from sessions s where s.buyer_id = b.id and s.minutes > 0) sessions,
                          (select max(s.started) from sessions s where s.buyer_id = b.id) last_active,
                          (select count(*) from repairs r join machines m on m.serial = r.serial where m.buyer_id = b.id) repairs
                          from buyers b where b.oem_id = 1 order by b.id"""),
        "daily": rows("""select buyer_id, date(started, 'unixepoch') day, sum(minutes) minutes, count(*) calls
                         from sessions where buyer_id is not null and started > ? group by buyer_id, day""", time.time() - 15 * 86400),
        "machines": rows("""select m.*, (select count(*) from repairs r where r.serial = m.serial) repairs,
                            (select max(created) from repairs r where r.serial = m.serial) last_repair,
                            coalesce((select sum(s.minutes) from sessions s where s.serial = m.serial), 0) minutes
                            from machines m order by serial"""),
        "top_parts": rows("select part, count(*) n from repairs group by part order by n desc limit 6"),
        "recent_repairs": rows("select * from repairs order by created desc limit 8"),
        "sessions": rows("""select count(*) n, coalesce(sum(minutes),0) minutes,
                            coalesce(sum(case when minutes = 0 and ended is not null then 1 else 0 end),0) unbilled
                            from sessions""")[0],
        "orders": rows("""select count(*) n, coalesce(sum(case when status='paid' then cents end),0) paid_cents
                          from orders""")[0],
    }
