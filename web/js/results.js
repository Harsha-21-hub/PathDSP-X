// Results: one model at a time. Held-out scores, how sure, pathway attribution, the CCLE test and comparisons.
// Everyone sees the baseline and enhanced models and the useful scores; admin mode adds every run and the training details.
import { get, post, del, qs } from "./api.js";
import { el, clear, band, facts, note, notes, msg, spinner, empty, table, tabs, seg, select, field, fig, fold, lazyFold, stateChip, runLabel, download, confirmDialog, toast } from "./ui.js";
import * as C from "./charts.js";

let alive = false, timer = 0;
const S = { runs: [], rid: null, src: null, tab: null, filter: null };
const ADMIN = () => document.documentElement.dataset.admin === "on";
const LIVE = ["starting", "loading", "running", "explaining"];
const ORDER = ["mixed", "LOCO", "LODO", "loso", "csa"];

export async function mount(root, r, app) {
  alive = true;
  root.className = "page page-enter";
  const wrap = el("div", { class: "wrap" }); root.append(wrap);
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "Results" }),
    el("p", { class: "lede", text: "Every score here comes from pairs the model never trained on. Pick a model to read how well it did." })));
  const body = el("div"), corr = el("div"); wrap.append(body, corr);
  correlations(corr);
  body.append(spinner("Loading the runs"));
  let all;
  try { all = await get("/runs"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
  if (!alive) return;
  S.runs = ADMIN() ? all : all.filter((x) => x.tier !== "other");
  if (!S.runs.length) {
    clear(body).append(empty("No results yet", "A model's results appear here as soon as its run has tested it.",
      ADMIN() ? el("a", { class: "btn primary", href: "#/train", text: "Train a model" }) : null));
    return;
  }

  // ---------- the filter: all-data models first, then each kind of test
  const names = {};
  S.runs.forEach((x) => x.keys.forEach((k, i) => { names[k] = x.schemes[i]; }));
  const options = [];
  if (S.runs.some((x) => x.final)) options.push({ key: "final", label: "All-data models" });
  ORDER.filter((k) => names[k]).forEach((k) => options.push({ key: k, label: names[k] }));
  if (ADMIN()) options.push({ key: "all", label: "Every run" });
  const inFilter = (x, f) => f === "all" || (f === "final" ? x.final : x.keys.includes(f));
  const asked = S.runs.find((x) => x.id === r.arg);
  if (!S.filter || !options.find((o) => o.key === S.filter)) S.filter = options[0].key;
  if (asked && !inFilter(asked, S.filter)) S.filter = asked.final ? "final" : (asked.keys[0] || "all");
  if (!options.find((o) => o.key === S.filter)) S.filter = options[0].key;
  const list = () => S.runs.filter((x) => inFilter(x, S.filter));
  S.rid = asked && inFilter(asked, S.filter) ? asked.id : list()[0].id;

  const head = el("div"), pane = el("div"), pickBox = el("div", { class: "field grow" });
  const label = (x) => (LIVE.includes(x.state) ? "● " : "") + (ADMIN() ? `${x.title} · ${x.role ? x.tag : x.short}` : x.title)
    + (x.state !== "finished" && x.state !== "imported" ? `  [${x.state}]` : "");
  function drawPicker() {
    clear(pickBox).append(el("span", { class: "label", text: "Model" }),
      select(list().map((x) => ({ key: x.id, label: label(x) })), S.rid, (id) => { S.rid = id; S.tab = null; history.replaceState(null, "", "#/results/" + encodeURIComponent(id)); open(); }));
  }
  const delBtn = ADMIN() ? el("button", { class: "btn small", type: "button", text: "Delete this run", onclick: async () => {
    if (!(await confirmDialog("Delete this run?", `${S.rid} and its saved model will be removed from this computer. This cannot be undone.`, "Delete the run"))) return;
    try { await del("/runs/" + encodeURIComponent(S.rid)); toast("Run deleted"); history.replaceState(null, "", "#/results"); window.dispatchEvent(new HashChangeEvent("hashchange")); } catch (e) { toast(e.message); }
  } }) : null;
  const filterSeg = seg(options, S.filter, (f) => {
    S.filter = f; S.tab = null;
    if (!list().find((x) => x.id === S.rid)) S.rid = list()[0].id;
    history.replaceState(null, "", "#/results/" + encodeURIComponent(S.rid));
    drawPicker(); open();
  }, { label: "Show", wrap: true });
  drawPicker();
  clear(body).append(el("div", { class: "field" }, el("span", { class: "label", text: "Show" }), filterSeg),
    el("div", { class: "picker-row", style: { marginTop: "16px" } }, pickBox, delBtn), head, pane);

  async function open() {
    clearTimeout(timer);
    clear(head).append(spinner()); clear(pane);
    let o;
    try { o = await get("/runs/" + encodeURIComponent(S.rid)); } catch (e) { clear(head).append(msg(e.message, "warn")); return; }
    if (!alive) return;
    if (delBtn) delBtn.disabled = o.live;
    const row = el("div", { class: "row", style: { margin: "18px 0 8px" } });
    if (ADMIN() || o.state !== "finished") row.append(stateChip(o.state));
    row.append(facts(ADMIN() ? o.facts : o.facts.slice(0, 2), true));
    if (o.live && ADMIN()) row.append(el("a", { class: "btn small", href: "#/live/" + encodeURIComponent(o.id), text: "Follow it on Live" }));
    clear(head).append(row);
    if (ADMIN()) head.append(facts(o.settings));
    if (o.all_data && o.source) head.append(el("div", { class: "src-note" }, msg(`This all-data model learned from every pair, so it has no test pairs of its own. The scores below come from the run that trained the same model with the same settings and tested it on pairs it never saw: ${o.source_title}.`, "plain")));
    else if (o.all_data && o.tabs.some((t) => t.key === "external")) head.append(el("div", { class: "src-note" }, msg("This all-data model learned from every GDSC pair. Its test is the CCLE external test: pairs measured by another lab that it never saw.", "plain")));
    if (!S.tab || !o.tabs.find((t) => t.key === S.tab)) S.tab = o.tabs[0].key;
    const content = el("div");
    clear(pane).append(el("div", { style: { marginTop: "26px" } }, tabs(o.tabs, S.tab, (k) => { S.tab = k; show(k, content); })), content);
    if (o.empty) content.before(el("div", { style: { marginBottom: "18px" } }, note(o.live ? "Scores appear as soon as the first fold model finishes." : "This model has no held-out test yet, so there are no scores to show.")));
    show(S.tab, content);
    if (o.live) timer = setTimeout(() => alive && open(), 8000);
  }
  open();
}
export function unmount() { alive = false; clearTimeout(timer); }

const R = () => "/runs/" + encodeURIComponent(S.src || S.rid);
async function show(key, box) {
  clear(box).append(spinner());
  const [kind, src] = key.split("@");
  S.src = src || S.rid;
  const mine = S.rid + key;
  try {
    let node;
    if (kind.startsWith("scheme:")) node = await schemeTab(kind.slice(7));
    else if (kind === "shap") node = await shapTab();
    else if (kind === "external") node = await externalTab(box);
    else if (kind === "cross") node = await crossTab(box, {});
    else node = await compareTab();
    if (alive && mine === S.rid + S.tab) clear(box).append(node);
  } catch (e) { if (alive) clear(box).append(msg(e.message, "warn")); }
}

// ---------------------------------------------------------------- one kind of test
async function schemeTab(sch) {
  const d = await get(`${R()}/scheme/${sch}`);
  const admin = ADMIN();
  const out = el("div", { class: "stack loose" });
  const tiles = admin ? d.tiles : d.tiles.filter((t) => t.label !== "Spearman");
  out.append(el("div", null, band(tiles), el("div", { style: { marginTop: "10px" } }, notes(d.notes))));
  if (d.ensemble && admin) out.append(el("div", null, el("h3", { class: "h", text: "Seed ensemble against single seeds" }), band(d.ensemble.tiles), el("div", { style: { marginTop: "8px" } }, note(d.ensemble.note))));
  if (d.loso) out.append(losoBlock(d.loso));
  const scatter = d.scatter ? fig("Predicted against measured", "Held-out pairs. A bigger dot holds more pairs; the dashed line is a perfect prediction.", C.density(d.scatter, d.unit.name)) : null;
  if (admin) {
    const g1 = el("div", { class: "grid2" });
    if (scatter) g1.append(scatter);
    if (d.curves) g1.append(fig("Training curves", `Loss per ${d.gbm ? "round" : "epoch"}: the mean over the models, and each model's validation loss` + (d.curves.shown < d.curves.models ? ` (${d.curves.shown} of ${d.curves.models} shown)` : "") + ".",
      C.lines({ series: [{ name: "mean training loss", color: "var(--ink)", x: d.curves.mean.x, y: d.curves.mean.train }, { name: "mean validation loss", color: "var(--accent)", x: d.curves.mean.x, y: d.curves.mean.val }],
        thin: d.curves.thin, xTitle: d.gbm ? "round" : "epoch", yTitle: "loss (RMSE)", label: "Training and validation loss over the epochs", height: 330 })));
    out.append(g1);
    const g2 = el("div", { class: "grid2 wide-left" });
    if (d.folds.length) g2.append(fig("Test RMSE of every fold model", "The dashed line is their mean.", C.dots({ items: d.folds.map((f) => ({ v: f.rmse, label: f.label, tip: `RMSE ${f.rmse.toFixed(4)}, PCC ${f.pcc.toFixed(4)}` })), mean: d.fold_mean, yTitle: "test RMSE", label: "Test RMSE of each fold model" })));
    if (d.timing.length) g2.append(fig("Training time", "", band(d.timing)));
    out.append(g2);
  } else if (scatter) out.append(el("div", { class: "fig-solo" }, scatter));
  out.append(uncertaintyBlock(sch));
  out.append(el("div", null,
    admin ? fold("Table of every fold model", table(d.fold_table)) : null,
    lazyFold("Scores for each drug", async () => el("div", { class: "stack" }, note("First repeat, with the coverage and half-width of each drug's 90 % range."), table(await get(`${R()}/per-drug/${sch}`), { height: 520 })))));
  out.append(el("div", { class: "row" }, download(`/api${R()}/download/predictions/${sch}`, "Download the predictions"),
    admin ? download(`/api${R()}/download/folds/${sch}`, "Download the fold table") : null,
    download(`/api${R()}/download/per_drug/${sch}`, "Download the per-drug scores")));
  return out;
}

function uncertaintyBlock(sch) {
  const st = { level: 0.9, mode: "drug" };
  const body = el("div");
  const ctl = el("div", { class: "row", style: { marginBottom: "14px" } });
  const box = el("section", null, el("h3", { class: "h", text: "How sure: the 90 % range around each held-out prediction" }), ctl, body);
  async function load() {
    clear(body).append(spinner());
    try {
      const u = await get(`${R()}/uncertainty/${sch}?` + qs(st));
      clear(body).append(u.tiles.length ? band(u.tiles) : el("span"), el("div", { style: { marginTop: "8px" } }, note(u.note)));
    } catch (e) { clear(body).append(msg(e.message, "warn")); }
  }
  ctl.append(seg([0.8, 0.9, 0.95].map((v) => ({ key: v, label: `${Math.round(v * 100)} % range` })), st.level, (v) => { st.level = v; load(); }, { label: "Level" }));
  if (ADMIN()) ctl.append(seg([{ key: "drug", label: "Width per drug" }, { key: "global", label: "One width for all" }], st.mode, (v) => { st.mode = v; load(); }, { label: "Calibration" }));
  load();
  return box;
}

function pickRow(d, onChange) {
  const st = { metric: d.metric, picks: { ...d.pick } };
  const fire = () => onChange(st);
  return el("div", { class: "gridf", style: { marginBottom: "14px" } },
    field("Score", select(d.metrics, d.metric, (m) => { st.metric = m; fire(); })),
    ADMIN() ? d.studies.map((s) => field(`Model trained on ${s}`, select([{ key: "none", label: "none" }].concat(d.options[s].map((r) => ({ key: r.id, label: `${r.short} ${r.tag}` }))), d.pick[s] || "none", (id) => { st.picks[s] = id; fire(); }))) : null);
}
const pickQuery = (st) => qs({ metric: st.metric, ...Object.fromEntries(Object.entries(st.picks).map(([s, id]) => ["from_" + s, id || "none"])) });

function losoBlock(first) {
  const box = el("section");
  function paint(d) {
    const few = d.fewshot;
    const fewBox = el("div", { class: "fewbox" });
    let fewHead = null;
    if (few) {
      const st = { m: "R2" };
      const studies = [...new Set(few.rows.map((r) => r.study))];
      const draw = () => {
        const series = studies.map((s, i) => { const rows = few.rows.filter((r) => r.study === s && r[st.m] !== null).sort((a, b) => a.k - b.k); return { name: s, color: C.SERIES[i % 5], points: true, x: rows.map((r) => Math.max(1, r.k)), y: rows.map((r) => r[st.m]) }; }).filter((x) => x.x.length);
        const ks = [...new Set(few.rows.map((r) => r.k))].sort((a, b) => a - b);
        const wide = { columns: [{ key: "study", label: "study", fmt: "text" }].concat(ks.map((k) => ({ key: "k" + k, label: k ? `${k} pairs` : "none", fmt: "f3" }))),
          rows: studies.map((s) => [s].concat(ks.map((k) => { const r = few.rows.find((x) => x.study === s && x.k === k); return r ? r[st.m] : null; }))) };
        clear(fewBox).append(el("div", { class: "stack" }, fig("Recalibrating with a few measured pairs", "Left edge: the model as it is. Then with 10 to 1,000 measured pairs of the new study.",
          C.lines({ series, logX: true, xInt: false, xTitle: "measured pairs of the new study", yTitle: few.metrics.find((m) => m.key === st.m).label, label: "Score against the number of measured pairs of the new study" })), fig("The same numbers", "", table(wide))));
      };
      fewHead = el("div", { class: "row", style: { margin: "0 0 12px" } }, seg(few.metrics, st.m, (m) => { st.m = m; draw(); }, { label: "Few-shot score" }));
      draw();
    }
    clear(box).append(
      el("h3", { class: "h", text: "Each study held out in turn: trained on the other four, tested on all of its pairs" }), table(d.per_study),
      el("h3", { class: "h", text: "Against models trained on one study" }),
      pickRow(d, async (st) => { try { paint(await get(`${R()}/loso?` + pickQuery(st))); } catch (e) { toast(e.message); } }),
      table(d.versus, { gain: ["gain vs best single", "gain vs mean single"] }),
      note("For every study: this model against single-study models tested on that same study (their 10-split mean). A gain above 0 means the multi-study model is better. For RMSE and MAE the sign is already flipped."),
      few ? el("div", null, el("h3", { class: "h", text: "A few measured pairs from the new study: fit y ≈ a·ŷ + b" }), fewHead, fewBox,
        note("With no measured pairs, the range width comes from the errors on the other held-out studies. With k pairs (20 random draws), the scale is refitted with the slope pulled towards 1, and the remaining pairs are scored. Correlations do not change under this step, so ranking must come from the model."))
        : note("Few-shot recalibration is computed when the run finishes."));
  }
  paint(first);
  return box;
}

// ---------------------------------------------------------------- attribution
async function shapTab() {
  const d = await get(`${R()}/shap`);
  if (d.empty) return note(d.empty);
  const out = el("div", { class: "stack loose" });
  if (ADMIN()) out.append(facts(d.facts));
  out.append(el("div", { class: "grid2 wide-right" },
    fig("Share of attribution per feature block", "Percent of total |SHAP|.", C.bars({ rows: d.blocks.map((b) => ({ name: b.name, v: b.v, color: C.BLOCK_COLOR[b.name] || "var(--ink-3)" })), xTitle: "share of total |SHAP| (%)", label: "Share of attribution by feature block", unitFmt: (v) => v.toFixed(1) + " %" })),
    fig("Top pathways", "Mean |SHAP| summed over the pathway's four scores.", C.bars({ rows: d.pathways, keys: ["DG", "EXP", "MUT", "CNV"], colors: C.BLOCK_COLOR, xTitle: "mean |SHAP|", label: "Pathways with the most attribution" }))));
  if (d.attention) out.append(el("div", { class: "grid2" }, fig("Drug-conditioned attention", `Pathways the graph model weighs most. Dashed line: equal weight for all (${d.attention.uniform.toFixed(4)}).`,
    C.bars({ rows: d.attention.bars, rule: d.attention.uniform, ruleLabel: "equal weight", xTitle: "mean attention weight", label: "Mean attention weight per pathway" })), fig("Attention table", "", table(d.attention.table, { height: 400 }))));
  out.append(el("div", null, el("h3", { class: "h", text: "Top features" }), table(d.features, { height: 460 }), el("div", { style: { marginTop: "8px" } }, note(d.note))));
  return out;
}

// ---------------------------------------------------------------- CCLE: the run's own model on another lab's pairs
async function externalTab(box) {
  const own = "/runs/" + encodeURIComponent(S.rid);
  const d = await get(`${own}/external`);
  if (d.pending) return el("div", { class: "stack" }, note("The external test trains on GDSC and predicts CCLE, as in the paper."),
    el("div", null, el("button", { class: "btn primary", type: "button", text: "Run the CCLE test", onclick: async (e) => { e.target.disabled = true; e.target.textContent = "Predicting the CCLE pairs…"; try { await post(`${own}/external`); show("external", box); } catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = "Run the CCLE test"; } } })));
  if (d.error) return msg(d.error, "warn");
  return el("div", { class: "stack" }, band(d.tiles), note(d.note));
}

