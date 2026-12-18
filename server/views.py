"""Builds the data each page of the site shows, as plain dicts / lists (the API turns them into JSON).
Everything is computed by the project's own core modules; this file only arranges the results for the browser."""
import datetime as _dt
import hashlib
import json
import math
import os
import re
import time

import numpy as np
import pandas as pd

from core import compare as CP
from core import config as C
from core import data as D
from core import metrics as MT
from core import store as S
from core import uncertainty as UQ

from . import services as U

LIVE = ("starting", "loading", "running", "explaining")
METRIC_NAME = {"R2": "R²", "per_drug_PCC": "per-drug PCC", "SCC": "Spearman"}


class Problem(Exception):
    """something the visitor can fix (shown as a message, HTTP 400)"""


# ======================================================================================================================
# JSON-safe values
# ======================================================================================================================
def clean(o):
    """numpy / pandas -> plain Python; NaN and inf -> None; display text without em dashes"""
    if o is None or isinstance(o, (bool, int)):
        return o
    if isinstance(o, float):
        return o if math.isfinite(o) else None
    if isinstance(o, str):
        if "\u2014" not in o:
            return o
        return "\u2013" if o == "\u2014" else o.replace(" \u2014 ", ", ").replace("\u2014", "-")
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple, set)):
        return [clean(v) for v in o]
    if isinstance(o, np.generic):
        return clean(o.item())
    if isinstance(o, np.ndarray):
        return [clean(v) for v in o.tolist()]
    if isinstance(o, pd.DataFrame):
        return table(o)
    if isinstance(o, (pd.Timestamp, _dt.datetime, _dt.date)):
        return str(o)
    if isinstance(o, os.PathLike):
        return str(o)
    return str(o)


def table(df, fmt=None, labels=None, cols=None):
    """a DataFrame as {columns: [{key, label, fmt}], rows: [[...]]}; fmt per column: f4 f3 f2 int pct text"""
    fmt, labels = fmt or {}, labels or {}
    if cols:
        df = df[[c for c in cols if c in df.columns]]
    columns = []
    for c in df.columns:
        f = fmt.get(c)
        if f is None:
            kind = df[c].dtype.kind
            f = "int" if kind in "iu" else ("f4" if kind == "f" else "text")
        columns.append({"key": str(c), "label": labels.get(c, METRIC_NAME.get(str(c), str(c))), "fmt": f})
    rows = [[clean(v) for v in r] for r in df.itertuples(index=False, name=None)]
    return {"columns": columns, "rows": rows}


def tile(label, value, sub="", key=False, accent=False):
    return {"label": label, "value": value, "sub": sub, "key": bool(key), "accent": bool(accent)}


def _f4(v):
    return "–" if v is None or not np.isfinite(v) else ("< 0.001" if v < 0.001 else f"{v:.3f}")


# ======================================================================================================================
# shell: what the header shows on every page
# ======================================================================================================================
# (9 Dec) the four project models come from the final A100 training: Baseline (the PathDSP network) and Enhanced
# (the PathDSP-X pathway graph), each on GDSC IC50 and on all 5 studies (AAC), trained with identical settings.
# Exactly these four runs (and their all-data models, same ids) are the project's models.
FINAL4 = {"20261209-050023_PathDSP_input_A100-base_gdsc": "Baseline (IC50)",
          "20261209-050022_PathDSP-X_input_A100-enh_gdsc": "Enhanced (IC50)",
          "20261209-050021_PathDSP_csa-ALL_A100-base_csa": "Baseline (AAC)",
          "20261209-050020_PathDSP-X_csa-ALL_A100-enh_csa": "Enhanced (AAC)"}


def is_final4(rid):
    return str(rid or "") in FINAL4


def tier(model, data, upgrades, rid=""):
    """baseline / enhanced = the four project models (the A100 runs; before 9 Dec: the authors' network as published
    and Model B); everything else is an experiment, shown in admin mode only"""
    if is_final4(rid):
        return "baseline" if model == "paper" else ("enhanced" if model == "graph" else "other")
    if rid:                                                  # (9 Dec) every other run is an experiment (admin mode)
        return "other"
    if model == "paper":                                     # (7 Dec) the PathDSP network with upgrades is an experiment
        return "other" if upgrades else "baseline"
    if model == "graph" and str(data) in ("input", "csa-ALL"):   # Model B: the pathway graph, IC50 or AAC
        return "enhanced"
    return "other"


def display_name(model, data, upgrades, rid=""):
    """(7 Dec) what every page calls a model: Baseline or Enhanced, with its response (IC50 or AAC)"""
    unit = "AAC" if D.is_csa(str(data or "")) else "IC50"
    t = tier(model, data, upgrades, rid)
    if t in ("baseline", "enhanced"):
        return f"{t.capitalize()} ({unit})"
    if model == "paper" and upgrades:
        return f"Baseline + upgrades ({unit})"
    return C.MODEL_SPECS.get(model, {}).get("name", "?")


def _run_meta(cfg, rid):
    spec = cfg.get("spec") or {}
    final_only = bool(cfg.get("final")) and not cfg.get("schemes")
    return {"model": cfg.get("model"), "upgrades": C.upgrades_tag(spec), "target": spec.get("target"),
            "data": cfg.get("data", ""), "kind": "final" if final_only else "", "run_id": rid}


def _spec_key(cfg):
    spec = {k: v for k, v in (cfg.get("spec") or {}).items() if k != "fused"}
    return cfg.get("model"), str(cfg.get("data")), json.dumps(spec, sort_keys=True, default=str)


@U.ttl_cache(10)
def eval_source(rid):
    """An all-data run learns from every pair, so it has no held-out pairs of its own. Its evaluated twin is the run
    that trained the same model on the same data with the same settings and tested it: the held-out metrics, errors
    and 90 % ranges of the all-data model come from there. None when there is no such run."""
    try:
        cfg = S.config(rid)
    except Exception:
        return None
    if cfg.get("schemes"):
        return None
    key = _spec_key(cfg)
    for r in S.list_runs():
        c = r["config"]
        if r["id"] != rid and c.get("schemes") and _spec_key(c) == key and U.scheme_summaries(r["id"]):
            return r["id"]
    return None


def _when(rid):
    try:
        t = _dt.datetime.strptime(rid[:13], "%Y%m%d-%H%M")
        return f"{t.day} {t.strftime('%b')} {t.year}, {t.strftime('%H:%M')}"
    except ValueError:
        return rid[:15]


def run_parts(r):
    c = r["config"]
    meta = _run_meta(c, r["id"])
    role = model_role(meta)
    keys = [s for s in c.get("schemes", []) if s in C.SCHEMES]
    names = [C.SCHEMES[s]["name"] for s in keys]
    data = D.dataset_name(c.get("data", "?"))
    ev = ", ".join(names) + (", plus all-data model" if names and c.get("final") else "") if names else "all-data model"
    who = display_name(c.get("model"), c.get("data"), meta["upgrades"], r["id"])
    return {"id": r["id"], "short": r["id"][:15], "state": r["state"], "tag": U.model_tag(c),
            "data": data, "schemes": names or ["all-data model"], "keys": keys, "final": bool(c.get("final")),
            "tier": tier(c.get("model"), c.get("data"), meta["upgrades"], r["id"]), "role": who if role else "",
            "title": " \u00b7 ".join([who, data, ev, _when(r["id"])]),
            "note": r["id"][16:].split("_", 2)[-1] if r["id"].count("_") >= 3 else ""}


def shell():
    act = S.active_run()
    g = U.gpu()
    gstate, gtext = U.gpu_state(act)
    active = None
    if act:
        stt = act["status"]
        n, d = stt.get("n_jobs") or 0, stt.get("done_jobs") or 0
        active = {"id": act["id"], "tag": U.model_tag(act["config"]), "pct": round(100 * d / n) if n else None}
    gpu = None
    if g:
        gpu = {"name": g["name"], "used_gb": g["used_mb"] / 1024 if g.get("used_mb") is not None else None,
               "total_gb": g["total_mb"] / 1024 if g.get("total_mb") is not None else None, "util": g.get("util")}
    return {"active": active, "gpu": gpu, "gpu_state": gstate, "gpu_text": gtext,
            "models": len(S.list_models()), "runs": sum(1 for _ in C.RUNS.iterdir() if _.is_dir()) if C.RUNS.exists() else 0}


def runs():
    return [run_parts(r) for r in S.list_runs()]


# ======================================================================================================================
# PREDICT
# ======================================================================================================================
ROLE_ORDER = ["Enhanced (A100)", "Baseline (A100)", "Model B", "Model A", "Base paper (rerun)", "Model A, F1 final", "Model B, Run A, leave-study-out",
              "Model B, Run B, leave-study-out", "Model B, Run A, F2 final", "Model B, Run B, F3 final"]


def model_role(m):
    """presentation name of a model: Base paper (the authors' FNN as published), Model A (same FNN + recipe and
    drug-wise z target), Model B (pathway-graph model trained on all 5 CSA studies; Run A raw AAC, Run B S, R, M)"""
    rid, up = m.get("run_id") or m.get("id", ""), m.get("upgrades") or ""
    if is_final4(rid):                                       # (9 Dec) the four project models
        return "Baseline (A100)" if m.get("model") == "paper" else "Enhanced (A100)"
    final = rid.rsplit("_", 1)[-1] if m.get("kind") == "final" and "_F" in rid else ""
    fin = f", {final.split('-')[0]} final" if final else ""
    if m.get("model") == "paper" and not up:
        return "Base paper (rerun)"
    if m.get("model") == "paper" and m.get("target") == "drug_z":
        return "Model A" + fin
    if m.get("model") == "paper" and up and m.get("target") == "study_z":   # the recipe across studies (AAC)
        return "Model A, study-wise z" + fin
    if m.get("model") == "paper" and up:                     # the recipe with the raw target (unseen drugs)
        return "Model A, raw target" + fin
    if m.get("model") == "graph" and str(m.get("data", "")) == "input":    # (7 Dec) Model B on GDSC IC50
        return "Model B" + fin
    if m.get("model") == "graph" and str(m.get("data", "")) == "csa-ALL":
        run = "Run B" if m.get("target") == "study_z" else "Run A"
        return f"Model B, {run}" + (fin or ", leave-study-out")
    return ""


