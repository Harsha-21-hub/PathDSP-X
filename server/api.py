"""The web API: one thin route per thing a page needs. All work is done in server/views.py and the core modules."""
import io
import traceback

from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import JSONResponse, Response

from core import config as C
from core import store as S

from . import accounts as A
from . import guard as G
from . import services as U
from . import views as V

router = APIRouter(prefix="/api")
ADMIN = [Depends(G.need_admin)]                          # Train, Live, tools and deleting runs: checked here, not only in the page
_BENCH = {}                                              # benchmark results by configuration key


def ok(data):
    return JSONResponse(V.clean(data), headers={"Cache-Control": "no-store"})


def csv(df, name):
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    return Response(buf.getvalue().encode("utf-8"), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


def problem_response(e, request=None):
    if isinstance(e, G.Denied):
        h = {"Retry-After": str(e.retry)} if e.retry else None
        return JSONResponse({"error": str(e)}, status_code=e.status, headers=h)
    if isinstance(e, (V.Problem, A.AccountError)):
        return JSONResponse({"error": V.clean(str(e))}, status_code=400)
    if isinstance(e, MemoryError):                       # Windows ran out of memory: say so plainly, the server keeps running
        return JSONResponse({"error": "This computer is out of memory right now. Close other programs or browser tabs "
                                      "(or wait for a training run to finish) and try again."}, status_code=503)
    if request is not None and G.is_admin(request):      # the technical details only for the admin, never for visitors
        return JSONResponse({"error": V.clean(f"{type(e).__name__}: {e}"), "detail": traceback.format_exc()[-3000:]},
                            status_code=500)
    return JSONResponse({"error": "Something went wrong on the server. Try again."}, status_code=500)


def _picks(request, studies=("CCLE", "CTRPv2", "gCSI", "GDSCv1", "GDSCv2")):
    q = request.query_params
    return {s: (None if q.get("from_" + s) == "none" else q.get("from_" + s)) for s in studies if ("from_" + s) in q}


# ---------------------------------------------------------------------------------------------------------- shell
@router.get("/shell")
def shell():
    return ok(V.shell())


@router.get("/runs")
def runs():
    return ok(V.runs())


# ---------------------------------------------------------------------------------------------------------- predict
@router.get("/models")
def models():
    return ok(V.models())


@router.get("/predict/options")
def predict_options(model: str):
    return ok(V.predict_options(model))


@router.post("/predict")
def predict(request: Request, body: dict = Body(...)):
    if not G.is_local(request):
        G.limit("predict:" + G.client_ip(request), 60, 60)
    out = V.predict(body.get("model"), body.get("drug"), body.get("cell"))
    user = A.user_of(request.cookies.get(A.COOKIE))
    if user and body.get("keep", True) is not False:          # signed in: keep it in the history (never blocks the answer)
        try:
            A.add_history(user, V.clean(out), body.get("label"))
        except Exception:
            pass
    return ok(out)


# ---------------------------------------------------------------------------------------------------------- accounts (5 Dec)
def _signed(request, token, user):
    resp = ok({**user, "admin": bool(user.get("admin")) or user["name"].lower() in G.ADMINS})   # from the account itself: the new cookie is not on this request yet
    resp.set_cookie(A.COOKIE, token, max_age=A.DAYS * 86400, httponly=True, samesite="strict", path="/",
                    secure=request.url.scheme == "https")
    return resp


def _text(v):
    return v if isinstance(v, str) else ""


@router.post("/auth/register")
def auth_register(request: Request, body: dict = Body(...)):
    ip = G.client_ip(request)
    G.limit("reg-min:" + ip, 3, 60)                      # sign-up spam: 3 a minute and 10 a day from one address
    G.limit("reg-day:" + ip, 10, 86400)
    if _text(body.get("website")).strip():               # the hidden field only a bot fills in
        raise A.AccountError("The account could not be created.")
    pin = _text(body.get("admin_pin")).strip()
    if pin:
        G.limit("pin-day:" + ip, 5, 86400)               # guessing the admin PIN: 5 tries a day from one address
    token, user = A.register(_text(body.get("email"))[:254], _text(body.get("password")), _text(body.get("full_name")),
                             _text(body.get("dob"))[:10], pin[:32])
    return _signed(request, token, user)


@router.post("/auth/login")
def auth_login(request: Request, body: dict = Body(...)):
    name, pw = _text(body.get("name")), _text(body.get("password"))
    G.limit("login:" + G.client_ip(request), 10, 60)    # password guessing: 10 tries a minute from one address
    G.sign_in_allowed(name)                              # and 5 wrong passwords lock that name for 15 minutes
    try:
        token, user = A.login(name, pw)
    except A.StoreDown:
        raise                                            # the database is unreachable: not a wrong password
    except A.AccountError:
        G.sign_in_failed(name)
        raise
    G.sign_in_ok(name)
    return _signed(request, token, user)


@router.post("/auth/reset")
def auth_reset(request: Request, body: dict = Body(...)):
    """forgot password: the email and the date of birth of the account set a new password at once"""
    ip = G.client_ip(request)
    G.limit("reset-hour:" + ip, 5, 3600)                 # guessing a date of birth: 5 tries an hour and 15 a day from one address
    G.limit("reset-day:" + ip, 15, 86400)
    email = _text(body.get("email")).strip().lower()[:254]
    G.limit("reset-mail:" + email, 10, 86400)            # and 10 tries a day for one email, from anywhere
    G.sign_in_allowed("reset:" + email)                  # and 5 wrong dates for one email lock it for 15 minutes
    try:
        token, user = A.reset_password(email, _text(body.get("dob"))[:10], _text(body.get("password")))
    except A.StoreDown:
        raise
    except A.AccountError as e:
        if "date of birth" in str(e) and "No account" in str(e):
            G.sign_in_failed("reset:" + email)
        raise
    G.sign_in_ok("reset:" + email)
    return _signed(request, token, user)


@router.post("/auth/logout")
def auth_logout(request: Request):
    A.logout(request.cookies.get(A.COOKIE))
    resp = ok({"name": None})
    resp.delete_cookie(A.COOKIE, path="/")
    return resp


@router.post("/auth/delete")
def auth_delete(request: Request, body: dict = Body(...)):
    """(7 Dec) delete the signed-in account, its history and photo, after checking its password
    (wrong passwords count towards the same 15-minute lock as changing the password)"""
    u = _need_user(request)
    key = "pw-change:" + str(u["id"])
    G.limit("acct-del:" + str(u["id"]), 10, 3600)
    G.sign_in_allowed(key)
    try:
        A.delete_account(u, _text(body.get("password"))[:256])
    except A.StoreDown:
        raise
    except A.AccountError as e:
        if "password is wrong" in str(e):
            G.sign_in_failed(key)
        raise
    G.sign_in_ok(key)
    resp = ok({"name": None, "deleted": True})
    resp.delete_cookie(A.COOKIE, path="/")
    return resp


@router.get("/auth/me")
def auth_me(request: Request):
    u = A.user_of(request.cookies.get(A.COOKIE))
    me = {k: v for k, v in u.items() if k != "id"} if u else {"name": None}
    return ok({**me, "admin": G.is_admin(request), "store": A.STORE})


@router.post("/auth/profile")
def auth_profile(request: Request, body: dict = Body(...)):
    u = _need_user(request)
    A.set_full_name(u, _text(body.get("full_name")))
    if "email" in body or "dob" in body:
        A.set_contact(u, _text(body.get("email"))[:254], _text(body.get("dob"))[:10])
    return auth_me(request)


@router.post("/auth/password")
def auth_password(request: Request, body: dict = Body(...)):
    """change the password with the current one (5 wrong current passwords lock it for 15 minutes)"""
    u = _need_user(request)
    key = "pw-change:" + str(u["id"])
    G.limit(key + ":hour", 10, 3600)
    G.sign_in_allowed(key)
    try:
        A.change_password(u, _text(body.get("old"))[:256], _text(body.get("password"))[:256], request.cookies.get(A.COOKIE))
    except A.StoreDown:
        raise
    except A.AccountError as e:
        if "current password is wrong" in str(e):
            G.sign_in_failed(key)
        raise
    G.sign_in_ok(key)
    return auth_me(request)


@router.put("/auth/avatar")
async def auth_avatar_set(request: Request):
    u = _need_user(request)
    G.limit("avatar:" + str(u["id"]), 10, 600)
    data = b""
    async for chunk in request.stream():
        data += chunk
        if len(data) > A.AVATAR_MAX:
            raise A.AccountError("Pick a photo of at most 300 KB.")
    A.set_avatar(u, data)
    return auth_me(request)


@router.delete("/auth/avatar")
def auth_avatar_clear(request: Request):
    A.clear_avatar(_need_user(request))
    return auth_me(request)


@router.get("/auth/avatar")
def auth_avatar(request: Request):
    data, kind = A.avatar_of(_need_user(request))
    if not data:
        return JSONResponse({"error": "No photo."}, status_code=404)
    return Response(data, media_type=kind, headers={"Cache-Control": "private, max-age=86400", "Content-Disposition": "inline"})


def _need_user(request):
    u = A.user_of(request.cookies.get(A.COOKIE))
    if not u:
        raise A.AccountError("Sign in first.")
    return u


@router.get("/history")
def history(request: Request):
    rows = A.history(_need_user(request))
    try:                                                     # (7 Dec) show today's model names on older entries
        names = V.pick_labels()
        for r in rows:
            r["model_label"] = V.history_label(r.get("model_label"), r.get("model"), names)
    except Exception:                                        # a naming problem must never hide the history
        pass
    return ok(rows)


@router.get("/history/{hid}")
def history_item(hid: str, request: Request):
    """one stored prediction, exactly as it was answered (not predicted again)"""
    data = A.history_item(_need_user(request), hid[:64])
    return ok({"saved": data is not None, "data": data})


@router.delete("/history/{hid}")
def history_forget(hid: str, request: Request):
    A.forget(_need_user(request), hid)
    return ok({"ok": True})


@router.delete("/history")
def history_clear(request: Request):
    A.forget(_need_user(request))
    return ok({"ok": True})


@router.get("/predict/map")
def predict_map(request: Request, model: str, drug: str):
    if not G.is_local(request):
        G.limit("map:" + G.client_ip(request), 20, 60)
    return ok(V.sensitivity_map(model, drug))


# ---------------------------------------------------------------------------------------------------------- results
@router.get("/runs/{rid}")
def run_overview(rid: str):
    return ok(V.run_overview(rid))


@router.delete("/runs/{rid}", dependencies=ADMIN)
def run_delete(rid: str):
    V._run(rid)
    if S.live_state(S.status(rid)) in V.LIVE:
        raise V.Problem("This run is training. Stop it on Live before deleting it.")
    S.delete_run(rid)
    return ok({"deleted": rid})


@router.get("/runs/{rid}/scheme/{sch}")
def run_scheme(rid: str, sch: str):
    return ok(V.scheme(rid, sch))


@router.get("/runs/{rid}/per-drug/{sch}")
def run_per_drug(rid: str, sch: str):
    return ok(V.per_drug(rid, sch))


@router.get("/runs/{rid}/uncertainty/{sch}")
def run_uncertainty(rid: str, sch: str, level: float = 0.90, mode: str = "drug"):
    return ok(V.uncertainty(rid, sch, level, mode))


@router.get("/runs/{rid}/loso")
def run_loso(rid: str, request: Request, metric: str = "PCC"):
    return ok(V.loso(rid, metric, _picks(request)))


@router.get("/runs/{rid}/shap")
def run_shap(rid: str):
    return ok(V.shap(rid))


@router.get("/runs/{rid}/external")
def run_external(rid: str):
    return ok(V.external(rid))


@router.post("/runs/{rid}/external", dependencies=ADMIN)
def run_external_now(rid: str):
    return ok(V.external(rid, run_now=True))


@router.get("/runs/{rid}/cross")
def run_cross(rid: str, request: Request, metric: str = "R2"):
    return ok(V.cross(rid, metric, _picks(request)))


@router.get("/runs/{rid}/download/{kind}/{sch}")
def run_download(rid: str, kind: str, sch: str):
    return csv(*V.download(rid, kind, sch))


@router.get("/compare")
def compare():
    return ok({"table": V.compare_table()})


@router.get("/paired")
def paired(a: str = "", b: str = "", scheme: str = ""):
    return ok(V.paired(a, b, scheme))


@router.get("/blend")
def blend(a: str = "", b: str = "", scheme: str = ""):
    return ok(V.blend(a, b, scheme))


@router.get("/blend/download")
def blend_download(a: str, b: str, scheme: str):
    res = V.blend(a, b, scheme, download=True)
    if isinstance(res, dict):
        raise V.Problem(res.get("message") or "These two runs cannot be blended.")
    return csv(res, f"blend_{a[:15]}_{b[:15]}_{scheme}.csv")


# ---------------------------------------------------------------------------------------------------------- live
@router.get("/live/{rid}", dependencies=ADMIN)
def live(rid: str):
    return ok(V.live(rid))


@router.post("/runs/{rid}/stop", dependencies=ADMIN)
def run_stop(rid: str):
    V._run(rid)
    U.stop_run(rid)
    return ok({"stopping": rid})


@router.post("/runs/{rid}/resume", dependencies=ADMIN)
def run_resume(rid: str):
    V._run(rid)
    if S.active_run() is not None:
        raise V.Problem("Another run is training. One run at a time uses the GPU.")
    U.resume_run(rid)
    return ok({"resumed": rid})


# ---------------------------------------------------------------------------------------------------------- train
@router.get("/train/schema", dependencies=ADMIN)
def train_schema():
    return ok(V.train_schema())


@router.get("/train/data", dependencies=ADMIN)
def train_data(key: str):
    return ok(V.train_data(key))


@router.put("/train/data", dependencies=ADMIN)
async def train_upload(request: Request, name: str):
    name = V.upload_name(name)
    C.DATA.mkdir(parents=True, exist_ok=True)
    tmp = C.DATA / (name + ".part")
    try:
        size = 0
        with open(tmp, "wb") as out:                         # written as it arrives; the file is never held in memory
            async for chunk in request.stream():
                size += len(chunk)
                if size > G.MAX_UPLOAD:
                    raise G.Denied("The file is larger than 2 GB.", 413)
                out.write(chunk)
        G.check_upload(tmp, name)                            # a real text table (or a zip of them), nothing else
        return ok({"saved": V.upload_done(name, tmp)})
    finally:
        if tmp.exists():
            tmp.unlink()


@router.delete("/train/data", dependencies=ADMIN)
def train_data_remove(key: str):
    V.remove_dataset(key)
    return ok({"removed": key})


@router.post("/train/check", dependencies=ADMIN)
def train_check(body: dict = Body(...)):
    out = V.train_check(body)
    bench = _BENCH.get(out["key"])
    out["bench"] = V.bench_tiles(bench, out["cfg"]) if bench else None
    return ok(out)


@router.post("/train/benchmark", dependencies=ADMIN)
def train_benchmark(body: dict = Body(...)):
    out = V.train_check(body)
    if out["error"]:
        raise V.Problem(out["error"])
    if out["active"]:
        raise V.Problem("A run is training. The estimate needs the GPU to itself.")
    try:
        _BENCH[out["key"]] = U.benchmark(out["cfg"])
    except Exception as e:
        raise V.Problem(f"The time estimate failed: {str(e)[-600:]}")
    return ok({"bench": V.bench_tiles(_BENCH[out["key"]], out["cfg"])})


@router.post("/train/start", dependencies=ADMIN)
def train_start(body: dict = Body(...)):
    out = V.train_check(body)
    if out["error"]:
        raise V.Problem(out["error"])
    if out["active"]:
        raise V.Problem("A run is already training. One run at a time uses the GPU.")
    return ok({"run": U.start_run(out["cfg"])})


@router.get("/diag/memory", dependencies=ADMIN)
def diag_memory():
    """admin only: how the computer's memory is used, biggest programs first (private bytes = memory each program holds)"""
    import psutil
    vm, sw = psutil.virtual_memory(), psutil.swap_memory()
    procs = {}
    for p in psutil.process_iter(["name"]):
        try:
            mi = p.memory_info()
            e = procs.setdefault(p.info["name"] or "?", [0, 0, 0])
            e[0] += getattr(mi, "private", mi.rss); e[1] += mi.rss; e[2] += 1
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    top = sorted(procs.items(), key=lambda kv: -kv[1][0])[:18]
    gb = lambda b: round(b / 1024 ** 3, 2)
    ci = U.commit_info()
    return ok({"ram_total_gb": gb(vm.total), "ram_used_gb": gb(vm.total - vm.available), "ram_free_gb": gb(vm.available),
               "pagefile_total_gb": gb(sw.total), "pagefile_used_gb": gb(sw.used),
               "commit_gb": gb(ci["commit"]) if ci else None, "commit_limit_gb": gb(ci["limit"]) if ci else None,
               "commit_peak_gb": gb(ci["peak"]) if ci else None, "this_server_private_gb": gb(U.own_memory()),
               "top": [{"program": n, "private_gb": gb(v[0]), "in_ram_gb": gb(v[1]), "processes": v[2]} for n, v in top]})


@router.get("/tools", dependencies=ADMIN)
def tools():
    return ok(V.tools_state())


@router.post("/tools/triton/install", dependencies=ADMIN)
def triton_install():
    if S.active_run() is not None:
        raise V.Problem("Wait until the current run has finished.")
    return ok({"requirement": U.start_triton_install()})


@router.post("/tools/triton/test", dependencies=ADMIN)
def triton_test():
    if S.active_run() is not None:
        raise V.Problem("Wait until the current run has finished.")
    try:
        return ok({"result": U.check_fused()})
    except Exception as e:
        raise V.Problem(f"The test failed: {str(e)[-600:]}")


@router.post("/tools/lightgbm/install", dependencies=ADMIN)
def gbm_install():
    if S.active_run() is not None:
        raise V.Problem("Wait until the current run has finished.")
    U.start_gbm_install()
    return ok({"started": True})
