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
MODELS = {  # model -> (serial prefix, onboarding fee in cents)
    "TH-132M": ("TH132", 10000),
    "Pump": ("PMP", 10000),
    "Large pump": ("LPM", 20000),
    "Compressor": ("CMP", 30000),
}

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
  stripe_clock text);
create table if not exists buyers (id integer primary key, oem_id integer, label text, name text);
create table if not exists credits (id integer primary key, oem_id integer, cents integer, source text, ref text unique, created real);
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
                                ("sessions", "buyer_id", "integer"), ("sessions", "oem_id", "integer")]:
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
    con.execute("update machines set fee_cents = ? where fee_cents is null", (MODELS["TH-132M"][1],))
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


def add_machine(buyer_id: int, model: str) -> dict:
    """Sell a machine to a buyer. Returns the new machine; the caller charges its onboarding fee."""
    prefix, fee = MODELS[model]
    b = rows("select * from buyers where id = ?", buyer_id)[0]
    n = len(rows("select serial from machines where serial like ?", prefix + "-%")) + 1
    serial = f"{prefix}-{time.strftime('%y%m')}-{n:04d}"
    with db() as con:
        con.execute("insert into machines (serial, model, owner, site, country, installed, buyer_id, fee_cents) values (?,?,?,?,?,?,?,?)",
                    (serial, model, b["name"], "Site to be confirmed", "", time.strftime("%Y-%m-%d"), buyer_id, fee))
    return machine(serial)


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
        "models": {k: v[1] for k, v in MODELS.items()},
        "buyers": rows("""select b.id, b.label, b.name,
                          (select count(*) from machines m where m.buyer_id = b.id) machines,
                          coalesce((select sum(s.minutes) from sessions s where s.buyer_id = b.id), 0) minutes,
                          coalesce((select count(*) from sessions s where s.buyer_id = b.id and s.minutes > 0), 0) sessions
                          from buyers b where b.oem_id = 1 order by b.label"""),
        "machines": rows("""select m.*, (select count(*) from repairs r where r.serial = m.serial) repairs,
                            (select max(created) from repairs r where r.serial = m.serial) last_repair
                            from machines m order by serial"""),
        "top_parts": rows("select part, count(*) n from repairs group by part order by n desc limit 6"),
        "recent_repairs": rows("select * from repairs order by created desc limit 8"),
        "sessions": rows("""select count(*) n, coalesce(sum(minutes),0) minutes,
                            coalesce(sum(case when minutes = 0 and ended is not null then 1 else 0 end),0) unbilled
                            from sessions""")[0],
        "orders": rows("""select count(*) n, coalesce(sum(case when status='paid' then cents end),0) paid_cents
                          from orders""")[0],
    }
