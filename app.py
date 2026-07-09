"""
MathKnight Arena - Production Flask Backend
Development by Dixit Bhavsar (R.V Creation)

Primary datastore: SQLite (zero-config, works out of the box on Render).
Optional backup layer: Supabase (Postgres) + Google Sheets, activated only if
the relevant environment variables are present. If they are absent, those
sync calls are silently skipped (wrapped in try/except) and the app runs
100% fine on SQLite alone.

Required env vars for optional Supabase sync:
    SUPABASE_URL, SUPABASE_KEY

Required env vars / files for optional Google Sheets backup:
    GSPREAD_CREDS_JSON   -> path to a Google service account JSON key file
    GSPREAD_SHEET_KEY    -> the target Google Sheet's key (from its URL)

Hidden admin pathway: the frontend triggers a 6-tap gesture on the profile
avatar to reveal an admin login overlay. That overlay posts to
/api/admin/login, which is verified server-side and gates every /api/admin/*
route and the /login-data dashboard behind a signed Flask session cookie.
"""

import os
import re
import hmac
import sqlite3
import uuid
import base64
import hashlib
import binascii
from functools import wraps
from datetime import datetime, date, timedelta

from flask import Flask, request, jsonify, g, send_from_directory, render_template, session
from cryptography.fernet import Fernet, InvalidToken

# ----------------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------------

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "mathknight.db")
AVATAR_DIR = os.path.join(BASE_DIR, "static", "avatars")
DEFAULT_AVATAR = "/static/avatars/default_avatar.png"

os.makedirs(AVATAR_DIR, exist_ok=True)

SUPABASE_URL = os.environ.get("SUPABASE_URL")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY")
GSPREAD_CREDS_JSON = os.environ.get("GSPREAD_CREDS_JSON")
GSPREAD_SHEET_KEY = os.environ.get("GSPREAD_SHEET_KEY")

# Hidden admin credentials. Override via env vars in production; these
# hardcoded values match the ones requested for the Settings "hidden door".
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "#rmdixit83")
ADMIN_PIN = os.environ.get("ADMIN_PIN", "198283")

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 6 * 1024 * 1024  # 6 MB upload cap (avatar images)
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "mathknight-arena-dev-secret-change-in-prod")

# Bump this whenever templates/static assets change, so browsers never serve
# a stale cached copy of index.html / app.js / admin.html after an update.
ASSET_VERSION = "2"

# Reversible PIN encryption (admin "reveal PIN" feature). Login itself still
# verifies against the one-way PBKDF2 hash below — this Fernet key only
# exists so an authenticated admin can look up a student's PIN for support
# purposes (e.g. a child forgets it). Override PIN_ENCRYPTION_KEY in
# production; a fixed dev fallback is derived so local runs work out of the box.
def _derive_fernet_key():
    env_key = os.environ.get("PIN_ENCRYPTION_KEY")
    if env_key:
        return env_key.encode()
    seed = hashlib.sha256((app.secret_key + "::pin-encryption").encode()).digest()
    return base64.urlsafe_b64encode(seed)

FERNET = Fernet(_derive_fernet_key())


def encrypt_pin(pin: str) -> str:
    return FERNET.encrypt(pin.encode()).decode()


def decrypt_pin(token: str):
    try:
        return FERNET.decrypt(token.encode()).decode()
    except (InvalidToken, Exception):
        return None

EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")
USERNAME_REGEX = re.compile(r"^#[a-zA-Z0-9_]{2,20}$")
PHONE_REGEX = re.compile(r"^[0-9]{10}$")
PIN_REGEX = re.compile(r"^[0-9]{6}$")

VALID_CLASSES = [str(i) for i in range(1, 13)] + ["Other"]
MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

# ----------------------------------------------------------------------------
# Database (SQLite primary store)
# ----------------------------------------------------------------------------

