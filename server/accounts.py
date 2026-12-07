"""
Accounts and prediction history for the site.

Two places they can live (7 Dec):
  * MongoDB Atlas (online, the free M0 cluster) when MONGODB_URI is set, either as an environment variable or as a line
        MONGODB_URI=mongodb+srv://...
    in the file .env in the project folder (.env is in .gitignore, so the key never goes to GitHub). The first time
    the online database has no accounts, the accounts and history already on this computer are copied into it, once.
  * otherwise one SQLite file, data/accounts.db, on this computer (no internet, no keys).

Either way: passwords are stored only as salted PBKDF2-SHA256 hashes (200,000 rounds); sign-in gives a random session
token in an http-only cookie that lasts 30 days. An account made with the admin PIN is an admin account.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
from contextlib import contextmanager
from datetime import date, datetime, timezone

from core import config as C

DB = C.DATA / "accounts.db"
COOKIE = "pdx_session"
DAYS = 30
_lock = threading.Lock()
_NAME = re.compile(r"^[A-Za-z0-9_.\-]{3,32}$")
_FULL = re.compile(r"^[^\W\d_](?:[^\W\d_]|[ .'\-])*$")
_EMAIL = re.compile(r"^[^@\s]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$")
_WEAK = {"password", "password1", "12345678", "123456789", "1234567890", "qwerty123", "11111111", "00000000", "iloveyou", "abcd1234", "pathdsp-x", "pathdspx"}
_DOWN = "The account database is not reachable right now. Check the internet connection and try again in a minute."
_BADAUTH = "The account database refused the site's database password. The site owner needs to fix MONGODB_URI in the .env file."


def _env_file():
    """KEY=VALUE lines from .env in the project folder (blank lines and # comments skipped)"""
    out = {}
    try:
        for line in (C.ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return out


_ENV = _env_file()
MONGODB_URI = os.environ.get("MONGODB_URI") or _ENV.get("MONGODB_URI") or ""
MONGODB_DB = os.environ.get("MONGODB_DB") or _ENV.get("MONGODB_DB") or "pathdspx"
ADMIN_PIN = os.environ.get("PDX_ADMIN_PIN") or _ENV.get("PDX_ADMIN_PIN") or "7755"   # an account made with this PIN is an admin


class AccountError(Exception):
    """a problem the person can fix (shown as it is)"""


class StoreDown(AccountError):
    """the online database cannot be reached (not the person's fault: never counts as a wrong password)"""


# ------------------------------------------------------------------------------------------------ shared helpers
def _hash(pw, salt):
    return hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt, 200_000)


def clean_full_name(full):
    full = " ".join((full or "").split())
    if not full:
        return None
    if len(full) > 60 or not _FULL.match(full):
        raise AccountError("Write your full name with letters, spaces, dots, apostrophes or dashes (at most 60).")
    return full


def initials(full_name, name):
    """Sorra Sri Harsha -> SSH; with no full name, from the user name (sri.harsha -> SH)"""
    words = (full_name or "").split() or [w for w in re.split(r"[._\-]+", name or "") if w]
    return "".join(w[0] for w in words[:3]).upper() or "?"


def _public(name, full_name, avatar_at, role, email=None, dob=None):
    return {"name": name, "full_name": full_name, "initials": initials(full_name, (name or "").split("@")[0]),
            "avatar": f"/api/auth/avatar?v={int(avatar_at or 0)}" if avatar_at else None,
            "admin": role == "admin", "email": email, "has_dob": bool(dob)}


def clean_email(email):
    email = (email or "").strip().lower()
    if len(email) > 254 or not _EMAIL.match(email):
        raise AccountError("Write a valid email address, like name@example.com.")
    return email


def clean_dob(dob):
    """a date of birth as YYYY-MM-DD: a real date, not in the future, after 1900"""
    try:
        d = date.fromisoformat((dob or "").strip())
    except ValueError:
        raise AccountError("Pick your date of birth.")
    if d.year < 1900 or d > date.today():
        raise AccountError("Pick a real date of birth.")
    return d.isoformat()


def _check_password(pw, email):
    if len(pw) < 8:
        raise AccountError("Use a password of at least 8 characters.")
    if len(pw) > 128:
        raise AccountError("Use a password of at most 128 characters.")
    low = pw.lower()
    if low in _WEAK or low == email or low == email.split("@")[0]:
        raise AccountError("That password is too easy to guess. Pick another one.")


def _check_new(email, pw, full_name, dob, admin_pin):
    """everything about a new account that needs no database; returns (email, password, full name, date of birth, role)"""
    pw = pw or ""
    pin = (admin_pin or "").strip()
    role = "user"
    if pin:
        if not hmac.compare_digest(pin.encode("utf-8"), ADMIN_PIN.encode("utf-8")):
            raise AccountError("That admin PIN is wrong. Leave it empty to make a normal account.")
        role = "admin"
    full = clean_full_name(full_name)
    if not full:
        raise AccountError("Write your full name.")
    email = clean_email(email)
    dob = clean_dob(dob)
    _check_password(pw, email)
    return email, pw, full, dob, role


_IMG = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"))
AVATAR_MAX = 300 * 1024


def _image_kind(data):
    """a profile photo: PNG, JPEG or WebP only (checked by its bytes, not its name), at most 300 KB"""
    if not data or len(data) > AVATAR_MAX:
        raise AccountError("Pick a photo of at most 300 KB.")
    kind = next((t for sig, t in _IMG if data.startswith(sig)), None)
    if kind is None and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "image/webp"
    if kind is None:
        raise AccountError("Only a photo (PNG, JPEG or WebP) can be your avatar.")
    return kind


_HIST_COLS = ("at", "model", "model_label", "drug", "cell", "cell_name", "unit", "pred", "lo", "hi", "measured", "label")


def _history_row(p, model_label):
    iv = p.get("interval") or {}
    try:                                                # (7 Dec) the whole answer, so opening it later shows it as it was
        data = json.dumps(p, separators=(",", ":"), allow_nan=False)
        data = data if len(data) <= 2_000_000 else None
    except (TypeError, ValueError):
        data = None
    return {"data": data, "at": time.time(), "model": p.get("model"), "model_label": model_label, "drug": p.get("drug"), "cell": p.get("cell"),
            "cell_name": p.get("cell_name"), "unit": (p.get("unit") or {}).get("name"), "pred": p.get("pred"),
            "lo": iv.get("lo"), "hi": iv.get("hi"), "measured": p.get("measured"), "label": p.get("label")}


# ------------------------------------------------------------------------------------------------ on this computer: SQLite
class SqlStore:
    kind = "local"

    def _db(self):
        C.DATA.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(str(DB), timeout=10)
        con.row_factory = sqlite3.Row
        con.executescript("""
            CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                salt BLOB NOT NULL, hash BLOB NOT NULL, created REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, at REAL NOT NULL,
                model TEXT, model_label TEXT, drug TEXT, cell TEXT, cell_name TEXT, unit TEXT,
                pred REAL, lo REAL, hi REAL, measured REAL, label TEXT);
            CREATE INDEX IF NOT EXISTS history_user ON history (user_id, at DESC);
        """)
        have = {r[1] for r in con.execute("PRAGMA table_info(users)")}          # profile columns, added to older files
        for col, kind in (("full_name", "TEXT"), ("avatar", "BLOB"), ("avatar_type", "TEXT"), ("avatar_at", "REAL"), ("role", "TEXT"),
                          ("email", "TEXT"), ("dob", "TEXT")):
            if col not in have:
                con.execute(f"ALTER TABLE users ADD COLUMN {col} {kind}")
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email COLLATE NOCASE) WHERE email IS NOT NULL")
        if "data" not in {r[1] for r in con.execute("PRAGMA table_info(history)")}:
            con.execute("ALTER TABLE history ADD COLUMN data TEXT")
        con.commit()
        return con

    @contextmanager
    def _tx(self):
        """one locked transaction on a fresh connection, committed and closed"""
        with _lock:
            con = self._db()
            try:
                with con:
                    yield con
            finally:
                con.close()

    @staticmethod
    def _pub(r):
        return _public(r["name"], r["full_name"], r["avatar_at"], r["role"], r["email"], r["dob"])

    def register(self, email, pw, full, dob, role):
        salt = secrets.token_bytes(16)
        with self._tx() as con:
            if con.execute("SELECT 1 FROM users WHERE name = ? OR email = ? COLLATE NOCASE", (email, email)).fetchone():
                raise AccountError("An account with that email already exists. Sign in, or reset its password.")
            con.execute("INSERT INTO users (name, salt, hash, created, full_name, role, email, dob) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (email, salt, _hash(pw, salt), time.time(), full, role, email, dob))

    def reset(self, email, dob, pw):
        salt = secrets.token_bytes(16)
        with self._tx() as con:
            u = con.execute("SELECT id, dob FROM users WHERE email = ? COLLATE NOCASE", (email,)).fetchone()
            if not u or not u["dob"] or not hmac.compare_digest(u["dob"], dob):
                raise AccountError("No account has that email with that date of birth.")
            con.execute("UPDATE users SET salt = ?, hash = ? WHERE id = ?", (salt, _hash(pw, salt), u["id"]))
            con.execute("DELETE FROM sessions WHERE user_id = ?", (u["id"],))      # signed out everywhere else

    def change_password(self, user, old, new, keep_token):
        salt = secrets.token_bytes(16)
        with self._tx() as con:
            u = con.execute("SELECT salt, hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(old or "", bytes(u["salt"]))):
                raise AccountError("Your current password is wrong.")
            con.execute("UPDATE users SET salt = ?, hash = ? WHERE id = ?", (salt, _hash(new, salt), user["id"]))
            con.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?", (user["id"], keep_token or ""))   # signed out elsewhere

    def delete(self, user, pw):
        with self._tx() as con:
            u = con.execute("SELECT salt, hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(pw or "", bytes(u["salt"]))):
                raise AccountError("The password is wrong.")
            con.execute("DELETE FROM history WHERE user_id = ?", (user["id"],))
            con.execute("DELETE FROM sessions WHERE user_id = ?", (user["id"],))
            con.execute("DELETE FROM users WHERE id = ?", (user["id"],))       # the photo lives in the user row

    def set_contact(self, user, email, dob):
        with self._tx() as con:
            if email:
                if con.execute("SELECT 1 FROM users WHERE (email = ? COLLATE NOCASE OR name = ?) AND id != ?", (email, email, user["id"])).fetchone():
                    raise AccountError("Another account already uses that email.")
                con.execute("UPDATE users SET email = ? WHERE id = ?", (email, user["id"]))
            if dob:
                con.execute("UPDATE users SET dob = ? WHERE id = ?", (dob, user["id"]))

    def login(self, name, pw):
        with self._tx() as con:
            u = con.execute("SELECT * FROM users WHERE name = ? OR email = ? COLLATE NOCASE", ((name or "").strip(), (name or "").strip())).fetchone()
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(pw or "", bytes(u["salt"]))):
                raise AccountError("The user name or the password is wrong.")
            token = secrets.token_urlsafe(32)
            con.execute("DELETE FROM sessions WHERE expires < ?", (time.time(),))
            con.execute("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)", (token, u["id"], time.time() + DAYS * 86400))
            return token, self._pub(u)

    def logout(self, token):
        with self._tx() as con:
            con.execute("DELETE FROM sessions WHERE token = ?", (token,))

    def user_of(self, token):
        with self._tx() as con:
            r = con.execute("SELECT users.id, users.name, users.full_name, users.avatar_at, users.role, users.email, users.dob FROM sessions JOIN users ON users.id = sessions.user_id "
                            "WHERE sessions.token = ? AND sessions.expires > ?", (token, time.time())).fetchone()
        return {"id": r["id"], **self._pub(r)} if r else None

    def set_full_name(self, user, full):
        with self._tx() as con:
            con.execute("UPDATE users SET full_name = ? WHERE id = ?", (full, user["id"]))

    def set_avatar(self, user, data, kind):
        with self._tx() as con:
            con.execute("UPDATE users SET avatar = ?, avatar_type = ?, avatar_at = ? WHERE id = ?", (sqlite3.Binary(data), kind, time.time(), user["id"]))

    def clear_avatar(self, user):
        with self._tx() as con:
            con.execute("UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_at = NULL WHERE id = ?", (user["id"],))

    def avatar_of(self, user):
        with self._tx() as con:
            r = con.execute("SELECT avatar, avatar_type FROM users WHERE id = ?", (user["id"],)).fetchone()
        return (bytes(r["avatar"]), r["avatar_type"]) if r and r["avatar"] else (None, None)

    def add_history(self, user, row):
        cols = (*_HIST_COLS, "data")
        with self._tx() as con:
            con.execute(f"INSERT INTO history (user_id, {', '.join(cols)}) VALUES (?{', ?' * len(cols)})",
                        (user["id"], *[row.get(k) for k in cols]))

    def history(self, user, limit):
        with self._tx() as con:
            rows = con.execute(f"SELECT id, {', '.join(_HIST_COLS)}, data IS NOT NULL AS saved FROM history WHERE user_id = ? ORDER BY at DESC LIMIT ?",
                               (user["id"], int(limit))).fetchall()
        return [{**{k: r[k] for k in r.keys() if k != "saved"}, "saved": bool(r["saved"])} for r in rows]

    def history_item(self, user, hid):
        try:
            hid = int(hid)
        except (TypeError, ValueError):
            return None
        with self._tx() as con:
            r = con.execute("SELECT data FROM history WHERE user_id = ? AND id = ?", (user["id"], hid)).fetchone()
        return r["data"] if r else None

    def forget(self, user, hid):
        with self._tx() as con:
            if hid is None:
                con.execute("DELETE FROM history WHERE user_id = ?", (user["id"],))
                return
            try:
                hid = int(hid)
            except (TypeError, ValueError):
                return
            con.execute("DELETE FROM history WHERE user_id = ? AND id = ?", (user["id"], hid))

    def dump(self):
        """every account and its history, for the one-time copy into the online database"""
        if not DB.exists():
            return [], []
        with self._tx() as con:
            users = [dict(r) for r in con.execute("SELECT * FROM users")]
            hist = [dict(r) for r in con.execute("SELECT * FROM history")]
        return users, hist


# ------------------------------------------------------------------------------------------------ online: MongoDB Atlas
class MongoStore:
    kind = "online"
    RETRY = 30                          # after a failed connection, wait this many seconds before trying again

    def __init__(self, uri, dbname):
        self.uri, self.dbname = uri, dbname
        self._db = None
        self._down_until = 0.0
        self._init_lock = threading.Lock()

    def db(self):
        """the database, connected on first use; raises StoreDown (at once) while the connection is failing"""
        if self._db is not None:
            return self._db
        if time.time() < self._down_until:
            raise StoreDown(_DOWN)
        with self._init_lock:
            if self._db is not None:
                return self._db
            try:
                from pymongo import ASCENDING, DESCENDING, MongoClient
            except ImportError:
                self._down_until = time.time() + self.RETRY
                raise StoreDown("The MongoDB package is missing. Close the PathDSP-X window and run start.bat again (it installs it).")
            try:
                client = MongoClient(self.uri, serverSelectionTimeoutMS=5000, connectTimeoutMS=5000, appname="PathDSP-X")
                client.admin.command("ping")
                db = client[self.dbname]
                db.users.create_index([("name_lc", ASCENDING)], unique=True)
                db.users.create_index([("email", ASCENDING)], unique=True, partialFilterExpression={"email": {"$type": "string"}})
                db.sessions.create_index([("exp_at", ASCENDING)], expireAfterSeconds=0)     # Atlas deletes old sessions itself
                db.history.create_index([("user_id", ASCENDING), ("at", DESCENDING)])
            except Exception as e:
                self._down_until = time.time() + self.RETRY
                if "auth" in str(e).lower() and getattr(e, "code", None) in (8000, 18):
                    print("[accounts] MongoDB Atlas refused the user name or the password in MONGODB_URI (.env). "
                          "Set a new password for that user in Atlas -> Database Access and put it in .env.", file=sys.stderr, flush=True)
                    raise StoreDown(_BADAUTH) from None
                print(f"[accounts] MongoDB Atlas is not reachable: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr, flush=True)
                raise StoreDown(_DOWN) from None
            self._db = db
            try:
                self._copy_local_once()
            except Exception as e:                          # the copy is a convenience: it never stops sign-in
                print(f"[accounts] copying the local accounts into MongoDB failed: {e}", file=sys.stderr, flush=True)
            print("[accounts] connected to MongoDB Atlas", flush=True)
        return self._db

    def _call(self, fn):
        """run one database step; a lost connection becomes StoreDown, not a crash"""
        db = self.db()
        from pymongo.errors import ConnectionFailure, PyMongoError
        try:
            return fn(db)
        except AccountError:
            raise
        except PyMongoError as e:
            print(f"[accounts] MongoDB error: {type(e).__name__}: {str(e)[:300]}", file=sys.stderr, flush=True)
            if isinstance(e, ConnectionFailure):
                self._db, self._down_until = None, time.time() + self.RETRY
            raise StoreDown(_DOWN)

    @staticmethod
    def _oid(v):
        from bson import ObjectId
        try:
            return ObjectId(str(v))
        except Exception:
            return None

    @staticmethod
    def _pub(u):
        return _public(u["name"], u.get("full_name"), u.get("avatar_at"), u.get("role"), u.get("email"), u.get("dob"))

    def _copy_local_once(self):
        """the first time the online database has no accounts, bring over the ones on this computer (with their history)"""
        db = self._db
        if db.meta.find_one({"_id": "copied_local"}) or db.users.count_documents({}, limit=1):
            return
        users, hist = SqlStore().dump()
        ids = {}
        for u in users:
            doc = {"name": u["name"], "name_lc": u["name"].lower(), "salt": bytes(u["salt"]), "hash": bytes(u["hash"]),
                   "created": u["created"], "full_name": u.get("full_name"), "role": u.get("role") or "user",
                   "avatar": bytes(u["avatar"]) if u.get("avatar") else None, "avatar_type": u.get("avatar_type"), "avatar_at": u.get("avatar_at")}
            if u.get("email"):
                doc["email"] = u["email"].lower()
            if u.get("dob"):
                doc["dob"] = u["dob"]
            try:
                ids[u["id"]] = db.users.insert_one(doc).inserted_id
            except Exception:
                pass                                        # a name that is already there online stays as it is
        rows = [{"user_id": ids[h["user_id"]], **{k: h.get(k) for k in _HIST_COLS}} for h in hist if h["user_id"] in ids]
        if rows:
            db.history.insert_many(rows, ordered=False)
        db.meta.update_one({"_id": "copied_local"}, {"$set": {"at": time.time(), "users": len(ids), "history": len(rows)}}, upsert=True)
        print(f"[accounts] copied {len(ids)} account(s) and {len(rows)} history row(s) from this computer into MongoDB Atlas", flush=True)

    def register(self, email, pw, full, dob, role):
        salt = secrets.token_bytes(16)
        doc = {"name": email, "name_lc": email, "email": email, "dob": dob, "salt": salt, "hash": _hash(pw, salt), "created": time.time(),
               "full_name": full, "role": role, "avatar": None, "avatar_type": None, "avatar_at": None}

        def go(db):
            from pymongo.errors import DuplicateKeyError
            if db.users.find_one({"$or": [{"name_lc": email}, {"email": email}]}, {"_id": 1}):
                raise AccountError("An account with that email already exists. Sign in, or reset its password.")
            try:
                db.users.insert_one(doc)
            except DuplicateKeyError:
                raise AccountError("An account with that email already exists. Sign in, or reset its password.")
        self._call(go)

    def reset(self, email, dob, pw):
        salt = secrets.token_bytes(16)

        def go(db):
            u = db.users.find_one({"email": email}, {"_id": 1, "dob": 1})
            if not u or not u.get("dob") or not hmac.compare_digest(u["dob"], dob):
                raise AccountError("No account has that email with that date of birth.")
            db.users.update_one({"_id": u["_id"]}, {"$set": {"salt": salt, "hash": _hash(pw, salt)}})
            db.sessions.delete_many({"user_id": u["_id"]})                    # signed out everywhere else
        self._call(go)

    def change_password(self, user, old, new, keep_token):
        salt = secrets.token_bytes(16)

        def go(db):
            oid = self._oid(user["id"])
            u = db.users.find_one({"_id": oid}, {"salt": 1, "hash": 1})
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(old or "", bytes(u["salt"]))):
                raise AccountError("Your current password is wrong.")
            db.users.update_one({"_id": oid}, {"$set": {"salt": salt, "hash": _hash(new, salt)}})
            db.sessions.delete_many({"user_id": oid, "_id": {"$ne": keep_token or ""}})              # signed out elsewhere
        self._call(go)

    def delete(self, user, pw):
        def go(db):
            oid = self._oid(user["id"])
            u = db.users.find_one({"_id": oid}, {"salt": 1, "hash": 1})
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(pw or "", bytes(u["salt"]))):
                raise AccountError("The password is wrong.")
            db.history.delete_many({"user_id": oid})
            db.sessions.delete_many({"user_id": oid})
            db.users.delete_one({"_id": oid})                                     # the photo lives in the user document
        self._call(go)

    def set_contact(self, user, email, dob):
        def go(db):
            from pymongo.errors import DuplicateKeyError
            oid = self._oid(user["id"])
            if email and db.users.find_one({"$or": [{"name_lc": email}, {"email": email}], "_id": {"$ne": oid}}, {"_id": 1}):
                raise AccountError("Another account already uses that email.")
            sets = {k: v for k, v in (("email", email), ("dob", dob)) if v}
            if sets:
                try:
                    db.users.update_one({"_id": oid}, {"$set": sets})
                except DuplicateKeyError:
                    raise AccountError("Another account already uses that email.")
        self._call(go)

    def login(self, name, pw):
        def go(db):
            ident = (name or "").strip().lower()
            u = db.users.find_one({"$or": [{"name_lc": ident}, {"email": ident}]})
            if not u or not hmac.compare_digest(bytes(u["hash"]), _hash(pw or "", bytes(u["salt"]))):
                raise AccountError("The user name or the password is wrong.")
            token = secrets.token_urlsafe(32)
            exp = time.time() + DAYS * 86400
            db.sessions.insert_one({"_id": token, "user_id": u["_id"], "expires": exp, "exp_at": datetime.fromtimestamp(exp, timezone.utc)})
            return token, self._pub(u)
        return self._call(go)

    def logout(self, token):
        self._call(lambda db: db.sessions.delete_one({"_id": token}))

    def user_of(self, token):
        def go(db):
            s = db.sessions.find_one({"_id": token, "expires": {"$gt": time.time()}})
            if not s:
                return None
            u = db.users.find_one({"_id": s["user_id"]}, {"name": 1, "full_name": 1, "avatar_at": 1, "role": 1, "email": 1, "dob": 1})
            return {"id": str(u["_id"]), **self._pub(u)} if u else None
        return self._call(go)

    def set_full_name(self, user, full):
        self._call(lambda db: db.users.update_one({"_id": self._oid(user["id"])}, {"$set": {"full_name": full}}))

    def set_avatar(self, user, data, kind):
        self._call(lambda db: db.users.update_one({"_id": self._oid(user["id"])}, {"$set": {"avatar": data, "avatar_type": kind, "avatar_at": time.time()}}))

    def clear_avatar(self, user):
        self._call(lambda db: db.users.update_one({"_id": self._oid(user["id"])}, {"$set": {"avatar": None, "avatar_type": None, "avatar_at": None}}))

    def avatar_of(self, user):
        u = self._call(lambda db: db.users.find_one({"_id": self._oid(user["id"])}, {"avatar": 1, "avatar_type": 1}))
        return (bytes(u["avatar"]), u["avatar_type"]) if u and u.get("avatar") else (None, None)

    def add_history(self, user, row):
        self._call(lambda db: db.history.insert_one({"user_id": self._oid(user["id"]), **row}))

    def history(self, user, limit):
        def go(db):
            cur = db.history.find({"user_id": self._oid(user["id"])}, {"data": 0}).sort("at", -1).limit(int(limit))
            saved = {h["_id"] for h in db.history.find({"user_id": self._oid(user["id"]), "data": {"$type": "string"}}, {"_id": 1})}
            return [{"id": str(h["_id"]), **{k: h.get(k) for k in _HIST_COLS}, "saved": h["_id"] in saved} for h in cur]
        return self._call(go)

    def history_item(self, user, hid):
        oid = self._oid(hid)
        if oid is None:
            return None
        h = self._call(lambda db: db.history.find_one({"_id": oid, "user_id": self._oid(user["id"])}, {"data": 1}))
        return h.get("data") if h else None

    def forget(self, user, hid):
        q = {"user_id": self._oid(user["id"])}
        if hid is not None:
            oid = self._oid(hid)
            if oid is None:
                return
            q["_id"] = oid
        self._call(lambda db: db.history.delete_many(q))


_store = MongoStore(MONGODB_URI, MONGODB_DB) if MONGODB_URI else SqlStore()
STORE = _store.kind                         # "online" (MongoDB Atlas) or "local" (SQLite on this computer)
print(f"[accounts] accounts are kept {'online in MongoDB Atlas' if STORE == 'online' else 'on this computer (data/accounts.db)'}", flush=True)


# ------------------------------------------------------------------------------------------------ what the site calls
def register(email, pw, full_name=None, dob=None, admin_pin=None):
    """a new account (signed in with its email); with the right admin PIN an admin account, with no PIN a normal one,
    with a wrong PIN none"""
    email, pw, full, dob, role = _check_new(email, pw, full_name, dob, admin_pin)
    _store.register(email, pw, full, dob, role)
    return login(email, pw)


def reset_password(email, dob, pw):
    """forgot password: the account's email and date of birth set a new password at once (and sign in with it)"""
    email, dob, pw = clean_email(email), clean_dob(dob), pw or ""
    _check_password(pw, email)
    _store.reset(email, dob, pw)
    return login(email, pw)


def change_password(user, old, new, keep_token=None):
    """a new password, given the current one; every other signed-in browser of this account is signed out"""
    new = new or ""
    if not old:
        raise AccountError("Write your current password.")
    if old == new:
        raise AccountError("Pick a new password that is different from the current one.")
    _check_password(new, (user.get("email") or user.get("name") or "").lower())
    _store.change_password(user, old, new, keep_token)


def delete_account(user, pw):
    """(7 Dec) delete the account for good, with its history and photo, after checking its password"""
    if not pw:
        raise AccountError("Write your password to delete the account.")
    _store.delete(user, pw)


def set_contact(user, email=None, dob=None):
    """add or change the email and the date of birth (accounts made before 7 Dec have neither)"""
    _store.set_contact(user, clean_email(email) if (email or "").strip() else None, clean_dob(dob) if (dob or "").strip() else None)


def login(name, pw):
    if not name or not pw or len(pw) > 256 or len(name) > 254:
        raise AccountError("The user name or the password is wrong.")
    return _store.login(name, pw)


def logout(token):
    if token:
        try:
            _store.logout(token)
        except StoreDown:
            pass                                            # the cookie is removed anyway


def user_of(token):
    """the signed-in user for a session cookie, or None (also None while the online database is unreachable)"""
    if not token or len(token) > 128:
        return None
    try:
        return _store.user_of(token)
    except StoreDown:
        return None


def set_full_name(user, full_name):
    full = clean_full_name(full_name)
    if not full:
        raise AccountError("Write your full name.")
    _store.set_full_name(user, full)
    return full


def set_avatar(user, data):
    _store.set_avatar(user, data, _image_kind(data))


def clear_avatar(user):
    _store.clear_avatar(user)


def avatar_of(user):
    return _store.avatar_of(user)


def add_history(user, p, model_label=None):
    """keep one prediction in the user's history (called after a successful prediction)"""
    _store.add_history(user, _history_row(p, model_label))


def history(user, limit=300):
    return _store.history(user, limit)


def history_item(user, hid):
    """the whole stored answer of one prediction in the user's history (None when it was saved before 7 Dec)"""
    data = _store.history_item(user, hid)
    try:
        return json.loads(data) if data else None
    except ValueError:
        return None


def forget(user, hid=None):
    _store.forget(user, hid)