def _model_order(m):
    role = model_role(m)
    rank = ROLE_ORDER.index(role) if role in ROLE_ORDER else len(ROLE_ORDER)
    main = 0 if set(m.get("cv") or {}) & {"mixed", "loso"} else 1
    return rank, main, "".join(chr(255 - ord(ch)) for ch in m["id"])


def _cv_main(m):
    cv = m.get("cv") or {}
    return cv.get("mixed") or next(iter(cv.values()), {}) or {}


# the models everyone sees: (key, label, roles in order of preference, datasets, the model it is compared with)
IC50, AAC = ("input",), ("csa-ALL",)
# (9 Dec) the four models of the final A100 training; Baseline and Enhanced share every training setting per dataset
PICKS = [("base_ic50", "Baseline (IC50): PathDSP network, GDSC", ("Baseline (A100)",), IC50, "b_ic50"),
         ("b_ic50", "Enhanced (IC50): PathDSP-X pathway graph, GDSC", ("Enhanced (A100)",), IC50, "base_ic50"),
         ("base_aac", "Baseline (AAC): PathDSP network, all 5 studies", ("Baseline (A100)",), AAC, "b_aac"),
         ("b_aac", "Enhanced (AAC): PathDSP-X pathway graph + drug encoder, all 5 studies", ("Enhanced (A100)",), AAC,
          "base_aac")]


# (7 Dec) the four models of the project, and only these, appear on every page (visitor and admin mode)
MODEL_NAMES = {"paper": "PathDSP network", "graph": "Pathway graph (PathDSP-X)"}


def pick_labels():
    """(7 Dec) model id -> the name the pages use now, so older History entries show today's names too"""
    return {m["id"]: m["pick_label"] for m in models() if m.get("pick_label")}


# (9 Dec) the four models used before the A100 training, so older History entries still say what they were
EARLIER = {"20261109-175325_PAPER_input_1-plain": "Baseline (IC50), earlier version (before the A100 training)",
           "20261103-061330_GRAPH_input": "Enhanced (IC50), earlier version (before the A100 training)",
           "20261117-002815_PAPER_csa-ALL_G1": "Baseline (AAC), earlier version (before the A100 training)",
           "20261110-081934_GRAPH_csa-ALL_F3-aac-B": "Enhanced (AAC), earlier version (before the A100 training)"}


def history_label(label, model_id, names):
    """(7 Dec) a History entry's model name: today's name for one of the four models, otherwise a plain note"""
    if model_id in names:
        return names[model_id]
    return EARLIER.get(model_id, "An earlier model (no longer kept)")


def models():
    avail = D.available()
    out = []
    ordered = sorted(S.list_models(), key=_model_order)
    pick = {}                                                # model id -> (order, label, key, partner key)
    for i, (key, label, roles, datas, partner) in enumerate(PICKS):
        for role in roles:
            hit = next((m for m in ordered if model_role(m) == role and str(m.get("data")) in datas
                        and avail.get(m.get("data")) and m["id"] not in pick), None)
            if hit:
                pick[hit["id"]] = (i, label, key, partner)
                break
    for m in ordered:
        if m["id"] not in pick:                              # (7 Dec) only the four project models are shown
            continue
        cvm = _cv_main(m)
        src = eval_source(m.get("run_id", "")) if not cvm.get("RMSE") and m.get("kind") == "final" else None
        facts = [MODEL_NAMES.get(m.get("model"), m.get("model_name", "?")), m.get("data_name", "?"),
                 ("trained on all " if m.get("kind") == "final" else "trained on ") + f"{m.get('n_train', 0):,} pairs"]
        if cvm.get("RMSE") is not None:
            facts.append(f"CV RMSE {U.f3(cvm.get('RMSE'))}" + (f" ± {cvm['RMSE_sd']:.3f}" if cvm.get("RMSE_sd") else ""))
            facts.append(f"PCC {U.f3(cvm.get('PCC'))}")
            facts.append(f"per-drug PCC {U.f3(cvm.get('per_drug_PCC'))}")
        elif src:
            sch, sm = next(iter(U.scheme_summaries(src).items()))
            facts.append(f"held-out {C.SCHEMES.get(sch, {}).get('name', sch)} (same settings, run {src[:15]}): "
                         f"RMSE {U.f3(sm.get('RMSE'))}, PCC {U.f3(sm.get('PCC'))}, per-drug PCC {U.f3(sm.get('per_drug_PCC'))}")
        facts.append("target drug-wise z" if m.get("target") == "drug_z" else
                     ("target study-wise z" if m.get("target") == "study_z" else f"target {D.unit_of(m['data'])['name']}"))
        out.append({"id": m["id"], "role": display_name(m.get("model"), m.get("data"), m.get("upgrades"), m.get("run_id") or m["id"]),
                    "short": m["id"][:15],
                    "tag": m.get("tag", "?") + (f"+{m['upgrades']}" if m.get("upgrades") else ""),
                    "data": m.get("data"), "data_name": m.get("data_name", "?"),
                    "kind": "all-data model" if m.get("kind") == "final" else "best fold",
                    "rmse": cvm.get("RMSE"), "facts": facts, "available": bool(avail.get(m.get("data"))),
                    "tier": tier(m.get("model"), m.get("data"), m.get("upgrades"), m.get("run_id") or m["id"]),
                    "pick": m["id"] in pick, "pick_order": pick.get(m["id"], (9, ""))[0],
                    "pick_label": pick.get(m["id"], (9, ""))[1],
                    "pick_key": pick.get(m["id"], (9, "", "", ""))[2], "partner": pick.get(m["id"], (9, "", "", ""))[3]})
    return out


def _model_meta(mid):
    for m in S.list_models():
        if m["id"] == mid:
            return m
    raise Problem("This model is no longer in the models folder.")


def _cell_label(c, cinfo):
    i = cinfo.get(c) or {}
    name = i.get("name") or c
    ctype = i.get("cancer_type") or i.get("lineage") or ""
    return name, ctype


def _dataset(key):
    if not D.available().get(key):
        raise Problem(f"The dataset {D.dataset_name(key)} is not in the data folder, so this model cannot be used yet.")
    return U.dataset(key)


def predict_options(mid):
    meta = _model_meta(mid)
    ds = _dataset(meta["data"])
    cinfo, dinfo = U.cell_info(), U.drug_info()
    drugs = []
    for d in ds.drug_list:
        i = dinfo.get(d) or {}
        drugs.append({"id": d, "name": d, "sub": i.get("targets") or "",
                      "text": " ".join(str(x) for x in (d, i.get("targets"), i.get("pathway"), i.get("gdsc_id"),
                                                        i.get("improve_id")) if x).lower(),
                      "facts": [x for x in (f"Targets: {i.get('targets') or 'not listed'}",
                                            f"Pathway: {i.get('pathway') or 'not listed'}",
                                            i.get("gdsc_id") and f"GDSC id {i['gdsc_id']}",
                                            i.get("improve_id") and f"IMPROVE id {i['improve_id']}") if x]})
    cells = []
    for c in ds.cell_list:
        i = cinfo.get(c) or {}
        name, ctype = _cell_label(c, cinfo)
        cells.append({"id": c, "name": name, "sub": ctype,
                      "text": " ".join(str(x) for x in (name, c, i.get("tissue"), i.get("lineage"), i.get("cancer_type"),
                                                        i.get("tcga"), i.get("sanger_id"), i.get("depmap_id"),
                                                        i.get("cosmic_id")) if x).lower(),
                      "facts": [x for x in (f"Tissue: {i.get('tissue') or i.get('lineage') or 'not listed'}",
                                            f"Cancer type: {i.get('cancer_type') or 'not listed'}",
                                            i.get("tcga") and f"TCGA {i['tcga']}",
                                            f"Sanger {i.get('sanger_id') or c}") if x]})
    cells.sort(key=lambda x: x["name"].lower())
    return {"model": mid, "unit": D.unit_of(meta["data"]), "drugs": drugs, "cells": cells}


def _fmt_ic50(v):
    if v is None or not np.isfinite(v):
        return "–"
    if v >= 100:
        return f"{v:,.0f}"
    if v >= 1:
        return f"{v:.2f}"
    if v >= 0.01:
        return f"{v:.3f}"
    return f"{v:.2e}"


def _heldout(rid, drug, cell):
    """the prediction for this pair from the fold model that never saw it, and the test it came from"""
    p = U.run_csv(rid, "preds.csv")
    if p.empty:
        return None, None
    for sch in ("mixed", "csa", "loso"):
        q = p[(p["scheme"] == sch) & (p["drug"] == drug) & (p["cell"] == cell)]
        if not q.empty:
            return float(q.sort_values(["repeat", "fold"]).iloc[0]["pred"]), sch
    return None, None


def _test_name(rid, sch):
    """'Model B's leave-study-out test' style wording for the honest error (no run ids on the page)"""
    try:
        cfg = S.config(rid)
    except Exception:
        cfg = {}
    meta = _run_meta(cfg, rid) if cfg else {}
    who = display_name(cfg.get("model"), cfg.get("data"), meta.get("upgrades"), rid) if cfg else "The model"
    test = {"mixed": f"{cfg.get('folds', 10)}-fold cross-validation", "csa": "official CSA split test",
            "loso": "leave-study-out test"}.get(sch, "held-out test")
    return f"{who}'s {test}"


@U.memo(6)
def _shap_background(mid):
    """100 measured pairs of the model's dataset (fixed draw), as SHAP's background, in the model's feature order"""
    meta = _model_meta(mid)
    ds = _dataset(meta["data"])
    pr = U.predictor(mid)
    rng = np.random.default_rng(0)
    pos = {f: i for i, f in enumerate(ds.features)}
    rows = []
    for d in rng.choice(np.asarray(ds.drug_list, dtype=object), size=100):
        cells = ds.drug_responses(d)[1]
        if not len(cells):
            continue
        x = ds.feature_row(d, cells[rng.integers(len(cells))])
        rows.append([x[pos[f]] if f in pos else np.nan for f in pr.features])
    X = np.asarray(rows, dtype="float32")
    miss = ~np.isfinite(X)
    X[miss] = np.broadcast_to(pr.fill, X.shape)[miss]
    return (X - pr.mu) / pr.sd


