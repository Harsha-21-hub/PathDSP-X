"""
PathDSP-X: explainable drug sensitivity prediction through cancer pathway enrichment.

The site (web/) and its API (server/) in one process.   Start with:   python app.py      (start.bat does this)
Options:  --port 8765   --no-browser   --host 127.0.0.1
"""
import argparse
import os
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

from fastapi import FastAPI  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from server import api  # noqa: E402
from server import guard as G  # noqa: E402

WEB = os.path.join(ROOT, "web")
app = FastAPI(title="PathDSP-X", docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(api.router)


@app.exception_handler(Exception)
async def on_error(request, exc):
    return api.problem_response(exc, request)


@app.exception_handler(G.Denied)
async def on_denied(request, exc):
    return api.problem_response(exc, request)


@app.exception_handler(api.A.AccountError)            # (7 Dec) an account message (wrong password, database offline ...):
async def on_account(request, exc):                    # answered plainly, never logged as a server crash
    return api.problem_response(exc, request)


@app.exception_handler(api.V.Problem)                  # (7 Dec) a page asked for something a run does not have (no folds for
async def on_problem(request, exc):                    # that test yet ...): a plain 400 answer, never a server-crash traceback
    return api.problem_response(exc, request)


# the inline start-up script in index.html, allowed by its hash; nothing else inline may run
_CSP = ("default-src 'self'; script-src 'self' 'sha256-{h}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        "font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; "
        "form-action 'self'; frame-ancestors 'none'")


def _csp():
    import base64
    import hashlib
    import re
    try:
        html = open(os.path.join(ROOT, "web", "index.html"), encoding="utf-8").read()
        hs = [base64.b64encode(hashlib.sha256(m.encode("utf-8")).digest()).decode() for m in re.findall(r"<script>(.*?)</script>", html, re.S)]
    except OSError:
        hs = []
    return _CSP.replace("'sha256-{h}'", " ".join(f"'sha256-{h}'" for h in hs) or "")


_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def guard(request, call_next):
    """safety on every request: no posting from other sites, small bodies, a fair request rate, safe headers"""
    path = request.url.path
    try:
        if path.startswith("/api/"):
            if request.method in _UNSAFE:
                origin = request.headers.get("origin")
                if origin and origin.split("://", 1)[-1] != request.headers.get("host", ""):
                    raise G.Denied("Requests from other sites are not accepted.")
                size = request.headers.get("content-length")
                if path != "/api/train/data" and size and size.isdigit() and int(size) > 512 * 1024:
                    raise G.Denied("The request is too large.", 413)
            if not G.is_local(request):
                G.limit("api:" + G.client_ip(request), 300, 60)
        resp = await call_next(request)
    except G.Denied as e:
        resp = api.problem_response(e, request)
    h = resp.headers
    h["X-Content-Type-Options"] = "nosniff"
    h["X-Frame-Options"] = "DENY"
    h["Referrer-Policy"] = "same-origin"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
    h["Cross-Origin-Opener-Policy"] = "same-origin"
    if path == "/" or path.endswith(".html"):
        h["Content-Security-Policy"] = _csp()
    return resp


@app.middleware("http")
async def no_stale_pages(request, call_next):
    """the page shell and its scripts are always fetched fresh, so an update of the files shows on reload"""
    resp = await call_next(request)
    path = request.url.path
    if path == "/" or path.endswith((".html", ".js", ".css", ".json")):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/api/{rest:path}")
def unknown_api(rest: str):
    return JSONResponse({"error": "Unknown API address."}, status_code=404)


@app.get("/")
def index():
    return FileResponse(os.path.join(WEB, "index.html"))


app.mount("/", StaticFiles(directory=WEB), name="web")


def _busy(host, port):
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sk:
        sk.settimeout(0.5)
        return sk.connect_ex((host, port)) == 0


def _ours(host, port):
    import json
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://{host}:{port}/api/shell", timeout=3) as r:
            return "gpu_state" in json.loads(r.read().decode("utf-8"))
    except Exception:
        return False


def main():
    import uvicorn
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    port = a.port
    while _busy(a.host, port):                              # start.bat run twice, or another program on the port
        if _ours(a.host, port):
            url = f"http://{a.host}:{port}/"
            print(f"  PathDSP-X is already running at {url}   (opening it)", flush=True)
            if not a.no_browser:
                webbrowser.open(url)
            return
        port += 1
        if port > a.port + 20:
            raise SystemExit(f"  No free port between {a.port} and {a.port + 20}. Close the program using them.")
    a.port = port
    url = f"http://{a.host}:{a.port}/"
    if not a.no_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    print(f"  PathDSP-X is running at {url}   (close this window to stop)", flush=True)
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