// ---------------------------------------------------------------- cross-study (single-study runs, admin mode)
async function crossTab(box, st) {
  const d = await get(`${R()}/cross?` + (st.metric ? pickQuery(st) : ""));
  const out = el("div", { class: "stack loose" });
  out.append(el("div", null, el("h3", { class: "h", style: { marginTop: "0" }, text: `This run: trained on ${d.source}, each split model tested on every study` }),
    d.mine ? table(d.mine) : note("Rows appear as the split models finish. Cross-study rows need the cross-study test switched on when the run starts, and the raw target."),
    note("Within = the 10 splits' own test sets. Cross = all pairs of the other study. ÷ within is the benchmark's normalised score: RMSE above 1 or R² below 1 means the model does worse away from home.")));
  const mx = el("div", null, el("h3", { class: "h", text: "Benchmark matrix: one run per training study" }),
    pickRow(d, async (s2) => { clear(box).append(spinner()); try { clear(box).append(await crossTab(box, s2)); } catch (e) { clear(box).append(msg(e.message, "warn")); } }));
  if (d.G) {
    const lab = d.metrics.find((m) => m.key === d.metric).label;
    mx.append(el("div", { class: "grid2" }, fig(`G: ${lab}, mean over the splits`, "", C.matrix({ G: d.G, names: d.studies, higherBetter: d.higher_better, label: `Cross-study ${lab}` })),
      fig("Gn: divided by the within-study value", "The diagonal is 1.", C.matrix({ G: d.Gn, names: d.studies, digits: 2, higherBetter: d.higher_better, label: "Normalised cross-study score" }))),
      el("div", { style: { marginTop: "16px" } }, table(d.summary)), note("Ga is the mean over the other four studies; Gna is the same after dividing by the within-study value. These are the IMPROVE benchmark's scores."));
  } else mx.append(note("No finished split models in the chosen runs yet."));
  out.append(mx);
  return out;
}