def pair_shap(mid, drug, x, pr):
    """SHAP for this one prediction: how much each feature moved it away from the background average.
    Same explainer as training (DeepExplainer for the PathDSP network, GradientExplainer otherwise); a seed
    ensemble averages its members; a learned drug encoder (M) is held at this drug's molecule.
    Values are in the response unit; positive = towards sensitive (higher response)."""
    import torch
    from core import explain as E, nets
    if pr.booster is not None or not pr.nets:
        return None
    X = np.array(x, dtype="float32", copy=True)
    miss = ~np.isfinite(X)
    X[miss] = np.broadcast_to(pr.fill, X.shape)[miss]
    z = torch.from_numpy((X - pr.mu) / pr.sd)
    bg = torch.from_numpy(_shap_background(mid))
    mol = nets.is_mol(pr.b["spec"])
    if mol and str(drug) not in pr.mpos:
        return None

    class Fixed(torch.nn.Module):                            # the drug's molecule stays fixed; SHAP sees the features
        def __init__(self, net, m):
            super().__init__(); self.net = net; self.m = m
        def forward(self, t):
            return self.net(t, self.m.expand(t.shape[0])).view(-1, 1)

    vals, method = [], ""
    for net in pr.nets:
        if mol:
            mod, deep = Fixed(net, torch.as_tensor([pr.mpos[str(drug)]])), False
        else:
            mod, deep = net, isinstance(net, nets.PathDSPNet)
        v, method = E.shap_values(mod, bg, z, deep)
        vals.append(np.asarray(v, float).reshape(-1)[:len(pr.features)])
    v = np.mean(vals, axis=0)
    t = pr.target
    if t.get("kind") == "study_z":                          # model units -> response units
        v = v * float(t["sd"])
    elif t.get("kind") == "drug_z":
        i = pr.dpos.get(drug, -1)
        v = v * (float(np.asarray(t["sd"])[i]) if i >= 0 else np.nan)
    if not np.all(np.isfinite(v)):
        return None
    feats = list(pr.features)
    blocks, paths = {}, {}
    for f, val in zip(feats, v):
        b = f.split("_", 1)[0]
        blocks[b] = blocks.get(b, 0.0) + float(val)
        pw = E._pathway(f)
        if pw:
            d = paths.setdefault(pw, {"name": pw, "v": 0.0, "parts": {}})
            d["v"] += float(val); d["parts"][b] = d["parts"].get(b, 0.0) + float(val)
    top = sorted(paths.values(), key=lambda d: -abs(d["v"]))[:12]
    return {"method": method + (f", mean of {len(pr.nets)} seeds" if len(pr.nets) > 1 else ""),
            "total": float(v.sum()),
            "blocks": [{"name": k, "v": blocks[k]} for k in sorted(blocks, key=lambda k: -abs(blocks[k]))],
            "pathways": top}


def pair_attention(drug, x, pr):
    """(5 Dec) the pathway-graph model's attention for this one pair: α over its 196 pathways (sums to 1), mean of the
    seed models. None for models without the pathway graph."""
    import torch
    from core import nets
    if pr.booster is not None or not pr.nets or not nets.is_graph(pr.b["spec"]):
        return None
    mol = nets.is_mol(pr.b["spec"])
    if mol and str(drug) not in pr.mpos:
        return None
    X = np.array(x, dtype="float32", copy=True)
    miss = ~np.isfinite(X)
    X[miss] = np.broadcast_to(pr.fill, X.shape)[miss]
    z = torch.from_numpy((X - pr.mu) / pr.sd)
    al, nodes = [], None
    with torch.no_grad():
        for net in pr.nets:
            g, zz = (net.base, net.augment(z, torch.as_tensor([pr.mpos[str(drug)]]))) if mol else (net, z)
            al.append(g.attention(zz)[0].double().cpu().numpy())
            nodes = g.nodes
    a = np.mean(al, axis=0)
    if not np.all(np.isfinite(a)):
        return None
    order = np.argsort(-a)
    return {"nodes": list(nodes), "alpha": [round(float(v), 6) for v in a], "uniform": 1.0 / len(nodes),
            "top": [{"name": nodes[i], "a": float(a[i])} for i in order[:10]],
            "seeds": len(pr.nets)}


def _arch(pr):
    """what the page draws for the model: the pathway graph, the drug encoder, the network's layer sizes"""
    from core import nets
    if pr.booster is not None:
        return {"kind": "gbm", "graph": False, "mol": False, "inputs": len(pr.features), "layers": []}
    spec = pr.b["spec"]
    return {"kind": "graph" if nets.is_graph(spec) else "fnn", "graph": nets.is_graph(spec), "mol": nets.is_mol(spec),
            "inputs": len(pr.features), "layers": [1000, 800, 500, 100, 1], "seeds": len(pr.nets)}


def sensitivity_map(mid, drug):
    """(5 Dec) one drug against every cell line of the model's dataset: predictions in one batch, ranked, with the
    measured value where the pair was screened and each cell line's tissue."""
    meta = _model_meta(mid)
    ds = _dataset(meta["data"])
    if drug not in ds.drug_list:
        raise Problem("This drug is not in the model's dataset.")
    pr = U.predictor(mid)
    cells = list(ds.cell_list)
    X = np.stack([ds.feature_row(drug, c) for c in cells]).astype("float32")
    if list(pr.features) != list(ds.features):
        pos = {f: i for i, f in enumerate(ds.features)}
        cols = [pos.get(f, -1) for f in pr.features]
        X = np.stack([X[:, j] if j >= 0 else np.full(len(cells), np.nan, "float32") for j in cols], 1)
    pred = np.asarray(pr(X, np.array([drug] * len(cells))), dtype=float)
    cinfo = U.cell_info()
    unit = D.unit_of(meta["data"])
    src = eval_source(meta["run_id"]) or meta["run_id"]
    qd, qg = U.drug_widths(src, 0.90)
    q = qd.get(drug, qg) if (qd or np.isfinite(qg)) else float("nan")
    rows = []
    for c, v in zip(cells, pred):
        if not np.isfinite(v):
            continue
        r = ds.row_of(drug, c)
        i = cinfo.get(c) or {}
        nm, ct = _cell_label(c, cinfo)
        rows.append({"cell": c, "name": nm, "type": ct, "tissue": i.get("tissue") or i.get("lineage") or "other",
                     "pred": round(float(v), 4), "measured": None if r is None else round(float(ds.y[r]), 4)})
    rows.sort(key=lambda d: -d["pred"])
    meas = [(d["pred"], d["measured"]) for d in rows if d["measured"] is not None]
    agree = None
    if len(meas) >= 10:
        a = np.array(meas, float)
        agree = {"n": len(meas), "pcc": float(np.corrcoef(a[:, 0], a[:, 1])[0, 1]),
                 "spearman": float(pd.Series(a[:, 0]).corr(pd.Series(a[:, 1]), method="spearman"))}
    return {"model": mid, "drug": drug, "unit": unit, "rows": rows, "q": float(q) if np.isfinite(q) else None,
            "agree": agree, "higher_is_sensitive": True}


def predict(mid, drug, cell):
    meta = _model_meta(mid)
    ds = _dataset(meta["data"])
    if drug not in ds.drug_list or cell not in ds.cell_list:
        raise Problem("This drug or cell line is not in the model's dataset.")
    unit = D.unit_of(meta["data"])
    cinfo = U.cell_info()
    pr = U.predictor(mid)
    x = ds.feature_row(drug, cell)[None, :]
    if list(pr.features) != list(ds.features):
        pos = {f: i for i, f in enumerate(ds.features)}
        x = np.array([[x[0, pos[f]] if f in pos else np.nan for f in pr.features]], dtype="float32")
    pred = float(pr(x, np.array([drug]))[0])
    try:
        explained = pair_shap(mid, drug, x, pr)
    except Exception:                                        # an explanation must never block the prediction
        explained = None
    try:
        attention = pair_attention(drug, x, pr)
    except Exception:
        attention = None
    row = ds.row_of(drug, cell)
    measured = float(ds.y[row]) if row is not None else None
    vals, cells = ds.drug_responses(drug)
    pct, label = MT.sensitivity_class(pred, vals)
    src = eval_source(meta["run_id"]) or meta["run_id"]
    shap_run = src if (S.run_dir(src) / "shap_blocks.csv").exists() else None
    held, held_sch = _heldout(src, drug, cell)
    ic50 = 10 ** (-pred) if unit["ic50"] else None
    err_v, err_s = "–", "This pair was not measured in the dataset."
    if measured is not None:
        if held is not None:
            err_v, err_s = f"{abs(held - measured):.4f}", (
                f"{_test_name(src, held_sch)}: with this pair left out of training, the model predicted {held:.3f}.")
        else:
            err_v, err_s = f"{abs(pred - measured):.4f}", ("This pair was part of the model's training data, so this "
                                                           "difference is smaller than a true held-out error.")
    qd, qg = U.drug_widths(src, 0.90)
    q = qd.get(drug, qg) if (qd or np.isfinite(qg)) else float("nan")
    interval = None
    if np.isfinite(q):
        whose = "this drug's held-out errors" if drug in qd else "all drugs' held-out errors"
        interval = {"lo": pred - q, "hi": pred + q, "q": q, "source": f"Conformal, from {whose}.",
                    "ic50": (f"IC50 {_fmt_ic50(10 ** (-(pred + q)))} to {_fmt_ic50(10 ** (-(pred - q)))} µM"
                             if unit["ic50"] else "")}
    nm, ct = _cell_label(cell, cinfo)
    what = (f"an IC50 of about {_fmt_ic50(ic50)} µM" if unit["ic50"] else
            f"an AAC of {pred:.3f} (the share of growth inhibited over the tested doses)")
    text = (f"For {drug} on {nm}" + (f" ({ct})" if ct else "") + f", the model predicts {what}. That is "
            f"{label.lower()} compared with the other cell lines screened with this drug: more sensitive than "
            f"{pct:.0f}% of {len(vals)}. Research use only, not a clinical recommendation.")
    return {
        "model": mid, "drug": drug, "cell": cell, "cell_name": nm, "cell_type": ct, "unit": unit,
        "pred": pred, "interval": interval, "ic50": _fmt_ic50(ic50) if unit["ic50"] else None,
        "measured": measured, "measured_ic50": _fmt_ic50(10 ** (-measured)) if (measured is not None and unit["ic50"]) else None,
        "held": held, "error": err_v, "error_note": err_s, "label": label, "pct": float(pct), "n": int(len(vals)),
        "text": text,
        "shap_run": shap_run, "pair_shap": explained, "attention": attention, "arch": _arch(pr),
        "strip": {"values": [round(float(v), 4) for v in vals],
                  "cells": [" ".join(x for x in _cell_label(c, cinfo) if x) for c in cells]},
    }