def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exception=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            dob TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            phone TEXT NOT NULL UNIQUE,
            pin_hash TEXT NOT NULL,
            pin_salt TEXT NOT NULL,
            pin_encrypted TEXT,
            username TEXT NOT NULL UNIQUE,
            class_level TEXT NOT NULL,
            avatar_url TEXT NOT NULL DEFAULT '/static/avatars/default_avatar.png',
            total_score INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS score_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            points INTEGER NOT NULL DEFAULT 0,
            is_correct INTEGER NOT NULL DEFAULT 1,
            event_date TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_score_events_user_date
            ON score_events(user_id, event_date);
        """
    )
    # Migration guard: older databases created before pin_encrypted existed.
    existing_cols = {row[1] for row in cur.execute("PRAGMA table_info(users)").fetchall()}
    if "pin_encrypted" not in existing_cols:
        cur.execute("ALTER TABLE users ADD COLUMN pin_encrypted TEXT")
    conn.commit()
    conn.close()


# ----------------------------------------------------------------------------
# Optional backup sync helpers (Supabase + Google Sheets)
# ----------------------------------------------------------------------------

def sync_user_to_supabase(user_row):
    """Best-effort mirror of a new user into Supabase. No-op if not configured."""
    if not (SUPABASE_URL and SUPABASE_KEY):
        return
    try:
        from supabase import create_client
        client = create_client(SUPABASE_URL, SUPABASE_KEY)
        client.table("users").upsert({
            "source_id": user_row["id"],
            "full_name": user_row["full_name"],
            "email": user_row["email"],
            "phone": user_row["phone"],
            "username": user_row["username"],
            "class_level": user_row["class_level"],
            "total_score": user_row["total_score"],
            "created_at": user_row["created_at"],
        }).execute()
    except Exception as exc:  # pragma: no cover - best effort backup only
        app.logger.warning("Supabase sync skipped/failed: %s", exc)


def backup_registration_to_gsheet(user_row):
    """Best-effort append of a new registration row into Google Sheets."""
    if not (GSPREAD_CREDS_JSON and GSPREAD_SHEET_KEY):
        return
    try:
        import gspread
        gc = gspread.service_account(filename=GSPREAD_CREDS_JSON)
        sheet = gc.open_by_key(GSPREAD_SHEET_KEY).sheet1
        sheet.append_row([
            user_row["id"],
            user_row["full_name"],
            user_row["dob"],
            user_row["email"],
            user_row["phone"],
            user_row["username"],
            user_row["class_level"],
            user_row["created_at"],
        ])
    except Exception as exc:  # pragma: no cover - best effort backup only
        app.logger.warning("Google Sheets backup skipped/failed: %s", exc)


# ----------------------------------------------------------------------------
# Password / PIN hashing (PBKDF2, no external deps required)
# ----------------------------------------------------------------------------

def hash_pin(pin: str, salt: bytes = None):
    if salt is None:
        salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 200_000)
    return binascii.hexlify(digest).decode(), binascii.hexlify(salt).decode()


def verify_pin(pin: str, salt_hex: str, hash_hex: str) -> bool:
    salt = binascii.unhexlify(salt_hex)
    test_hash, _ = hash_pin(pin, salt)
    return hmac.compare_digest(test_hash, hash_hex)


# ----------------------------------------------------------------------------
# Admin auth guard
# ----------------------------------------------------------------------------

def admin_required(view_func):
    @wraps(view_func)
    def wrapped(*args, **kwargs):
        if not session.get("is_admin"):
            if request.path.startswith("/api/"):
                return jsonify({"ok": False, "error": "Admin authentication required."}), 403
            return render_template("admin_locked.html"), 403
        return view_func(*args, **kwargs)
    return wrapped


# ----------------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------------

def save_avatar(data_url: str) -> str:
    """Accepts a base64 data URL, saves it as a PNG, returns its public path."""
    try:
        header, encoded = data_url.split(",", 1)
        raw = base64.b64decode(encoded)
        filename = f"{uuid.uuid4().hex}.png"
        filepath = os.path.join(AVATAR_DIR, filename)
        with open(filepath, "wb") as f:
            f.write(raw)
        return f"/static/avatars/{filename}"
    except Exception:
        return DEFAULT_AVATAR


def user_to_dict(row):
    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "dob": row["dob"],
        "email": row["email"],
        "phone": row["phone"],
        "username": row["username"],
        "class_level": row["class_level"],
        "avatar_url": row["avatar_url"],
        "total_score": row["total_score"],
        "created_at": row["created_at"],
    }


def todays_score(db, user_id):
    today = date.today().isoformat()
    row = db.execute(
        "SELECT COALESCE(SUM(points), 0) AS s FROM score_events WHERE user_id = ? AND event_date = ?",
        (user_id, today),
    ).fetchone()
    return row["s"]


def progression_series(db, user_id, days=7):
    """Returns last N days of scores as a list of {date, points} for the chart."""
    today = date.today()
    start = today - timedelta(days=days - 1)
    rows = db.execute(
        """
        SELECT event_date, COALESCE(SUM(points), 0) AS pts
        FROM score_events
        WHERE user_id = ? AND event_date >= ?
        GROUP BY event_date
        """,
        (user_id, start.isoformat()),
    ).fetchall()
    by_date = {r["event_date"]: r["pts"] for r in rows}
    series = []
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        series.append({"date": d, "points": by_date.get(d, 0)})
    return series


def month_key(d: date):
    return f"{d.year:04d}-{d.month:02d}"


def month_bounds(months_back=7):
    """Returns a chronological list of (key, label) for the last N months, oldest first."""
    today = date.today()
    out = []
    y, m = today.year, today.month
    for i in range(months_back - 1, -1, -1):
        mm = m - i
        yy = y
        while mm <= 0:
            mm += 12
            yy -= 1
        out.append((f"{yy:04d}-{mm:02d}", f"{MONTH_LABELS[mm - 1]}"))
    return out


def monthly_series(db, user_id, months=7):
    """Correct vs wrong answer counts per month for a single user."""
    rows = db.execute(
        """
        SELECT event_date, is_correct, COUNT(*) AS c
        FROM score_events
        WHERE user_id = ?
        GROUP BY event_date, is_correct
        """,
        (user_id,),
    ).fetchall()

    bucket_correct = {}
    bucket_wrong = {}
    for r in rows:
        d = datetime.fromisoformat(r["event_date"]).date() if len(r["event_date"]) > 7 else date.fromisoformat(r["event_date"])
        key = month_key(d)
        if r["is_correct"]:
            bucket_correct[key] = bucket_correct.get(key, 0) + r["c"]
        else:
            bucket_wrong[key] = bucket_wrong.get(key, 0) + r["c"]

    labels = month_bounds(months)
    return {
        "labels": [lbl for _, lbl in labels],
        "correct": [bucket_correct.get(key, 0) for key, _ in labels],
        "wrong": [bucket_wrong.get(key, 0) for key, _ in labels],
    }


# ----------------------------------------------------------------------------
# Routes - Frontend
# ----------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html", v=ASSET_VERSION)


@app.route("/static/avatars/<path:filename>")
def avatar_file(filename):
    return send_from_directory(AVATAR_DIR, filename)


# ----------------------------------------------------------------------------
# Routes - Auth
# ----------------------------------------------------------------------------

@app.route("/api/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}

    full_name = (data.get("full_name") or "").strip()
    dob = (data.get("dob") or "").strip()
    email = (data.get("email") or "").strip().lower()
    phone = (data.get("phone") or "").strip()
    pin = (data.get("pin") or "").strip()
    username = (data.get("username") or "").strip()
    class_level = (data.get("class_level") or "").strip()
    custom_degree = (data.get("custom_degree") or "").strip()
    avatar_data_url = data.get("avatar_data_url")

    errors = {}
    if not full_name or len(full_name) < 2:
        errors["full_name"] = "Enter your full name."
    if not dob:
        errors["dob"] = "Date of birth is required."
    if not EMAIL_REGEX.match(email):
        errors["email"] = "Enter a valid email address."
    if not PHONE_REGEX.match(phone):
        errors["phone"] = "Phone must be exactly 10 digits."
    if not PIN_REGEX.match(pin):
        errors["pin"] = "PIN must be exactly 6 digits."
    if not USERNAME_REGEX.match(username):
        errors["username"] = "Username must start with # and be 3-21 characters (letters, numbers, _)."
    if class_level not in VALID_CLASSES:
        errors["class_level"] = "Select a valid class."
    if class_level == "Other" and not custom_degree:
        errors["custom_degree"] = "Enter your degree (e.g. BBA, BCA)."

    if errors:
        return jsonify({"ok": False, "errors": errors}), 400

    final_class = custom_degree if class_level == "Other" else class_level
    avatar_url = save_avatar(avatar_data_url) if avatar_data_url else DEFAULT_AVATAR
    pin_hash, pin_salt = hash_pin(pin)
    pin_encrypted = encrypt_pin(pin)
    created_at = datetime.utcnow().isoformat()

    db = get_db()
    try:
        cur = db.execute(
            """
            INSERT INTO users (full_name, dob, email, phone, pin_hash, pin_salt, pin_encrypted,
                                username, class_level, avatar_url, total_score, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (full_name, dob, email, phone, pin_hash, pin_salt, pin_encrypted, username, final_class, avatar_url, created_at),
        )
        db.commit()
    except sqlite3.IntegrityError as exc:
        msg = str(exc)
        field = "email" if "email" in msg else "phone" if "phone" in msg else "username" if "username" in msg else "field"
        return jsonify({"ok": False, "errors": {field: f"This {field} is already registered."}}), 409

    user_row = db.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()

    # Best-effort backups; never block the registration response on these.
    sync_user_to_supabase(user_row)
    backup_registration_to_gsheet(user_row)

    return jsonify({"ok": True, "user": user_to_dict(user_row)}), 201