// ---------------------------------------------------------------- compare: everyone sees the table; admin adds the tests
const KEEP = ["run", "data", "evaluation", "RMSE", "MAE", "R²", "PCC", "per-drug PCC"];
function plainCompare(t) {
  if (!t) return null;
  const title = Object.fromEntries(S.runs.map((x) => [x.id, x.title.split(" · ").slice(0, 1).concat(x.title.split(" · ").slice(-1)).join(" · ")]));
  const ri = t.columns.findIndex((c) => c.key === "run");
  const keep = t.columns.map((c, i) => (KEEP.includes(c.key) ? i : -1)).filter((i) => i >= 0);
  return { columns: keep.map((i) => (i === ri ? { ...t.columns[i], label: "model" } : t.columns[i])),
    rows: t.rows.filter((r) => title[r[ri]]).map((r) => keep.map((i) => (i === ri ? title[r[i]] : r[i]))) };
}
async function compareTab() {
  const out = el("div", { class: "stack loose" });
  const cmp = await get("/compare");
  const admin = ADMIN();
  const t = admin ? cmp.table : plainCompare(cmp.table);
  out.append(el("div", null, el("h3", { class: "h", style: { marginTop: "0" }, text: admin ? "All runs" : "The baseline and enhanced models side by side" }), t ? table(t, { height: 520 }) : note("Tested models appear here."),
    note("Rows with the same data and test are directly comparable. Lower RMSE and MAE are better; higher R², PCC and per-drug PCC are better. Click a heading to sort.")));
  if (!admin) return out;
  const pairBox = el("section"), blendBox = el("section");
  out.append(pairBox, blendBox);
  async function paired(q) {
    if (!pairBox.firstChild) pairBox.append(el("h3", { class: "h", text: "Paired test: two runs on the same test folds" }), spinner());
    const d = await get("/paired?" + qs(q));
    const body = el("div", { class: "stack" });
    if (d.runs.length >= 2 && d.a) body.append(el("div", { class: "gridf three" },
      field("Run A (reference)", runSel(d.runs.filter((x) => x.id !== d.b), d.a, (a) => paired({ a, b: d.b, scheme: d.scheme }))),
      field("Run B", runSel(d.runs, d.b, (b) => paired({ a: d.a, b, scheme: d.scheme }))),
      d.schemes.length ? field("Test", select(d.schemes, d.scheme, (s) => paired({ a: d.a, b: d.b, scheme: s }))) : null));
    if (d.message) body.append(msg(d.message, "plain"));
    if (d.tiles) body.append(band(d.tiles), el("p", { class: "note strong", text: d.verdict }), table(d.table, { height: 420 }));
    clear(pairBox).append(el("h3", { class: "h", text: "Paired test: two runs on the same test folds" }), body);
  }
  async function blend(q) {
    if (!blendBox.firstChild) blendBox.append(el("h3", { class: "h", text: "Blend: w·A + (1 − w)·B on the same test folds" }), spinner());
    const d = await get("/blend?" + qs(q));
    const body = el("div", { class: "stack" });
    if (d.runs.length >= 2 && d.a) body.append(el("div", { class: "gridf three" },
      field("Run A", runSel(d.runs, d.a, (a) => blend({ a }))),
      field("Run B", runSel(d.runs.filter((x) => x.id !== d.a), d.b, (b) => blend({ a: d.a, b, scheme: d.scheme }))),
      d.schemes && d.schemes.length ? field("Test", select(d.schemes, d.scheme, (s) => blend({ a: d.a, b: d.b, scheme: s }))) : null));
    if (d.message) body.append(msg(d.message, "plain"));
    if (d.tiles) body.append(band(d.tiles.slice(0, 5)), band(d.tiles.slice(5)), el("p", { class: "note strong", text: d.verdict }), table(d.table, { height: 420 }), note(d.note),
      el("div", null, download("/api/blend/download?" + qs({ a: d.a, b: d.b, scheme: d.scheme }), "Download the blended predictions")));
    clear(blendBox).append(el("h3", { class: "h", text: "Blend: w·A + (1 − w)·B on the same test folds" }), body);
  }
  const src = S.src || S.rid;
  paired({ b: src }).catch((e) => pairBox.append(msg(e.message, "warn")));
  blend({ a: src }).catch((e) => blendBox.append(msg(e.message, "warn")));
  return out;
}
const runSel = (runs, value, onChange) => select(runs.map((x) => ({ key: x.id, label: runLabel(x) })), value, onChange);