# ======================================================================================================================
# RESULTS
# ======================================================================================================================
def _run(rid):
    if not re.fullmatch(r"[A-Za-z0-9._\-+×·]+", rid or "") or not (S.run_dir(rid) / "config.json").exists():
        raise Problem("This run does not exist (it may have been deleted).")
    return S.config(rid)


def _metric_tiles(m, scheme, data):
    unit = D.unit_of(data)
    ref = C.PAPER_REF.get(scheme, {}) if unit["ic50"] else {}
    items = []
    for k, lab in (("RMSE", "RMSE"), ("MAE", "MAE"), ("R2", "R²"), ("PCC", "PCC"), ("SCC", "Spearman")):
        v, sd = U.pm(m, k)
        r = ref.get(k)
        rs = (f"paper {r[0]:.2f}" + (f" ± {r[1]:.2f}" if r[1] else "")) if r else ""
        items.append(tile(lab, v, ", ".join(x for x in (sd, rs) if x), key=k == "RMSE"))
    items.append(tile("Per-drug PCC", U.f3(m.get("per_drug_PCC")), "cell ranking within each drug", accent=True))
    notes = []
    base = m.get("base_RMSE")
    if base is not None and np.isfinite(base) and np.isfinite(m.get("RMSE", np.nan)):
        gain = 100 * (1 - m["RMSE"] / base)
        notes.append(f"Drug-mean baseline (each pair predicted by its drug's training mean): RMSE {base:.3f}. The model "
                     f"is {gain:.1f}% lower. The per-drug PCC of that baseline is 0 by construction.")
    k = m.get("n_folds", 0) // max(1, m.get("repeats", 1))
    sd_note = {"mixed": (f"± is the sd between the repeated {k}-fold runs" if m.get("repeats", 1) > 1 else
                         f"± is the sd over the {k} folds"),
               "LOCO": "RMSE and MAE are mean ± sd over held-out cell lines (paper style); R², PCC and Spearman pool all held-out pairs",
               "LODO": "RMSE and MAE are mean ± sd over held-out drugs (paper style); R², PCC and Spearman pool all held-out pairs",
               "csa": "every metric is mean ± sd over the benchmark's 10 official splits (each split's own test set)",
               "loso": "every metric is mean ± sd over the 5 held-out studies (each tested on all of its pairs)"}
    notes.append(f"{unit['name']}, {m.get('n_folds', 0)} fold models, {m.get('n_pred', 0):,} held-out predictions; "
                 + sd_note.get(scheme, "") + ".")
    return items, notes


def run_overview(rid):
    cfg = _run(rid)
    stt = S.status(rid)
    state = S.live_state(stt)
    summ = S.summary(rid)
    spec = cfg.get("spec", {})
    timing = (summ or {}).get("timing") or {}
    dev = str(timing.get("device") or (stt.get("gpu") or {}).get("name") or "")
    sums = U.scheme_summaries(rid)
    data = cfg.get("data", "")
    src = eval_source(rid) if not sums else None
    at = f"@{src}" if src else ""
    tabs = [{"key": f"scheme:{s}{at}", "label": C.SCHEMES[s]["name"]} for s in (U.scheme_summaries(src) if src else sums)]
    ext = bool(D.external_for(data) and S.model_paths(rid)[0].exists())
    if ext and not tabs:                                       # an all-data model tested on another lab's pairs
        tabs.append({"key": "external", "label": "CCLE external test"})
        ext = False
    if (S.run_dir(src or rid) / "shap_blocks.csv").exists() or state in LIVE:
        tabs.append({"key": f"shap{at}", "label": "Pathway attribution"})
    if ext:
        tabs.append({"key": "external", "label": "CCLE external test"})
    if D.is_csa(data) and str(data)[4:] != "ALL":             # a single-study CSA run (csa-ALL is the pooled one)
        tabs.append({"key": "cross", "label": "Cross-study"})
    tabs.append({"key": "compare", "label": "Compare runs"})
    return {"id": rid, "state": state, "live": state in LIVE,
            "facts": [x for x in (display_name(cfg.get("model"), data, _run_meta(cfg, rid)["upgrades"], rid), D.dataset_name(data),
                                  "total " + U.hms(timing.get("wall_seconds") or stt.get("elapsed")), dev) if x],
            "settings": U.settings_chips(spec, cfg.get("folds"), D.unit_of(data)["name"]) + ([cfg["note"]] if cfg.get("note") else []),
            "tabs": tabs, "empty": not sums and not src and not any(t["key"] == "external" for t in tabs),
            "all_data": bool(cfg.get("final")) and not cfg.get("schemes"), "source": src,
            "source_title": run_parts(next(r for r in S.list_runs() if r["id"] == src))["title"] if src else None}


def _scatter(actual, pred, bins=56):
    a = np.asarray(actual, float); p = np.asarray(pred, float)
    lo = float(np.nanmin([a.min(), p.min()])); hi = float(np.nanmax([a.max(), p.max()]))
    pad = (hi - lo) * 0.03; lo -= pad; hi += pad
    w = (hi - lo) / bins
    df = pd.DataFrame({"x": np.floor((a - lo) / w), "y": np.floor((p - lo) / w)}).value_counts().reset_index(name="n")
    return {"lo": lo, "hi": hi, "w": w,
            "cells": [[round(lo + (x + 0.5) * w, 4), round(lo + (y + 0.5) * w, 4), int(n)]
                      for x, y, n in df.itertuples(index=False, name=None)]}


def _curves(c, max_models=160, max_points=160):
    """validation loss of every fold model (thin lines) + mean train / val over the models still training"""
    if c.empty:
        return None
    c = c.copy()
    c["model"] = c["scheme"].astype(str) + " r" + c["repeat"].astype(str) + " f" + c["fold"].astype(str)
    n_models = int(c["model"].nunique())
    m = c.groupby("epoch", as_index=False).agg(train=("train", "mean"), val=("val", "mean"), n=("val", "size"))
    m = m[m["n"] >= max(1, int(0.2 * n_models))]
    keep = c["model"].drop_duplicates().iloc[:max_models]
    thin = []
    for name, g in c[c["model"].isin(set(keep))].groupby("model", sort=False):
        g = g.sort_values("epoch")
        step = max(1, int(math.ceil(len(g) / max_points)))
        g = g.iloc[::step]
        thin.append({"name": name, "x": g["epoch"].astype(int).tolist(), "y": [round(float(v), 4) for v in g["val"]]})
    return {"thin": thin, "models": n_models, "shown": len(thin),
            "mean": {"x": m["epoch"].astype(int).tolist(), "train": [round(float(v), 4) for v in m["train"]],
                     "val": [round(float(v), 4) for v in m["val"]]}}


def _ensemble(rid, scheme, f):
    mem = U.run_csv(rid, "members.csv")
    if mem.empty or f.empty:
        return None
    mem = mem[mem["scheme"] == scheme]
    if mem.empty:
        return None
    keys = ["repeat", "fold"]
    single = mem.groupby(keys, as_index=False)[["RMSE", "PCC"]].mean()
    j = f[keys + ["RMSE", "PCC"]].merge(single, on=keys, suffixes=("", "_single"))
    if j.empty:
        return None
    n = int(mem["member"].max())
    ens, one = float(j["RMSE"].mean()), float(j["RMSE_single"].mean())
    wins = int((j["RMSE"] < j["RMSE_single"]).sum())
    seeds = mem.groupby("member")["RMSE"].mean()
    return {"tiles": [
        tile(f"{n}-seed ensemble RMSE", f"{ens:.4f}", f"averaged predictions, {len(j)} folds", key=True),
        tile("Single seed RMSE", f"{one:.4f}", "seeds on their own: " + " / ".join(f"{v:.4f}" for v in seeds.values)),
        tile("Ensemble gain", f"{one - ens:+.4f}", f"RMSE lower on {wins} of {len(j)} folds", accent=True),
        tile("PCC", f'{float(j["PCC"].mean()):.4f}', f'single seed {float(j["PCC_single"].mean()):.4f}, mean over folds')],
        "note": "Seed ensemble (D): every fold was trained by several seeds. The metrics above use their averaged "
                "predictions; this row compares them with the seeds on their own, on the same folds."}