@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    identifier = (data.get("identifier") or "").strip()
    pin = (data.get("pin") or "").strip()

    if not identifier or not PIN_REGEX.match(pin):
        return jsonify({"ok": False, "error": "Enter your username/phone and 6-digit PIN."}), 400

    db = get_db()
    if identifier.startswith("#"):
        row = db.execute("SELECT * FROM users WHERE username = ?", (identifier,)).fetchone()
    else:
        row = db.execute("SELECT * FROM users WHERE phone = ?", (identifier,)).fetchone()

    if not row or not verify_pin(pin, row["pin_salt"], row["pin_hash"]):
        return jsonify({"ok": False, "error": "Invalid credentials. Check your username/phone and PIN."}), 401

    return jsonify({"ok": True, "user": user_to_dict(row)})


# ----------------------------------------------------------------------------
# Routes - Dashboard
# ----------------------------------------------------------------------------

@app.route("/api/dashboard/<int:user_id>")
def dashboard(user_id):
    db = get_db()
    row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "User not found."}), 404

    total_competitors = db.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]

    return jsonify({
        "ok": True,
        "user": user_to_dict(row),
        "today_score": todays_score(db, user_id),
        "total_score": row["total_score"],
        "total_competitors": total_competitors,
        "progression": progression_series(db, user_id, days=7),
    })


