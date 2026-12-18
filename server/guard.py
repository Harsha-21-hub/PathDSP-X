"""
Safety for the site (6 Dec): who may use the admin tools, how often anyone may call the API, and a few checks that stop
the common tricks (typing /admin, guessing passwords, sign-up spam, posting from another site, uploading a non-data file).

Admin (7 Dec) = a signed-in account that was created with the admin PIN, or one whose name is in the PDX_ADMINS setting
(for example  set PDX_ADMINS=harsha  before start.bat). Nobody else, not even a visitor on this computer, sees or uses
admin mode. The admin switch in the page only shows or hides things; the server checks every admin request again here.
"""
import os
import threading
import time
from collections import deque

from fastapi import Request

from . import accounts as A

_LOCAL = {"127.0.0.1", "::1", "localhost"}
_PROXY = ("x-forwarded-for", "forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip", "x-forwarded-host")
ADMINS = {n.strip().lower() for n in os.environ.get("PDX_ADMINS", "").split(",") if n.strip()}


class Denied(Exception):
    """a request the server refuses: 403 (not allowed), 413 (too big) or 429 (too many)"""
    def __init__(self, message, status=403, retry=None):
        super().__init__(message)
        self.status, self.retry = status, retry


# ------------------------------------------------------------------------------------------------ who is asking
def client_ip(request: Request):
    return (request.client.host if request.client else "") or "?"


def is_local(request: Request):
    """this computer, with no proxy or tunnel in between (a tunnel would make every visitor look local)"""
    return client_ip(request) in _LOCAL and not any(h in request.headers for h in _PROXY)


def is_admin(request: Request):
    u = A.user_of(request.cookies.get(A.COOKIE))
    return bool(u and (u.get("admin") or u["name"].lower() in ADMINS))


def need_admin(request: Request):
    """FastAPI dependency for the admin routes (Train, Live, tools, deleting runs)"""
    if not is_admin(request):
        raise Denied("Admin only. Sign in with an admin account.")


# ------------------------------------------------------------------------------------------------ rate limits
_lock = threading.Lock()
_hits = {}                                      # key -> deque of times
_fails = {}                                     # user name -> deque of failed sign-in times
_locked = {}                                    # user name -> locked until


def _sweep(now):
    if len(_hits) > 20000:                      # keep memory small: drop keys idle for an hour
        for k in [k for k, q in _hits.items() if not q or now - q[-1] > 3600]:
            _hits.pop(k, None)


def limit(key, n, window):
    """allow n calls per window seconds for this key, else 429"""
    now = time.time()
    with _lock:
        q = _hits.setdefault(key, deque())
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= n:
            wait = int(window - (now - q[0])) + 1
            raise Denied(f"Too many requests. Wait {wait} seconds and try again.", 429, wait)
        q.append(now)
        _sweep(now)


def sign_in_allowed(name):
    """5 wrong passwords for one name in 15 minutes lock that name for 15 minutes"""
    key, now = (name or "").strip().lower(), time.time()
    with _lock:
        until = _locked.get(key, 0)
        if until > now:
            raise Denied(f"Too many wrong passwords for this name. Try again in {int((until - now) / 60) + 1} minutes.", 429, int(until - now))


def sign_in_failed(name):
    key, now = (name or "").strip().lower(), time.time()
    with _lock:
        q = _fails.setdefault(key, deque())
        while q and now - q[0] > 900:
            q.popleft()
        q.append(now)
        if len(q) >= 5:
            _locked[key] = now + 900
            q.clear()


def sign_in_ok(name):
    key = (name or "").strip().lower()
    with _lock:
        _fails.pop(key, None)
        _locked.pop(key, None)


# ------------------------------------------------------------------------------------------------ uploads
MAX_UPLOAD = 2 * 1024 ** 3                       # 2 GB
_TEXT = (".txt", ".tsv", ".csv")
_ZIP_OK = _TEXT + (".md", ".json")              # a read-me or a small settings file may sit next to the tables


def check_upload(path, name):
    """the file must really be a text table, or a zip that holds only text tables (no programs, pictures or zip bombs)"""
    import zipfile
    low = name.lower()
    if low.endswith(".zip"):
        if not zipfile.is_zipfile(path):
            raise Denied("This is not a real .zip file.", 400)
        with zipfile.ZipFile(path) as zf:
            infos = [i for i in zf.infolist() if not i.is_dir()]
            if not infos:
                raise Denied("The .zip is empty.", 400)
            total = 0
            for i in infos:
                base = os.path.basename(i.filename)
                if base.startswith(".") or "__MACOSX" in i.filename:
                    continue
                if not base.lower().endswith(_ZIP_OK) or i.filename.startswith(("/", "\\")) or ".." in i.filename.replace("\\", "/").split("/"):
                    raise Denied(f"The .zip may hold only .txt, .tsv or .csv tables ({base} is not one).", 400)
                total += i.file_size
                if i.compress_size and i.file_size / i.compress_size > 200:
                    raise Denied("The .zip unpacks to far more than it holds. It was refused.", 400)
            if total > 8 * 1024 ** 3:
                raise Denied("The .zip unpacks to more than 8 GB.", 400)
            first = next((i for i in infos if os.path.basename(i.filename).lower().endswith(_TEXT)), None)
            if first is None:
                raise Denied("The .zip holds no .txt, .tsv or .csv table.", 400)
            with zf.open(first) as f:
                head = f.read(65536)
    else:
        with open(path, "rb") as f:
            head = f.read(65536)
    if b"\x00" in head:
        raise Denied("This file is not a text table.", 400)
    try:
        head.decode("utf-8")
    except UnicodeDecodeError as e:
        if e.start < len(head) - 4:                 # a cut at the very end of the sample is fine
            raise Denied("This file is not a UTF-8 text table.", 400)