def scheme(rid, sch):
    cfg = _run(rid)
    data = cfg.get("data", "")
    sums = U.scheme_summaries(rid)
    if sch not in sums:
        raise Problem("This run has no finished folds for that evaluation yet.")
    folds, preds, curves = U.run_csv(rid, "folds.csv"), U.run_csv(rid, "preds.csv"), U.run_csv(rid, "curves.csv")
    tiles, notes = _metric_tiles(sums[sch], sch, data)
    ps = preds[preds["scheme"] == sch]
    p = ps[ps["repeat"] == ps["repeat"].min()]
    f = folds[folds["scheme"] == sch]
    gbm = cfg.get("model") == C.GBM_MODEL
    timing = []
    if len(f):
        timing = [tile("Time per model", U.hms(f["seconds"].mean()),
                       "not recorded for imported runs" if f["seconds"].isna().all() else
                       ("wall clock, one at a time on the CPU" if gbm else
                        f'wall clock, {int(f["parallel"].max())} trained together')),
                  tile("Boosting rounds" if gbm else "Epochs", f'{f["epochs_run"].mean():.0f}',
                       f'best {"round" if gbm else "epoch"} {f["best_epoch"].mean():.0f} on average')]
    ff = f.reset_index(drop=True)
    strip = [{"label": f"r{int(r.repeat)} f{int(r.fold)}" + (f" {r.group}" if isinstance(r.group, str) and r.group else ""),
              "rmse": float(r.RMSE), "pcc": float(r.PCC)} for r in ff.itertuples()]
    out = {"scheme": sch, "name": C.SCHEMES[sch]["name"], "unit": D.unit_of(data), "tiles": tiles, "notes": notes,
           "ensemble": _ensemble(rid, sch, f), "scatter": _scatter(p["actual"], p["pred"]) if len(p) else None,
           "curves": _curves(curves[curves["scheme"] == sch] if not curves.empty else curves),
           "folds": strip, "fold_mean": float(f["RMSE"].mean()) if len(f) else None, "timing": timing, "gbm": gbm,
           "fold_table": table(f.drop(columns=["scheme", "group_index"], errors="ignore"),
                               {"repeat": "int", "fold": "int", "n_test": "int", "best_epoch": "int", "epochs_run": "int",
                                "seconds": "hms", "parallel": "int"},
                               {"n_test": "test pairs", "best_epoch": "best epoch", "epochs_run": "epochs",
                                "seconds": "time", "parallel": "trained together"}),
           "loso": None}
    if sch == C.LOSO_SCHEME:
        out["loso"] = _loso(rid, folds, preds)
    return out


def per_drug(rid, sch):
    _run(rid)
    preds = U.run_csv(rid, "preds.csv")
    pall = preds[preds["scheme"] == sch]
    iv, _ = U.conformal(rid, sch, 0.90, "drug")
    t = UQ.per_drug_table(pall, iv)
    if "coverage" in t.columns:
        t["coverage"] = 100 * t["coverage"]
    return table(t, {"coverage": "pct0", "half_width": "f3", "mean measured": "f3", "sd measured": "f3"},
                 {"coverage": "coverage 90 %", "half_width": "± width"})


def uncertainty(rid, sch, level, mode):
    cfg = _run(rid)
    level = min(UQ.LEVELS, key=lambda v: abs(v - float(level)))
    mode = "global" if mode == "global" else "drug"
    iv, s = U.conformal(rid, sch, level, mode)
    if not s:
        return {"tiles": [], "note": "Intervals appear when held-out predictions exist.", "levels": list(UQ.LEVELS)}
    unit = D.unit_of(cfg.get("data", ""))
    tiles = [
        tile("Coverage", f"{100 * s['coverage']:.1f} %",
             f"target {level:.0%}; folds {100 * s['fold_cov_min']:.1f} to {100 * s['fold_cov_max']:.1f} %", key=True),
        tile("Interval", f"± {s['median_half_width']:.3f}",
             f"median half-width, {unit['name']} (mean ± {s['half_width']:.3f})"
             + (f"; IC50 within a factor of {10 ** s['median_half_width']:.1f}" if unit["ic50"] else "")),
        tile("Drugs on target", f"{s['drugs_ok']}/{s['drugs']}", f"drugs with coverage of at least {100 * (level - 0.05):.0f} %",
             accent=True),
        tile("Calibrated per drug", f"{100 * s['share_drug_cal']:.0f} %",
             f"of predictions; the rest use the global width (drug with fewer than {UQ.MIN_N} errors in the other folds)")]
    note = ("Each held-out prediction gets pred ± q. q is the conformal quantile of the absolute errors of the same "
            "run's held-out predictions in the other folds (cross-validated split conformal; per drug = Mondrian by "
            "drug), so no pair calibrates its own interval and nothing is retrained."
            + (" Leave-study-out: the other folds are the other held-out studies, so this is the coverage of "
               "intervals calibrated on unseen studies and applied to a new unseen study." if sch == C.LOSO_SCHEME else ""))
    return {"tiles": tiles, "note": note, "levels": list(UQ.LEVELS), "level": level, "mode": mode}


def _csa_runs(need_cross=False):
    return [r for r in S.list_runs() if D.is_csa(r["config"].get("data", "")) and r["state"] != "failed"
            and C.CSA_SCHEME in (r["config"].get("schemes") or []) and (r["config"].get("cross") or not need_cross)]


def _loso(rid, folds, preds, metric="PCC", picks=None):
    from core import csa as CSA
    t = CSA.loso_table(preds, folds)
    if t.empty:
        return None
    cfg = S.config(rid)
    cand_runs = _csa_runs(need_cross=True)
    options, pick = {}, {}
    for s in CSA.STUDIES:
        cand = [r for r in cand_runs if CSA.study_of(r["config"].get("data", "")) == s]
        options[s] = [run_parts(r) for r in cand]
        same = [r["id"] for r in cand if r["config"].get("model") == cfg.get("model")]
        chosen = (picks or {}).get(s, "default")
        pick[s] = (same[0] if same else None) if chosen == "default" else (chosen if chosen in {r["id"] for r in cand} else None)
    metric = metric if metric in CSA.METRICS else "PCC"
    sv = CSA.single_source_vs(pick, metric)
    mine = t.set_index("study")[metric]
    sv["multi-study (this run)"] = sv["study"].map(mine)
    sgn = 1.0 if CSA.HIGHER_BETTER[metric] else -1.0
    sv["gain vs best single"] = sgn * (sv["multi-study (this run)"] - sv["single_best"])
    sv["gain vs mean single"] = sgn * (sv["multi-study (this run)"] - sv["single_mean"])
    show = sv[["study", "multi-study (this run)", "single_best", "best_source", "single_mean", "sources",
               "gain vs best single", "gain vs mean single"]].rename(
        columns={"single_best": "best single-study", "best_source": "trained on", "single_mean": "mean single-study"})
    fs = U.run_csv(rid, "fewshot.csv")
    few = None
    if not fs.empty:
        few = {"metrics": [{"key": "R2", "label": "R²"}, {"key": "RMSE", "label": "RMSE"}, {"key": "MAE", "label": "MAE"},
                           {"key": "coverage", "label": "90 % interval coverage"}, {"key": "half_width", "label": "Interval ±"}],
               "rows": [{"study": r.study, "k": int(r.k), **{m: clean(float(getattr(r, m))) for m in
                                                               ("R2", "RMSE", "MAE", "coverage", "half_width")}}
                        for r in fs.itertuples()]}
    return {"per_study": table(t, {"n": "int", "pairs": "int", "drugs": "int"}),
            "metric": metric, "metrics": [{"key": m, "label": METRIC_NAME.get(m, m)} for m in CSA.METRICS],
            "studies": list(CSA.STUDIES), "options": options, "pick": pick,
            "versus": table(show, {"sources": "int"}), "fewshot": few}


def loso(rid, metric, picks):
    _run(rid)
    return _loso(rid, U.run_csv(rid, "folds.csv"), U.run_csv(rid, "preds.csv"), metric, picks)


def shap(rid):
    cfg = _run(rid)
    data = cfg.get("data", "")
    feat, blocks, pw = (U.run_csv(rid, "shap_features.csv"), U.run_csv(rid, "shap_blocks.csv"),
                        U.run_csv(rid, "shap_pathways.csv"))
    info = (S.summary(rid) or {}).get("shap") or {}
    if blocks.empty:
        return {"empty": info.get("error") or "Attribution is computed automatically when a run finishes."}
    facts = [x for x in (info.get("method", "SHAP"), info.get("fold") and f'best fold: {info["fold"]}',
                         info.get("background") and f'{info["background"]} background rows',
                         info.get("explained") and f'{info["explained"]} held-out pairs explained',
                         f'unit: {info.get("unit", C.UNIT)}') if x]
    top = pw.head(15).copy()
    top["name"] = top["pathway"].str.replace("PID_", "", regex=False).str.replace("_PATHWAY", "", regex=False)
    att = U.run_csv(rid, "attention_pathways.csv")
    attention = None
    if not att.empty:
        a = att.head(15).copy()
        a["name"] = a["pathway"].str.replace("PID_", "", regex=False).str.replace("_PATHWAY", "", regex=False)
        attention = {"bars": [{"name": r.name, "v": float(r.mean_attention)} for r in a.itertuples(index=False)],
                     "uniform": float(att["uniform"].iloc[0]),
                     "table": table(att.head(30).drop(columns=["uniform"]),
                                    {"top5_share": "f2"}, {"mean_attention": "mean attention", "top5_share": "in top 5",
                                                           "most_by_drug": "drug weighing it most"})}
    return {"facts": facts,
            "blocks": [{"name": r.block, "v": float(r.share)} for r in blocks.sort_values("share", ascending=False).itertuples()],
            "pathways": [{"name": r["name"], "parts": {b: float(r[b]) for b in ("DG", "EXP", "MUT", "CNV")}}
                         for _, r in top.iterrows()],
            "features": table(feat.head(25)[["feature", "block", "mean_abs", "direction"]], {}, {"mean_abs": "mean |SHAP|"}),
            "note": ("Positive SHAP pushes a prediction towards sensitivity (higher −log10 IC50, so a lower IC50). "
                     if D.unit_of(data)["ic50"] else
                     "Positive SHAP pushes a prediction towards sensitivity (higher AAC, so more growth inhibition). ")
                    + "Direction is how the attribution moves with the feature value. Attribution is association, not causation.",
            "attention": attention}


def external(rid, run_now=False):
    _run(rid)
    ext = S.read_json(S.run_dir(rid) / "external_ccle.json", None)
    if ext is None and run_now:
        from core.runner import external_test
        ext = external_test(rid)
    if ext is None:
        return {"pending": True}
    if ext.get("error"):
        return {"error": ext["error"]}
    r = C.PAPER_REF["ccle"]
    return {"tiles": [
        tile("RMSE", U.f3(ext["RMSE"]), f"paper {r['RMSE'][0]:.2f}", key=True),
        tile("MAE", U.f3(ext["MAE"]), f"paper {r['MAE'][0]:.2f}"),
        tile("PCC", U.f3(ext["PCC"]), "all pairs"),
        tile("Spearman", U.f3(ext["SCC"]), "all pairs"),
        tile("Per-drug PCC", U.f3(ext["per_drug_PCC"]), "within each drug", accent=True),
        tile("Pairs", f'{ext["pairs"]:,}', f'{ext["drugs"]} drugs, {ext["cells"]} cell lines')],
        "note": f"Model: {'all-data model' if ext.get('model_kind') == 'final' else 'best-fold model'}. CCLE responses are "
                "capped at 8 µM, so part of the gap to GDSC is a dataset difference (as the paper notes). The paper's "
                "numbers are for all 24 CCLE drugs; this test covers the drugs this dataset shares with CCLE."}


