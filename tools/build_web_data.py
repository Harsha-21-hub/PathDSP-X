"""
Builds the two small data files the Home page draws (web/data/):

    graph.json   the pathway graph of Model B: the PID pathways of refs/*.gmt as nodes, an edge where two pathways share
                 genes (Jaccard >= 0.05, weight = Jaccard), and a fixed 3-D layout (force-directed, seeded)
    plate.json   the measured responses of three drugs over every screened cell line of input.txt, ordered by tissue,
                 for the 384-well plate in the hero (needs data/input.zip)

    python tools/build_web_data.py            (both; plate.json is skipped when the dataset is not in data/)

Both files are in git, so the site works without running this. Run it again only if the gene sets or the data change.
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core import pathways as PW                                   # noqa: E402

OUT = ROOT / "web" / "data"
TAU = 0.05
PLATE_DRUGS = ("Dabrafenib", "Nutlin-3a (-)", "Lapatinib")


def short(name):
    return name.replace("PID_", "").replace("_PATHWAY", "").replace("_", " ")


def layout3d(n, edges, seed=7, iters=400):
    """Fruchterman-Reingold in 3-D with edge weights; returns [n, 3] scaled into the unit sphere"""
    rng = np.random.RandomState(seed)
    pos = rng.normal(size=(n, 3))
    k = 1.0 / np.cbrt(n)
    ei = np.array([e[0] for e in edges]); ej = np.array([e[1] for e in edges])
    w = np.array([e[2] for e in edges])
    w = 0.35 + 0.65 * w / w.max()
    for it in range(iters):
        d = pos[:, None, :] - pos[None, :, :]
        dist = np.sqrt((d ** 2).sum(-1)) + 1e-9
        rep = (k * k / dist ** 2)[:, :, None] * d
        disp = rep.sum(1)
        de = pos[ei] - pos[ej]
        le = np.sqrt((de ** 2).sum(-1)) + 1e-9
        f = (w * le / k)[:, None] * de * 0.12
        np.add.at(disp, ei, -f)
        np.add.at(disp, ej, f)
        disp -= 0.02 * pos                                          # weak pull to the centre keeps small groups in view
        ln = np.sqrt((disp ** 2).sum(-1)) + 1e-9
        t = 0.12 * (1 - it / iters) + 0.004
        pos += disp / ln[:, None] * np.minimum(ln, t)[:, None]
    pos -= np.median(pos, 0)
    r = np.sqrt((pos ** 2).sum(-1)) + 1e-9                           # open up the dense core, pull far outliers in
    rn = np.minimum(r / np.percentile(r, 96), 1.12) ** 0.6
    return pos / r[:, None] * rn[:, None] * 0.9


def build_graph():
    sets = PW.load_gmt(str(PW.gmt_path()))
    names = sorted(sets)
    n = len(names)
    edges = []
    for i in range(n):
        a = sets[names[i]]
        for j in range(i + 1, n):
            b = sets[names[j]]
            inter = len(a & b)
            if inter:
                jac = inter / len(a | b)
                if jac >= TAU:
                    edges.append((i, j, round(jac, 4), inter))
    deg = np.zeros(n, int)
    for i, j, _, _ in edges:
        deg[i] += 1; deg[j] += 1
    pos = layout3d(n, edges)
    out = {"tau": TAU, "source": PW.gmt_path().name,
           "nodes": [{"id": names[i], "name": short(names[i]), "genes": len(sets[names[i]]), "degree": int(deg[i]),
                      "p": [round(float(v), 4) for v in pos[i]]} for i in range(n)],
           "edges": [[i, j, w, s] for i, j, w, s in edges]}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "graph.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"graph.json  {n} pathways, {len(edges)} edges, neighbours median {int(np.median(deg))} "
          f"(min {deg.min()}, max {deg.max()})")


def build_plate():
    from core import data as D
    if not D.available().get("input"):
        print("plate.json  skipped: data/input.zip is not in the data folder")
        return
    ds = D.load("input")
    info = D.cell_info()
    drugs = []
    for drug in PLATE_DRUGS:
        if drug not in ds.drug_list:
            print(f"plate.json  drug not in the dataset: {drug}")
            continue
        vals, cells = ds.drug_responses(drug)
        rows = []
        for v, c in zip(vals, cells):
            i = info.get(c) or {}
            rows.append({"cell": i.get("name") or c, "tissue": i.get("tissue") or i.get("lineage") or "other",
                         "type": i.get("cancer_type") or "", "v": round(float(v), 3)})
        rows.sort(key=lambda r: (r["tissue"].lower(), r["cell"].lower()))
        di = D.drug_info().get(drug) or {}
        v = np.array([r["v"] for r in rows])
        drugs.append({"drug": drug, "targets": di.get("targets") or "", "pathway": di.get("pathway") or "",
                      "lo": round(float(np.percentile(v, 2)), 3), "hi": round(float(np.percentile(v, 98)), 3),
                      "wells": rows})
        print(f"plate.json  {drug}: {len(rows)} cell lines")
    out = {"unit": "-log10 IC50 (higher = more sensitive)", "source": "input.txt (Zenodo 7532963), measured responses",
           "drugs": drugs}
    (OUT / "plate.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    build_graph()
    build_plate()