// ---------------------------------------------------------------- correlation matrices (5 Dec): predictions, studies, features
async function correlations(box) {
  let d;
  try { d = await fetch("data/corr.json").then((x) => x.json()); } catch (e) { return; }
  const { heatmap } = await import("./fx.js");
  const ren = (o) => ({ ...o, labels: o.labels.map((s) => s.replace("Model B", "Enhanced")) });
  const views = {
    predictions: { label: "Baseline vs Enhanced", title: "Baseline and Enhanced (IC50) predictions, and their errors",
      sub: `GDSC 10-fold, the same folds for both (seed 42), ${d.predictions.n.toLocaleString("en-US")} held-out pairs, −log10 IC50. Both models correlate 0.94 with the lab; their errors correlate 0.91, so they mostly miss on the same pairs.`, data: ren(d.predictions), digits: 4 },
    studies: { label: "Five studies", title: "How the five studies agree on the same pairs",
      sub: "Pearson r of AAC on cell line and drug pairs measured in two studies. Even the labs agree only 0.69 to 0.82, which is why a model must be tested on a study it never saw. Point at a cell for the number of shared pairs.", data: d.studies, digits: 2 },
    features: { label: "Input features", title: "The top input features and the drug response",
      sub: `The 4 features of each block that correlate most with AAC, over ${d.features.n.toLocaleString("en-US")} pairs from the five studies. No single feature correlates strongly with the response, so the model must combine many.`, data: d.features, digits: 2 },
  };
  let cur = "predictions";
  const fig = el("div");
  const paint = () => { const v = views[cur]; clear(fig).append(el("h3", { class: "h", text: v.title }), el("p", { class: "sub", text: v.sub }),
    el("div", { class: "heat-wrap" }, heatmap({ labels: v.data.labels, m: v.data.m, n: v.data.n, digits: v.digits, size: cur === "features" ? 760 : 520 }))); };
  box.append(el("section", { class: "sect" }, el("h2", { text: "Correlation matrices" }),
    seg(Object.entries(views).map(([k, v]) => ({ key: k, label: v.label })), cur, (k) => { cur = k; paint(); }, { label: "Matrix" }), el("div", { style: { marginTop: "18px" } }, fig)));
  paint();
}