def cross(rid, metric, picks):
    from core import csa as CSA
    cfg = _run(rid)
    src = CSA.study_of(cfg.get("data", ""))
    t = CSA.run_table(rid)
    mine = None
    if not t.empty:
        show = t[["target", "kind", "splits", "pairs", "RMSE", "RMSE_sd", "R2", "PCC", "SCC", "per_drug_PCC",
                  "RMSE_norm", "R2_norm"]].rename(columns={"RMSE_sd": "± RMSE", "RMSE_norm": "RMSE ÷ within",
                                                           "R2_norm": "R² ÷ within"})
        mine = table(show, {"splits": "int", "pairs": "int", "RMSE ÷ within": "f2", "R² ÷ within": "f2"})
    cand_runs = _csa_runs()
    tag = U.model_tag(cfg)
    options, pick = {}, {}
    for s in CSA.STUDIES:
        cand = [r for r in cand_runs if CSA.study_of(r["config"].get("data", "")) == s]
        options[s] = [run_parts(r) for r in cand]
        same = [r["id"] for r in cand if U.model_tag(r["config"]) == tag]
        default = rid if s == src else (same[0] if same else None)
        chosen = (picks or {}).get(s, "default")
        pick[s] = default if chosen == "default" else (chosen if chosen in {r["id"] for r in cand} else None)
    metric = metric if metric in CSA.METRICS else "R2"
    G, Gn, Ga, Gna, ns = CSA.matrix(pick, metric)
    out = {"source": src, "mine": mine, "metric": metric, "higher_better": CSA.HIGHER_BETTER[metric],
           "metrics": [{"key": m, "label": METRIC_NAME.get(m, m)} for m in CSA.METRICS],
           "studies": list(CSA.STUDIES), "options": options, "pick": pick, "G": None}
    if G.notna().to_numpy().sum():
        summ = pd.DataFrame({"source": list(CSA.STUDIES), "within G[s,s]": [G.loc[s, s] for s in CSA.STUDIES],
                             "Ga (cross mean)": Ga.values, "Gna (cross mean ÷ within)": Gna.values,
                             "studies tested": [int((ns.loc[s] > 0).sum()) for s in CSA.STUDIES]})
        summ = summ[summ["studies tested"] > 0]
        out.update(G=[[clean(float(G.loc[a, b])) for b in CSA.STUDIES] for a in CSA.STUDIES],
                   Gn=[[clean(float(Gn.loc[a, b])) for b in CSA.STUDIES] for a in CSA.STUDIES],
                   summary=table(summ, {"studies tested": "int", "Gna (cross mean ÷ within)": "f3"}))
    return out


def compare_table():
    rows = []
    for r in S.list_runs():
        c = r["config"]
        if r["state"] == "failed":
            continue
        sm = U.scheme_summaries(r["id"])
        timing = (S.summary(r["id"]) or {}).get("timing", {})
        spec = c.get("spec") or {}
        for s, m in sm.items():
            no_int = c.get("model") == "proposed" and not spec.get("interaction", True)
            gm = spec.get("g_mode") if spec.get("arch") == "graph" else None
            rows.append({"run": r["id"], "model": display_name(c.get("model"), c.get("data"), _run_meta(c, r["id"])["upgrades"], r["id"])
                         + (", no interaction module" if no_int else "") + (f", {gm}" if gm else ""),
                         "upgrades": C.upgrades_tag(spec) or "none",
                         "target": {"drug_z": "drug-wise z", "study_z": "study-wise z"}.get(spec.get("target"), "raw"),
                         "data": D.dataset_name(c.get("data", "?")), "evaluation": C.SCHEMES[s]["name"],
                         "RMSE": m.get("RMSE"), "±": m.get("RMSE_sd"), "MAE": m.get("MAE"), "R²": m.get("R2"),
                         "PCC": m.get("PCC"), "per-drug PCC": m.get("per_drug_PCC"), "folds": m.get("n_folds"),
                         "time": U.hms(timing.get("wall_seconds")) if timing else "", "state": r["state"]})
    if not rows:
        return None
    return table(pd.DataFrame(rows), {"folds": "int"})


def _runs_with(name):
    return [r for r in S.list_runs() if r["state"] != "failed" and not U.run_csv(r["id"], name).empty]


def _common_schemes(a, b, name):
    sa = set(U.run_csv(a, name)["scheme"]); sb = set(U.run_csv(b, name)["scheme"])
    return [s for s in C.SCHEMES if s in sa & sb]


def paired(a, b, sch):
    runs_ = _runs_with("folds.csv")
    ids = [r["id"] for r in runs_]
    out = {"runs": [run_parts(r) for r in runs_]}
    if len(ids) < 2:
        return {**out, "message": "Needs two runs with finished folds."}
    b = b if b in ids else ids[0]
    a = a if (a in ids and a != b) else next(i for i in ids if i != b)
    common = _common_schemes(a, b, "folds.csv")
    out.update(a=a, b=b, schemes=[{"key": s, "label": C.SCHEMES[s]["name"]} for s in common])
    if not common:
        return {**out, "message": "These two runs share no evaluation."}
    sch = sch if sch in common else common[0]
    res = U.paired(a, b, sch)
    out["scheme"] = sch
    if not res.get("same_folds"):
        return {**out, "message": CP.verdict(res) + f" ({res.get('n_same', 0)} of {res.get('n_common', 0)} shared folds "
                                                    "hold the same held-out pairs.)"}
    out["tiles"] = [
        tile("ΔRMSE (B − A)", f"{res['mean']:+.4f}", f"mean over {res['n']} folds, sd {res['sd']:.4f}; negative means B is better",
             key=True),
        tile("Folds won", f"B {res['wins_b']}, A {res['wins_a']}", f"{res['ties']} ties" if res["ties"] else "lower test RMSE per fold"),
        tile("Sign test", _f4(res.get("p_sign")), "exact binomial, two-sided p"),
        tile("Wilcoxon", _f4(res.get("p_wilcoxon")), "signed-rank, two-sided p"),
        tile("Paired t-test", _f4(res.get("p_t")), "two-sided p")]
    out["verdict"] = CP.verdict(res)
    out["table"] = table(res["table"], {"repeat": "int", "fold": "int"})
    return out


def _blend_default(a, ids, cfg_of):
    data_a = cfg_of[a].get("data")
    pa_ = U.run_csv(a, "preds.csv")
    n_a = pa_.groupby("scheme").size().to_dict() if not pa_.empty else {}

    def same_folds(i):
        ci, ca = cfg_of[i], cfg_of[a]
        if ci.get("data") != data_a or ci.get("seed") != ca.get("seed") or ci.get("folds") != ca.get("folds") \
                or (ci.get("spec") or {}).get("repeats") != (ca.get("spec") or {}).get("repeats"):
            return False
        pi = U.run_csv(i, "preds.csv")
        n_i = pi.groupby("scheme").size().to_dict() if not pi.empty else {}
        return any(n_i.get(s_) == n for s_, n in n_a.items())

    def rmse(i):
        v = [m.get("RMSE") for m in U.scheme_summaries(i).values() if m.get("RMSE") is not None]
        return min(v) if v else np.inf
    gbm_a = cfg_of[a].get("model") == C.GBM_MODEL
    match = sorted([i for i in ids if i != a and same_folds(i)],
                   key=lambda i: ((cfg_of[i].get("model") == C.GBM_MODEL) == gbm_a, rmse(i)))
    return match[0] if match else next(i for i in ids if i != a)


def blend(a, b, sch, download=False):
    from core import blend as BL
    runs_ = _runs_with("preds.csv")
    ids = [r["id"] for r in runs_]
    cfg_of = {r["id"]: r["config"] for r in runs_}
    out = {"runs": [run_parts(r) for r in runs_]}
    if len(ids) < 2:
        return {**out, "message": "Needs two runs with held-out predictions."}
    a = a if a in ids else ids[0]
    if b not in ids or b == a:
        b = _blend_default(a, ids, cfg_of)
    common = _common_schemes(a, b, "preds.csv")
    out.update(a=a, b=b, schemes=[{"key": s, "label": C.SCHEMES[s]["name"]} for s in common])
    if not common:
        return {**out, "message": "These two runs share no evaluation."}
    sch = sch if sch in common else common[0]
    res = U.blend(a, b, sch)
    out["scheme"] = sch
    if not res.get("ok"):
        return {**out, "message": res.get("reason", "")}
    if download:
        return res["preds"]
    sm = res["summary"]

    def val(k, q):
        v = sm[k].get(q)
        return "–" if v is None or not np.isfinite(v) else f"{v:.4f}"
    va, vb = res["vs_a"], res["vs_b"]
    out["tiles"] = [
        tile("RMSE, blend", val("blend", "RMSE"), f'A {val("A", "RMSE")}, B {val("B", "RMSE")}', key=True),
        tile("R², blend", val("blend", "R2"), f'A {val("A", "R2")}, B {val("B", "R2")}'),
        tile("PCC, blend", val("blend", "PCC"), f'A {val("A", "PCC")}, B {val("B", "PCC")}'),
        tile("Per-drug PCC, blend", val("blend", "per_drug_PCC"), f'A {val("A", "per_drug_PCC")}, B {val("B", "per_drug_PCC")}',
             accent=True),
        tile("Weight of A", f'{res["w_mean"]:.2f}', f'mean over folds, range {res["w_min"]:.2f} to {res["w_max"]:.2f}'),
        tile("Blend − A, ΔRMSE", f'{va["mean"]:+.4f}',
             f'blend lower on {va["wins"]} of {va["n"]} folds; sign {_f4(va["p_sign"])}, Wilcoxon {_f4(va["p_wilcoxon"])}, '
             f't {_f4(va["p_t"])}'),
        tile("Blend − B, ΔRMSE", f'{vb["mean"]:+.4f}',
             f'blend lower on {vb["wins"]} of {vb["n"]} folds; sign {_f4(vb["p_sign"])}, Wilcoxon {_f4(vb["p_wilcoxon"])}, '
             f't {_f4(vb["p_t"])}')]
    out["verdict"] = BL.verdict(res)
    out["table"] = table(res["weights"], {"repeat": "int", "fold": "int", "w_A": "f2"}, {"w_A": "weight of A"})
    out["note"] = ("Each fold's weight is fitted on the other folds' held-out predictions of the same repeat (cross-fitting: "
                   "the w that minimises their squared error, between 0 and 1), so the blend's metrics are held-out scores. "
                   "No fold chooses its own weight and nothing is retrained. ΔRMSE below 0 means the blend is better.")
    return out