@app.route("/api/dashboard/<int:user_id>/monthly")
def dashboard_monthly(user_id):
    db = get_db()
    row = db.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "User not found."}), 404
    return jsonify({"ok": True, "monthly": monthly_series(db, user_id, months=7)})


# ----------------------------------------------------------------------------
# Routes - Game scoring (logs every answer: correct or wrong)
# ----------------------------------------------------------------------------

@app.route("/api/score/update", methods=["POST"])
def score_update():
    data = request.get_json(silent=True) or {}
    user_id = data.get("user_id")
    points = data.get("points", 0)
    is_correct = bool(data.get("is_correct", points > 0))

    if not isinstance(user_id, int) or not isinstance(points, int) or points < 0:
        return jsonify({"ok": False, "error": "Invalid payload."}), 400

    db = get_db()
    row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "User not found."}), 404

    today = date.today().isoformat()
    now = datetime.utcnow().isoformat()
    db.execute(
        "INSERT INTO score_events (user_id, points, is_correct, event_date, created_at) VALUES (?, ?, ?, ?, ?)",
        (user_id, points, 1 if is_correct else 0, today, now),
    )
    new_total = row["total_score"] + points
    if points > 0:
        db.execute("UPDATE users SET total_score = ? WHERE id = ?", (new_total, user_id))
    db.commit()

    return jsonify({"ok": True, "total_score": new_total, "today_score": todays_score(db, user_id)})


# ----------------------------------------------------------------------------
# Routes - Leaderboard
# ----------------------------------------------------------------------------

@app.route("/api/leaderboard")
def leaderboard():
    db = get_db()
    rows = db.execute(
        "SELECT id, username, avatar_url, total_score FROM users ORDER BY total_score DESC, id ASC LIMIT 100"
    ).fetchall()
    ranked = [
        {"rank": i + 1, "id": r["id"], "username": r["username"],
         "avatar_url": r["avatar_url"], "score": r["total_score"]}
        for i, r in enumerate(rows)
    ]
    return jsonify({"ok": True, "leaderboard": ranked})


# ----------------------------------------------------------------------------
# Hidden admin authentication ("Settings hidden door")
# ----------------------------------------------------------------------------

@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    pin = (data.get("pin") or "").strip()

    valid = hmac.compare_digest(username, ADMIN_USERNAME) and hmac.compare_digest(pin, ADMIN_PIN)
    if not valid:
        return jsonify({"ok": False, "error": "Invalid admin credentials."}), 401

    session["is_admin"] = True
    return jsonify({"ok": True, "redirect": "/login-data"})