def download(rid, kind, sch):
    """(DataFrame, file name) of one of a run's CSV downloads"""
    _run(rid)
    if kind == "per_drug":
        preds = U.run_csv(rid, "preds.csv")
        iv, _ = U.conformal(rid, sch, 0.90, "drug")
        return UQ.per_drug_table(preds[preds["scheme"] == sch], iv), f"{rid}_{sch}_per_drug.csv"
    if kind == "predictions":
        p = U.run_csv(rid, "preds.csv")
        p = p[p["scheme"] == sch]
        return p[p["repeat"] == p["repeat"].min()], f"{rid}_{sch}_predictions.csv"
    if kind == "folds":
        f = U.run_csv(rid, "folds.csv")
        return f[f["scheme"] == sch], f"{rid}_{sch}_folds.csv"
    raise Problem("Unknown download.")


# ======================================================================================================================
# LIVE
# ======================================================================================================================
def _status_text(m):
    if m.get("stopping"):
        return "stopping, best epoch restored"
    if m.get("improved"):
        return "improved"
    return f"no improvement ×{m.get('wait', 0)}"


def live(rid):
    cfg = _run(rid)
    st_ = S.status(rid)
    state = S.live_state(st_)
    p = st_.get("pool") or {}
    eta = st_.get("eta") or {}
    n, d = int(st_.get("n_jobs") or 0), int(st_.get("done_jobs") or 0)
    spec = cfg.get("spec", {})
    pat = int(p.get("patience") or spec.get("patience", 30))
    gbm = cfg.get("model") == C.GBM_MODEL
    word = "round" if gbm else "epoch"
    running = state == "running"
    elapsed = (st_.get("prior_seconds", 0) + time.time() - st_.get("started", time.time())) if state in LIVE \
        else st_.get("elapsed")
    gi = st_.get("gpu") or {}
    proc = gi.get("proc_mb", gi.get("torch_mb"))
    tiles = [
        tile("Elapsed", U.hms(elapsed), "wall clock" + (", including earlier sessions" if st_.get("prior_seconds") else "")),
        tile("Time left", U.hms(eta.get("expected")) if running and eta else ("–" if state in LIVE else "0s"),
             (f'range {U.hms(eta.get("min"))} to {U.hms(eta.get("max"))}; {eta.get("basis", "")}' if running and eta
              else ((f"measuring the first {word}" if not gbm else "binning the data and the first rounds")
                    if state in LIVE else "")), key=running),
        tile("Models done", f"{d}/{n}" if n else "–",
             (f'{p.get("queued", 0)} waiting' + ("" if gbm else " for a GPU slot")) if running else "finished fold models"),
        tile("Rounds" if gbm else "Epochs",
             (f'{p["epoch_min"]} to {p["epoch_max"]}' if p.get("epoch_min") is not None and p["epoch_min"] != p["epoch_max"]
              else str(p.get("epoch_max", "–"))) if running else "–",
             (f'boosting rounds of the model, max {spec.get("epochs", "?")}' if gbm else
              f'of the models on the GPU, max {spec.get("epochs", "?")}')),
        tile("On the CPU" if gbm else "On the GPU",
             f'{p.get("active", "?")}/{p.get("slots", st_.get("parallel", "?"))}' if running else "–",
             "LightGBM models training at once" if gbm else "models training / GPU slots"),
        tile("Speed", f'{p["samples_per_s"] / 1000:.1f}k/s' if p.get("samples_per_s") else "–",
             (f'{p.get("step_ms", 0):.1f} ms per round' if gbm else
              f'{p.get("step_ms", 0):.1f} ms per step, {p.get("round_seconds", 0):.0f} s per epoch')
             if p.get("step_ms") else "training samples per second"),
        tile("GPU memory", f'{proc / 1024:.2f} GB' if gi.get("cuda") and proc is not None else (gi.get("name") or "–"),
             (f'held by this run, of {gi.get("total_mb", 0) / 1024:.1f} GB' if gi.get("cuda") else "training device"))]
    bars = [{"label": "All models", "frac": d / n if n else 0, "text": f"{d}/{n}"}]
    if running and p.get("steps"):
        bars.append({"label": f'Current {word}, {p.get("active", 0)} models', "frac": p.get("step", 0) / p["steps"],
                     "text": f'step {p.get("step", 0):,}/{p["steps"]:,}, loss {p.get("train_loss_now", 0):.4f}'})
    if state == "loading":
        bars.append({"label": "Loading data", "frac": st_.get("load_progress", 0), "text": st_.get("message", "")})
    sums = []
    for s, m in U.scheme_summaries(rid).items():
        v, sd = U.pm(m, "RMSE")
        sums.append(tile(f'{C.SCHEMES[s]["name"]} RMSE', v, f'{sd}, {m["n_folds"]} folds, per-drug PCC {U.f3(m.get("per_drug_PCC"))}'))
    models_ = None
    ml = st_.get("models") or []
    if running and ml:
        show_lr = bool(spec.get("plateau"))
        df = pd.DataFrame([{"model": m["label"], word: m["ep"], "train loss": m["train"], "val loss": m["val"],
                            "best val": m["best"], "best " + word: m["best_ep"], f"no improvement (of {pat})": m["wait"],
                            "status": _status_text(m), **({"learning rate": m.get("lr")} if show_lr else {}),
                            "running": U.hms(m.get("seconds"))} for m in ml])
        models_ = table(df, {word: "int", "best " + word: "int", f"no improvement (of {pat})": f"bar:{pat}",
                             "learning rate": "sci"})
    f = U.run_csv(rid, "folds.csv")
    rows = []
    if not f.empty:
        for _, r in f.iloc[::-1].iterrows():
            g = r.get("group")
            rows.append({"model": f"{r['scheme']} r{int(r['repeat'])} f{int(r['fold'])}" + (f" {g}" if isinstance(g, str) and g else ""),
                         "test RMSE": U.f3(r["RMSE"], 4), "test PCC": U.f3(r["PCC"], 4), "best " + word: int(r["best_epoch"]),
                         word + "s": int(r["epochs_run"]), "time": U.hms(r["seconds"])})
    for r in (st_.get("recent") or []):
        if r.get("model") == "all-data model":
            rows.insert(0, {"model": "all-data model", "test RMSE": "no test set", "test PCC": "", "best " + word: r.get("best_epoch"),
                            word + "s": r.get("epochs"), "time": U.hms(r.get("seconds"))})
    finished = None
    if rows:
        cols = list(rows[0])
        finished = {"columns": [{"key": c, "label": c, "fmt": "text"} for c in cols],
                    "rows": [[clean(r.get(c)) for c in cols] for r in rows[:400]]}
    curve = st_.get("curve") or []
    return {"id": rid, "state": state, "live": state in LIVE, "word": word,
            "facts": [x for x in (display_name(cfg.get("model"), cfg.get("data"), C.upgrades_tag(spec), rid), C.upgrades_tag(spec) and "upgrades " + C.upgrades_tag(spec),
                                  D.dataset_name(cfg.get("data", "?")),
                                  ", ".join(C.SCHEMES[s]["name"] for s in cfg.get("schemes", [])) or "all-data model",
                                  st_.get("message", ""), st_.get("optimizer") and "optimizer: " + st_["optimizer"]) if x],
            "stopping": (S.run_dir(rid) / C.STOP_FILE).exists(), "can_resume": state in ("stopped", "interrupted", "failed")
            and S.active_run() is None, "tiles": tiles, "bars": bars,
            "curve": {"x": [c[0] for c in curve], "train": [c[1] for c in curve], "val": [c[2] for c in curve],
                      "last": (f"{word} {curve[-1][0]}: train {curve[-1][1]:.4f}, val {curve[-1][2]:.4f}, "
                               f"{curve[-1][3]} models") if curve else ""},
            "sums": sums, "pat": pat, "models": models_, "finished": finished,
            "error": {"message": st_.get("message", "failed"), "detail": st_.get("error", "")} if state == "failed" else None,
            "log": U.log_tail(rid)}


# ======================================================================================================================
# TRAIN
# ======================================================================================================================
TRAINABLE = ("paper", "graph")                           # (7 Dec) Train offers the Baseline and the Enhanced model only


def train_schema():
    cat, avail = D.catalog(), D.available()
    return {
        "models": [{"key": k, "name": m["name"], "tag": m["tag"], "one_line": m["one_line"], "notes": list(m["notes"]),
                    "defaults": m["defaults"], "gbm": k == C.GBM_MODEL} for k, m in C.MODEL_SPECS.items() if k in TRAINABLE],
        "datasets": [{"key": k, "name": m["name"], "label": m.get("label", m["name"]), "available": bool(avail.get(k)),
                      "builtin": bool(m.get("builtin")), "csa": D.is_csa(k), "multi": (m or {}).get("study") == "ALL",
                      "archive": m.get("archive", m["name"])} for k, m in cat.items()],
        "data_dir": str(C.DATA),
        "schemes": [{"key": k, "name": v["name"], "long": v["long"]} for k, v in C.SCHEMES.items()],
        "upgrades": [{"key": k, "letter": v["letter"], "name": v["name"], "models": list(v["models"]), "help": v["help"]}
                     for k, v in C.UPGRADES.items()],
        "lists": {"weight_decay": list(C.WEIGHT_DECAYS), "dropout": list(C.DROPOUTS), "fac_dim": list(C.FAC_RANKS),
                  "rank_weight": list(C.RANK_WEIGHTS), "adv_weight": list(C.ADV_WEIGHTS), "g_mode": list(C.GRAPH_MODES),
                  "g_dim": list(C.GRAPH_DIMS), "g_layers": list(C.GRAPH_LAYERS), "g_tau": list(C.GRAPH_TAUS),
                  "g_graph": list(C.GRAPH_KINDS), "gb_leaves": list(C.GB_LEAVES), "gb_min_leaf": list(C.GB_MIN_LEAF),
                  "gb_colsample": list(C.GB_COLSAMPLE), "gb_subsample": list(C.GB_SUBSAMPLE), "gb_l2": list(C.GB_L2),
                  "plateau_delta": [0.0, 5e-4, 1e-3, 2e-3, 5e-3]},
        "n_folds": C.N_FOLDS, "max_ensemble": C.MAX_ENSEMBLE, "gbm_model": C.GBM_MODEL,
        "csa_scheme": C.CSA_SCHEME, "loso_scheme": C.LOSO_SCHEME,
    }


def train_data(key):
    cat = D.catalog()
    if key not in cat:
        raise Problem("This dataset is no longer in the data folder.")
    m = cat[key]
    if not D.available().get(key):
        return {"key": key, "available": False,
                "message": f"{m.get('archive', m['name'])} is not in {C.DATA}. Put it there and it appears here automatically."}
    try:
        ds = U.dataset(key)
    except Exception as e:                                           # an unreadable upload: say why, offer removal
        return {"key": key, "available": True, "error": f"{m['name']} could not be read: {e}", "removable": not m.get("builtin")}
    sm = D.summary(ds)
    return {"key": key, "available": True, "unit": D.unit_of(key), "csa": D.is_csa(key), "multi": (m or {}).get("study") == "ALL",
            "facts": [m.get("label", m["name"]), f"{sm['pairs']:,} drug and cell pairs", f"{sm['drugs']} drugs",
                      f"{sm['cells']} cell lines", f"{sm['features']:,} features",
                      ", ".join(f"{k} {v}" for k, v in sm["blocks"].items()), "response " + D.unit_of(key)["long"]]}


def upload_name(name):
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", os.path.basename(name or "")) or "dataset.txt"
    if not name.lower().endswith((".txt", ".tsv", ".csv", ".zip")):
        raise Problem("Accepted files: .txt, .tsv, .csv or a .zip holding one.")
    if name in D._BUILTIN_FILES:
        name = "custom_" + name
    return name


def upload_done(name, tmp):
    os.replace(tmp, C.DATA / name)
    U.dataset.clear()
    return name


def remove_dataset(key):
    m = D.catalog().get(key) or {}
    p = m.get("path")
    if m.get("builtin") or not p or not os.path.isfile(p):
        raise Problem("Only files you added to the data folder can be removed here.")
    os.remove(p)
    U.dataset.clear()


def _n_models(ds, schemes, grouping, repeats, folds, final, seeds=1):
    n = int(final)
    for s in schemes:
        if s == C.CSA_SCHEME:
            from core import csa as CSA
            n += CSA.N_SPLITS
        elif s == C.LOSO_SCHEME:
            n += max(1, ds.n_studies)
        elif s != "mixed" and grouping == "logo":
            n += len(ds.cell_list) if s == "LOCO" else len(ds.drug_list)
        else:
            n += folds * repeats
    return n * max(1, int(seeds))


def train_config(body):
    """the run configuration from the form's values, with every value checked against the model's defaults"""
    model = body.get("model")
    if model not in C.MODEL_SPECS or model not in TRAINABLE:
        raise Problem("Unknown model. Pick the Baseline or the Enhanced model.")
    data = body.get("data")
    if data not in D.catalog():
        raise Problem("Unknown dataset.")
    d = C.MODEL_SPECS[model]["defaults"]
    spec = dict(d)
    for k, v in (body.get("spec") or {}).items():
        if k in d or k in ("fac_dim", "plateau_patience", "plateau_delta", "rank_weight", "adv_weight", "d_int", "g_graph",
                           "fused", "gb_leaves", "gb_min_leaf", "gb_colsample", "gb_subsample", "gb_l2"):
            spec[k] = v
    for k in ("epochs", "patience", "batch", "repeats", "ensemble"):
        spec[k] = int(spec.get(k, 1) or 1)
    for k in ("lr", "dropout", "weight_decay"):
        spec[k] = float(spec[k])
    ok = lambda k: model in C.UPGRADES[k]["models"]                                  # noqa: E731
    is_csa = D.is_csa(data)
    multi = (D.meta(data) or {}).get("study") == "ALL"
    spec["fac"] = bool(spec.get("fac")) and ok("fac")
    spec["gate"] = bool(spec.get("gate")) and ok("gate") and bool(spec.get("interaction"))
    spec["adv"] = bool(spec.get("adv")) and multi
    spec["mol"] = bool(spec.get("mol")) and is_csa
    spec["ensemble"] = max(1, min(C.MAX_ENSEMBLE, spec["ensemble"]))
    if spec.get("target") not in (["raw", "drug_z"] + (["study_z"] if is_csa else [])):
        spec["target"] = "raw"
    opts = [s for s in C.SCHEMES if (s != C.CSA_SCHEME or (is_csa and not multi)) and (s != C.LOSO_SCHEME or multi)]
    schemes = [s for s in opts if s in (body.get("schemes") or [])]
    par = body.get("parallel", "auto")
    return {"model": model, "data": data, "schemes": schemes,
            "grouping": "kfold" if body.get("grouping") == "kfold" else "logo",
            "folds": max(2, min(20, int(body.get("folds") or C.N_FOLDS))), "seed": int(body.get("seed") or 42),
            "final": bool(body.get("final", True)), "parallel": "auto" if par == "auto" else max(1, min(512, int(par))),
            "perf": "max" if body.get("max_perf", True) else "balanced", "spec": spec,
            "cross": bool(body.get("cross")) and C.CSA_SCHEME in schemes,
            "created": _dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}


def bench_key(cfg):
    return hashlib.md5(json.dumps({k: v for k, v in cfg.items() if k != "created"}, sort_keys=True, default=str)
                       .encode()).hexdigest()


def train_check(body):
    from core import nets as N
    from core.runner import validate
    cfg = train_config(body)
    spec, model = cfg["spec"], cfg["model"]
    ds = U.dataset(cfg["data"])
    err = validate(cfg)
    if not err and spec.get("interaction") and len(ds.interaction_pairs[0]) == 0:
        err = "This dataset has no DG_ columns matching its EXP_/MUT_/CNV_ pathways. Switch the interaction module off."
    if not err and model == "graph":
        from core import pathways as PW
        err = PW.check(ds.features, spec.get("g_tau", 0.05))
    if not err and spec.get("fac") and min(len(a) for a in N.fac_index(ds.features)) == 0:
        err = "The factorization term (A) needs both drug (CHEM_ / DG_) and cell (EXP_ / MUT_ / CNV_) features."
    act = S.active_run()
    exact = ""
    if model in ("paper", "repo") and C.upgrades_tag(spec):
        exact = (f'With {C.upgrades_tag(spec)} switched on, this is the Baseline network with upgrades (an enhanced run), '
                 f'not the published recipe. The run is marked {C.MODEL_SPECS[model]["tag"]}+{C.upgrades_tag(spec)} everywhere.')
    return {"cfg": cfg, "error": err or None, "exact_note": exact,
            "n_models": _n_models(ds, cfg["schemes"], cfg["grouping"], int(spec["repeats"]), cfg["folds"], cfg["final"],
                                  spec.get("ensemble", 1)),
            "settings": U.settings_chips(spec, cfg["folds"], D.unit_of(cfg["data"])["name"]),
            "active": act["id"] if act else None, "key": bench_key(cfg)}


def bench_tiles(bench, cfg):
    gbm = cfg["model"] == C.GBM_MODEL
    word = "rounds" if gbm else "epochs"
    dv = bench["device"]
    return [tile("Expected time", U.hms(bench["expected_s"]), bench["epochs_basis"], key=True),
            tile("Fastest possible", U.hms(bench["min_s"]),
                 f'worst case {U.hms(bench["max_s"])} (all {cfg["spec"]["epochs"]} {word})'),
            tile("Models at once", str(bench["parallel"]),
                 f'{bench["jobs"]} models, one after another on the CPU' if gbm else
                 f'{bench["jobs"]} models; freed slots are refilled'),
            tile("Round time" if bench.get("unit") == "round" else "Step time",
                 f'{list(bench["step_ms"].values())[0]:.1f} ms', f'{dv.get("name", "?")}, {bench.get("optimizer", "")}')]


def tools_state():
    from core import gbm as G
    ti = U.triton_info()
    job = U.triton_job()
    chk = U.fused_check_result()
    req, _pin = U.triton_requirement()
    if ti["installed"]:
        state = f"Triton {ti['version'] or ''} installed"
        if chk and chk.get("triton"):
            ok = "fused" in str(chk.get("adamax", "")) and "standard" not in str(chk.get("adamax", ""))
            state += ". Self-test passed, fused kernel in use." if ok else f". Self-test: {chk.get('adamax')}."
        else:
            state += ". Press Test to check it on your GPU."
    else:
        state = "Triton is not installed. The standard PyTorch optimizer is used (correct, about 2× slower update step)."
    gjob = U.gbm_job()
    busy = S.active_run() is not None
    return {"triton": {"installed": ti["installed"], "state": state, "torch": ti.get("torch"), "requirement": req,
                       "running": bool(job and job.get("state") == "running"),
                       "failed": bool(job and job.get("state") == "failed"),
                       "log": U.triton_log_tail(30) if job and job.get("state") in ("running", "failed") else ""},
            "gbm": {"installed": G.available(), "version": G.version() if G.available() else None,
                    "threads": G.threads() if G.available() else None,
                    "running": bool(gjob and gjob.get("state") == "running"),
                    "failed": bool(gjob and gjob.get("state") == "failed"),
                    "log": U.gbm_log_tail(30) if gjob and gjob.get("state") in ("running", "failed") else ""},
            "busy": busy}