@app.route("/api/admin/logout", methods=["POST"])
def admin_logout():
    session.pop("is_admin", None)
    return jsonify({"ok": True})


# ----------------------------------------------------------------------------
# Admin dashboard + analytics API
# ----------------------------------------------------------------------------

@app.route("/login-data")
@admin_required
def login_data():
    return render_template("admin.html")


def class_bucket(class_level: str) -> str:
    try:
        n = int(class_level)
        if 1 <= n <= 5:
            return "Class 1-5"
        if 6 <= n <= 10:
            return "Class 6-10"
        if n in (11, 12):
            return "Class 11-12"
    except (TypeError, ValueError):
        pass
    return "Higher Degree"


@app.route("/api/admin/overview")
@admin_required
def admin_overview():
    db = get_db()

    total_users = db.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
    correct_total = db.execute("SELECT COUNT(*) AS c FROM score_events WHERE is_correct = 1").fetchone()["c"]
    wrong_total = db.execute("SELECT COUNT(*) AS c FROM score_events WHERE is_correct = 0").fetchone()["c"]
    attempts = correct_total + wrong_total
    accuracy_pct = round((correct_total / attempts) * 100, 1) if attempts else 0.0

    months = month_bounds(6)
    signup_rows = db.execute("SELECT created_at FROM users").fetchall()
    signup_buckets = {key: 0 for key, _ in months}
    for r in signup_rows:
        try:
            d = datetime.fromisoformat(r["created_at"]).date()
        except ValueError:
            continue
        key = month_key(d)
        if key in signup_buckets:
            signup_buckets[key] += 1

    class_rows = db.execute("SELECT class_level FROM users").fetchall()
    class_buckets = {"Class 1-5": 0, "Class 6-10": 0, "Class 11-12": 0, "Higher Degree": 0}
    for r in class_rows:
        class_buckets[class_bucket(r["class_level"])] += 1

    return jsonify({
        "ok": True,
        "total_users": total_users,
        "accuracy_pct": accuracy_pct,
        "correct_total": correct_total,
        "wrong_total": wrong_total,
        "signups": {
            "labels": [lbl for _, lbl in months],
            "values": [signup_buckets[key] for key, _ in months],
        },
        "class_distribution": {
            "labels": list(class_buckets.keys()),
            "values": list(class_buckets.values()),
        },
    })


@app.route("/api/admin/users")
@admin_required
def admin_users():
    q = (request.args.get("q") or "").strip().lower()
    db = get_db()
    rows = db.execute("SELECT * FROM users ORDER BY total_score DESC, id DESC").fetchall()

    results = []
    for r in rows:
        hay = f"{r['full_name']} {r['username']} {r['email']} {r['phone']} {r['class_level']}".lower()
        if q and q not in hay:
            continue
        results.append({
            "id": r["id"],
            "avatar_url": r["avatar_url"],
            "full_name": r["full_name"],
            "username": r["username"],
            "email": r["email"],
            "phone": r["phone"],
            "class_level": r["class_level"],
            "pin_badge": "••••••",
            "total_score": r["total_score"],
            "created_at": r["created_at"],
        })

    return jsonify({"ok": True, "users": results, "count": len(results)})


@app.route("/api/admin/reveal-pin/<int:user_id>")
@admin_required
def admin_reveal_pin(user_id):
    db = get_db()
    row = db.execute("SELECT pin_encrypted FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        return jsonify({"ok": False, "error": "User not found."}), 404
    if not row["pin_encrypted"]:
        return jsonify({"ok": False, "error": "PIN unavailable for this account (registered before this feature)."}), 404
    pin = decrypt_pin(row["pin_encrypted"])
    if pin is None:
        return jsonify({"ok": False, "error": "Could not decrypt PIN."}), 500
    return jsonify({"ok": True, "pin": pin})


# ----------------------------------------------------------------------------
# Cache control — always serve fresh HTML/JS so browsers never show a stale
# dashboard or admin panel after a deploy.
# ----------------------------------------------------------------------------

@app.after_request
def add_no_cache_headers(response):
    if response.mimetype in ("text/html", "application/javascript", "text/javascript"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


# ----------------------------------------------------------------------------
# Entrypoint
# ----------------------------------------------------------------------------

init_db()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
