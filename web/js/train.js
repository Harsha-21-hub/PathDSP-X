// Train: choose the model, the data and the evaluation. Each model's own defaults are filled in.
import { get, post, del, upload } from "./api.js";
import { el, clear, band, facts, note, msg, spinner, seg, toggle, help, field, select, number, fold, toast, confirmDialog } from "./ui.js";
import { magnetic } from "./main.js";

let alive = false, appRef = null, schema = null, timers = [], checkT = 0, checkSeq = 0, last = null;
// the form survives a visit to another page
const F = { model: "paper", data: "input", schemes: {}, cross: true, grouping: "logo", final: true, seed: 42, folds: 10,
  parMode: "auto", parN: 10, maxPerf: true, fused: true, over: {}, target: {}, ensN: {} };

const G = (v) => String(Number(v));
const wd = (v) => (v === 0 ? "0" : v.toExponential().replace("e", "e").replace(/\.0+e/, "e"));
const pct = (v) => Math.round(v * 100) + " %";

export async function mount(root, r, app) {
  alive = true; appRef = app;
  root.className = "page page-enter";
  const wrap = el("div", { class: "wrap" }); root.append(wrap);
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "Train" }),
    el("p", { class: "lede", text: "Pick a model, a dataset and what counts as unseen. Every setting starts at that model's own defaults, so change only what you mean to." })));
  const body = el("div"); wrap.append(body); body.append(spinner("Loading the models and datasets"));
  try { schema = await get("/train/schema"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
  if (!alive) return;
  if (!schema.models.find((m) => m.key === F.model)) F.model = schema.models[0].key;
  if (!schema.datasets.find((d) => d.key === F.data)) F.data = schema.datasets[0].key;
  F.folds = F.folds || schema.n_folds;
  clear(body);

  const P = { banner: el("div"), model: el("section", { class: "sect", style: { marginTop: "0" } }), data: el("section", { class: "sect" }), rest: el("div"), bar: el("div", { class: "sticky-run" }) };
  body.append(P.banner, P.model, P.data, P.rest);
  root.append(P.bar);
  let info = null, tools = null;                            // the chosen dataset, the optional tools

  const M = () => schema.models.find((m) => m.key === F.model);
  const DS = () => schema.datasets.find((d) => d.key === F.data);
  const D = () => M().defaults;
  const ov = () => (F.over[F.model] = F.over[F.model] || {});
  const val = (k, fallback) => (k in ov() ? ov()[k] : k in D() ? D()[k] : fallback);
  const set = (k, v) => { ov()[k] = v; };
  const kind = () => (info && info.multi ? "all" : info && info.csa ? "csa" : "std");
  const opts = () => schema.schemes.filter((s) => (s.key !== schema.csa_scheme || (info.csa && !info.multi)) && (s.key !== schema.loso_scheme || info.multi));
  const schemes = () => { const k = kind(); if (!F.schemes[k]) F.schemes[k] = [k === "all" ? schema.loso_scheme : k === "csa" ? schema.csa_scheme : "mixed"]; return opts().map((s) => s.key).filter((s) => F.schemes[k].includes(s)); };
  const crossOn = () => schemes().includes(schema.csa_scheme) && F.cross;
  const tKey = () => F.model + (crossOn() ? "_x" : "") + (info.multi ? "_m" : info.csa ? "_c" : "");
  const tOpts = () => ["raw", "drug_z"].concat(info.csa ? ["study_z"] : []);
  const target = () => { const d = info.multi ? "study_z" : crossOn() ? "raw" : D().target; const v = F.target[tKey()] || d; return tOpts().includes(v) ? v : "raw"; };
  const up = (k) => schema.upgrades.find((u) => u.key === k);
  const okFor = (k) => up(k).models.includes(F.model);

  function spec() {
    const d = D(), s = {};
    for (const k of Object.keys(ov())) s[k] = ov()[k];
    s.target = target();
    if (M().gbm) return s;
    s.fac = !!val("fac") && okFor("fac");
    s.gate = !!val("gate") && okFor("gate") && !!val("interaction");
    s.plateau = !!val("plateau"); s.ema = !!val("ema"); s.rank = !!val("rank");
    s.loss = val("loss", "rmse"); s.val_metric = val("val_metric", "batch");
    s.ensemble = val("ens_on", Number(d.ensemble || 1) > 1) ? (F.ensN[F.model] || 3) : 1;
    s.adv = !!val("adv") && info.multi; s.mol = !!val("mol") && info.csa;
    s.fused = F.fused;
    delete s.ens_on;
    return s;
  }
  const payload = () => ({ model: F.model, data: F.data, schemes: schemes(), cross: crossOn(), grouping: F.grouping, folds: F.folds, seed: F.seed,
    final: F.final, parallel: M().gbm || F.parMode === "auto" ? "auto" : F.parN, max_perf: F.maxPerf, spec: spec() });

  // ------------------------------------------------------------ 1 model
  function drawModel() {
    const m = M();
    clear(P.model).append(el("h2", null, el("span", { class: "n", text: "1" }), "Model"),
      el("p", { class: "sub", text: "Baseline: PathDSP as published. Enhanced: PathDSP-X, the pathway graph with the training recipe." }),
      el("div", { class: "model-pick", role: "group", "aria-label": "Model" }, schema.models.map((x) => el("button", { type: "button", "aria-pressed": String(x.key === F.model), "data-k": "model-" + x.key,
        onclick: () => { if (F.model === x.key) return; F.model = x.key; drawModel(); drawRest(); refocus("model-" + x.key); } }, el("b", { text: x.name }), el("span", { text: x.tag })))),
      el("div", { class: "model-card" }, el("p", { class: "one", text: m.one_line }), el("ul", null, m.notes.map((n) => el("li", { text: n })))));
    if (m.gbm) P.model.append(el("div", { id: "gbm-panel", style: { marginTop: "16px" } }, gbmPanel()));
  }
  const refocus = (k) => { const n = document.querySelector(`[data-k="${k}"]`); if (n) n.focus({ preventScroll: true }); };

  // ------------------------------------------------------------ 2 data
  function drawData() {
    const list = schema.datasets;
    const label = (d) => d.name + (d.available ? "" : " (missing)");
    const pick = (k) => { if (k === F.data) return; F.data = k; info = null; drawData(); loadData(); };
    const chooser = list.length <= 5 ? seg(list.map((d) => ({ key: d.key, label: label(d) })), F.data, pick, { label: "Dataset", wrap: true })
      : field("Dataset", select(list.map((d) => ({ key: d.key, label: label(d) })), F.data, pick));
    const fileIn = el("input", { type: "file", id: "up-file", accept: ".txt,.tsv,.csv,.zip", onchange: () => fileIn.files[0] && send(fileIn.files[0]) });
    const prog = el("div", { style: { marginTop: "10px" } });
    const drop = el("div", { class: "drop" }, fileIn, el("label", { for: "up-file", text: "Choose a file" }), " or drop it here. Accepted: .txt, .tsv, .csv, or a .zip holding one.", prog);
    async function send(file) {
      clear(prog).append(spinner(`Saving ${file.name}`));
      try { const r = await upload(file, (f) => { prog.lastChild.lastChild.textContent = `Saving ${file.name}, ${Math.round(f * 100)} %`; });
        toast(`Saved ${r.saved} to the data folder`); schema = await get("/train/schema");
        const nw = schema.datasets.find((d) => d.name === r.saved || d.archive === r.saved); if (nw) F.data = nw.key; info = null; drawData(); loadData();
      } catch (e) { clear(prog).append(msg(e.message, "warn")); }
    }
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) send(f); });
    const how = el("div", { class: "stack" }, el("p", { class: "note", html: "A table in the layout of the authors' input.txt: columns <code class=\"k\">drug</code> and <code class=\"k\">cell</code>, feature columns with the prefixes <code class=\"k\">CHEM_</code>, <code class=\"k\">DG_</code>, <code class=\"k\">EXP_</code>, <code class=\"k\">MUT_</code>, <code class=\"k\">CNV_</code>, and a response column <code class=\"k\">resp</code> (−log10 IC50; <code class=\"k\">LN_IC50</code> or <code class=\"k\">IC50</code> in µM are converted). Another processed_data zip works too." }),
      drop, el("p", { class: "note" }, "Files copied into ", el("code", { class: "k", text: schema.data_dir }), " appear here on their own."));
    P.dataInfo = el("div", { style: { marginTop: "14px" } });
    clear(P.data).append(el("h2", null, el("span", { class: "n", text: "2" }), "Data"),
      el("p", { class: "sub", text: "The built-in datasets, plus any dataset file you put into the data folder." }),
      chooser, P.dataInfo, el("div", { style: { marginTop: "14px" } }, fold("Add a dataset", how)));
  }
  async function loadData() {
    const key = F.data;
    clear(P.rest); drawBar();
    clear(P.dataInfo).append(spinner("Preparing the dataset. The first time, large files take 10 to 60 seconds"));
    let d;
    try { d = await get("/train/data?key=" + encodeURIComponent(key)); } catch (e) { d = { error: e.message }; }
    if (!alive || key !== F.data) return;
    clear(P.dataInfo);
    if (!d.available && d.message) { P.dataInfo.append(msg(d.message, "warn")); return; }
    if (d.error) {
      P.dataInfo.append(msg(d.error, "warn"));
      if (d.removable) P.dataInfo.append(el("p", { style: { marginTop: "10px" } }, el("button", { class: "btn small", type: "button", text: "Remove this file from the data folder", onclick: async () => {
        if (!(await confirmDialog("Remove this file?", "The file is deleted from the data folder.", "Remove the file"))) return;
        try { await del("/train/data?key=" + encodeURIComponent(key)); schema = await get("/train/schema"); F.data = schema.datasets[0].key; drawData(); loadData(); } catch (e) { toast(e.message); } } })));
      return;
    }
    info = d;
    P.dataInfo.append(facts(d.facts));
    if (d.csa) P.dataInfo.append(note("IMPROVE cross-study benchmark (CCLE, CTRPv2, gCSI, GDSCv1, GDSCv2). The PathDSP features are built the same way for all five studies, so a cell line or drug has the same features everywhere. Response is AAC (1 − AUC; higher means more sensitive)."));
    drawRest();
  }

  // ------------------------------------------------------------ 3 to 5
  function drawRest() {
    if (!info) return;
    const m = M(), d = D(), gbm = m.gbm, sc = schemes();
    const keep = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
    const again = () => { drawRest(); };
    const tog = (k, label, checked, onChange, o = {}) => { const t = toggle(label, checked, (v) => { onChange(v); if (o.redraw) again(); else check(); }, o); t.querySelector("input").dataset.k = k; return t; };
    const num = (k, label, min, max, step, tip, fallback) => field(label, tag(number(val(k, fallback), min, max, step, (v) => { set(k, v); check(); }), k), tip);
    const sel = (k, label, list, fmtv, tip, fallback) => field(label, tag(select(list.map((v) => ({ key: v, label: fmtv(v) })), val(k, fallback), (v) => { set(k, v); check(); }), k), tip);
    const tag = (n, k) => { n.dataset.k = k; return n; };

    // 3 evaluation
    const ev = el("section", { class: "sect" }, el("h2", null, el("span", { class: "n", text: "3" }), "Evaluation"), el("p", { class: "sub", text: "What the held-out test sets are. Choose one or more." }),
      seg(opts().map((s) => ({ key: s.key, label: `${s.name}: ${s.long}` })), sc, (v) => { F.schemes[kind()] = v; again(); }, { multi: true, wrap: true, label: "Evaluation" }));
    const evMore = el("div", { class: "stack", style: { marginTop: "16px" } });
    if (sc.includes(schema.csa_scheme)) evMore.append(tog("cross", "Cross-study test: every split model also predicts all pairs of the four other studies", F.cross, (v) => { F.cross = v; }, { redraw: true,
      help: "The benchmark's generalisation test. G[s, t] is the metric of the 10 split models trained on study s and tested on all of study t. Results, Cross-study shows this run's row and the 5 × 5 matrix once runs for the other studies exist." }));
    if (sc.some((s) => s === "LOCO" || s === "LODO")) evMore.append(el("div", { class: "field" }, el("span", { class: "label", text: "Unseen cell lines and drugs" }),
      seg([{ key: "logo", label: "Leave one out (paper)" }, { key: "kfold", label: "Grouped k-fold (much faster)" }], F.grouping, (v) => { F.grouping = v; check(); }, { label: "Grouping" })));
    if (info.multi) evMore.append(note("Multi-study training: the model learns from four studies at once and is tested on all pairs of the fifth, which it never saw (5 models). Results also show few-shot recalibration and the comparison with single-study models. Recommended target: study-wise z (S)."));
    evMore.append(tog("final", "Also train the all-data model (used by Predict)", F.final, (v) => { F.final = v; }));
    ev.append(evMore);

    // 4 settings
    const st = el("section", { class: "sect" }, el("h2", null, el("span", { class: "n", text: "4" }), "Settings"), el("p", { class: "sub", text: `Defaults of ${m.name}.` }));
    const g1 = el("div", { class: "set-grid" });
    if (gbm) g1.append(num("epochs", "Max boosting rounds", 10, 50000, 100, "Trees added at most. Early stopping usually ends a model much earlier."),
      num("patience", "Early-stopping rounds", 1, 5000, 10, "A model stops after this many rounds without a lower validation RMSE. The best round is kept."),
      sel("gb_leaves", "Leaves per tree", schema.lists.gb_leaves, G, "Tree size. More leaves means more interactions per tree and more risk of overfitting."),
      num("lr", "Learning rate", 0.001, 1, 0.01, "Shrinkage of every tree. Lower needs more rounds and is usually a little better."));
    else g1.append(num("epochs", "Max epochs", 1, 5000, 10), num("patience", "Early-stopping patience", 1, 500, 1, "A model stops after this many epochs without a better validation loss."),
      num("batch", "Batch size", 1, 4096, 1), num("lr", "Learning rate", 0.000001, 0.1, 0.0001));
    g1.append(field("Folds (k)", tag(number(F.folds, 2, 20, 1, (v) => { F.folds = Math.round(v); check(); }), "folds"), "k of the k-fold cross-validation (Mixed, and grouped k-fold). Paper: 10."),
      num("repeats", "Repeats of the k-fold", 1, 20, 1, "Paper: 10-fold CV repeated 5 times with different splits. The ± is the sd between repeats. Leave-one-out folds are not repeated."),
      field("Seed", tag(number(F.seed, 0, 1000000, 1, (v) => { F.seed = Math.round(v); check(); }), "seed")),
      field("Response target", tag(select(tOpts().map((t) => ({ key: t, label: { raw: "raw " + info.unit.name, drug_z: "drug-wise z-score", study_z: "study-wise z (S)" }[t] })), target(), (v) => { F.target[tKey()] = v; check(); }), "target"),
        `Drug-wise z: the network learns (y − drug mean) / drug sd, both fitted on each training fold. Study-wise z (S): (y − study mean) / study sd, so studies with different scales can be learned together. Predictions are converted back to ${info.unit.name} before any metric. Paper: raw.`));
    if (gbm) g1.append(sel("gb_min_leaf", "Min. pairs per leaf", schema.lists.gb_min_leaf, G, "A leaf needs at least this many training pairs."),
      sel("gb_colsample", "Features per tree", schema.lists.gb_colsample, pct, "Share of the features each tree may use."),
      sel("gb_subsample", "Pairs per tree", schema.lists.gb_subsample, pct, "Share of the training pairs each tree is fitted on."),
      sel("gb_l2", "L2 on leaf values", schema.lists.gb_l2, G, "lambda_l2: shrinks the values of small leaves."));
    else g1.append(sel("dropout", "Dropout", schema.lists.dropout, G, "Paper: 0.1. Higher means stronger regularisation."),
      sel("weight_decay", "Weight decay (L2)", schema.lists.weight_decay, wd, "Paper: 1e-5. Added to the gradient as in torch.optim (L2 penalty)."));
    if (F.model === "proposed") g1.append(tog("interaction", "Interaction module", !!val("interaction"), (v) => set("interaction", v), { redraw: true, help: "Off is the ablation: the same model without the drug × cell pathway module." }));
    st.append(g1);
    if (F.model === "graph") st.append(el("div", { class: "set-grid", style: { marginTop: "16px" } },
      sel("g_mode", "Readout", schema.lists.g_mode, (v) => (v === "hybrid" ? "hybrid" : "pure graph"), "Hybrid: the PathDSP network on [features ; graph summary]. Pure: a small head on the drug-conditioned graph summary only (far fewer weights)."),
      sel("g_dim", "Node size", schema.lists.g_dim, G, "Size of each pathway node's vector."),
      sel("g_layers", "Message-passing layers", schema.lists.g_layers, G, "Rounds in which each pathway takes in its neighbours."),
      sel("g_tau", "Edge threshold", schema.lists.g_tau, (v) => "Jaccard ≥ " + G(v), "Two pathways are linked when this share of their genes overlaps (0.05: about 34 neighbours per pathway)."),
      sel("g_graph", "Pathway graph", schema.lists.g_graph, (v) => (v === "pid" ? "PID gene overlap" : "random (control)"), "Random is the control experiment: the same number of links per pathway and the same link weights, but rewired at random. If the real graph is not better than this, the pathway structure is not what helps.", "pid")));

    if (gbm) st.append(el("div", { style: { marginTop: "16px" } }, note("Upgrades A to M are training options of the neural networks. LightGBM does not use them. Its training loss is the MSE and its early stopping the RMSE on the whole validation set, which is what F and G give the networks.")));
    else {
      const lab = (k) => `${up(k).letter}  ${up(k).name}`;
      const hp = (k, pre = "") => pre + (okFor(k) ? "" : "Proposed system only. ") + up(k).help;
      const U = (k, on, onChange, o = {}, ...sub) => el("div", { class: "u" }, tog("u-" + k, lab(k), on, onChange, { redraw: true, help: hp(k, o.pre || ""), disabled: o.disabled }), on && sub.length ? el("div", { class: "sub" }, sub) : null);
      const inter = !!val("interaction"), ensOn = !!val("ens_on", Number(d.ensemble || 1) > 1);
      st.append(el("h3", { class: "h", text: "Upgrades" }), el("p", { class: "note", style: { marginBottom: "14px" }, text: "Each one has its own switch. With all of them off, the model trains exactly as defined above." }),
        el("div", { class: "upg" },
          U("plateau", !!val("plateau"), (v) => set("plateau", v), {}, num("plateau_patience", "LR patience (epochs)", 1, 50, 1, "Epochs without a significant improvement before the learning rate is halved.", 5),
            sel("plateau_delta", "Min. improvement", schema.lists.plateau_delta, (v) => (v === 0 ? "any" : G(v)), "A validation loss lower than the best by less than this does not reset the LR patience.", 0.001)),
          U("ensemble", ensOn, (v) => set("ens_on", v), {}, field("Seeds per fold", tag(number(F.ensN[F.model] || 3, 2, schema.max_ensemble, 1, (v) => { F.ensN[F.model] = Math.round(v); check(); }), "ens-n"), "Models trained per fold. Their predictions are averaged.")),
          U("ema", !!val("ema"), (v) => set("ema", v)),
          U("loss", val("loss", "rmse") === "mse", (v) => set("loss", v ? "mse" : "rmse")),
          U("val_metric", val("val_metric", "batch") === "global", (v) => set("val_metric", v ? "global" : "batch")),
          U("rank", !!val("rank"), (v) => set("rank", v), {}, sel("rank_weight", "Ranking weight", schema.lists.rank_weight, G, "loss = training loss + this × ranking loss.", 0.5)),
          U("adv", !!val("adv") && info.multi, (v) => set("adv", v), { disabled: !info.multi, pre: info.multi ? "" : "Needs the dataset with all 5 studies. " }, sel("adv_weight", "Adversarial weight", schema.lists.adv_weight, G, "Strength of the reversed gradient once ramped up.", 0.1)),
          U("mol", !!val("mol") && info.csa, (v) => set("mol", v), { disabled: !info.csa, pre: info.csa ? "" : "CSA datasets only. " })));
    }
    P.exact = el("div", { style: { marginTop: "12px" } }); P.chips = el("div", { style: { marginTop: "14px" } });
    st.append(P.exact, P.chips, el("p", { style: { marginTop: "12px" } }, el("button", { class: "btn small quiet", type: "button", "data-k": "reset", text: "Reset to the model's defaults", onclick: () => { delete F.over[F.model]; delete F.ensN[F.model]; Object.keys(F.target).forEach((k) => k.startsWith(F.model) && delete F.target[k]); again(); toast("Settings reset"); } })));

    // 5 performance
    const pf = el("section", { class: "sect" }, el("h2", null, el("span", { class: "n", text: "5" }), "Performance"));
    if (gbm) pf.append(el("p", { class: "sub", text: "LightGBM trains on the CPU." }), el("div", { class: "stack" },
      note("One model at a time on all physical CPU cores. The GPU is not used. Large CSA datasets are binned from row batches, so memory stays well below the size of the feature matrix."),
      tog("perf", "Max performance", F.maxPerf, (v) => { F.maxPerf = v; }, { help: "Gives the training process high CPU priority." })));
    else {
      const row = el("div", { class: "row end", style: { gap: "18px 26px" } }, el("div", { class: "field" }, el("span", { class: "label", text: "Fold models trained at once" }),
        seg([{ key: "auto", label: "Auto (fill the free GPU memory)" }, { key: "manual", label: "Manual" }], F.parMode, (v) => { F.parMode = v; again(); }, { label: "Models at once" })));
      if (F.parMode === "manual") row.append(field("Models at once", tag(number(F.parN, 1, 512, 1, (v) => { F.parN = Math.round(v); check(); }), "par-n")));
      pf.append(el("p", { class: "sub", text: "How hard the GPU is pushed." }), row, el("div", { class: "stack", style: { marginTop: "16px" } },
        tog("perf", "Max performance", F.maxPerf, (v) => { F.maxPerf = v; }, { help: "Uses 95 % of the free GPU memory for fold models (otherwise 85 %) and gives the training process high CPU priority. Freed GPU slots are always refilled with waiting models." }),
        tog("fused", "Fused optimizer kernel (Triton) when available", F.fused, (v) => { F.fused = v; }, { help: "One GPU kernel per weight tensor for the optimizer step instead of about 10. Used only if Triton is installed and the kernel passes its self-test against PyTorch." }),
        el("div", { id: "tri-panel" }, tritonPanel())));
    }
    clear(P.rest).append(ev, st, pf);
    if (keep) refocus(keep);
    check();
  }

  // ------------------------------------------------------------ optional tools
  async function loadTools() { try { tools = await get("/tools"); } catch (e) { return; } if (!alive) return;
    const a = document.getElementById("tri-panel"), b = document.getElementById("gbm-panel");
    if (a) clear(a).append(tritonPanel()); if (b) clear(b).append(gbmPanel()); }
  const act = async (path, started) => { try { await post(path); toast(started); } catch (e) { toast(e.message, 7000); } loadTools(); };
  function tritonPanel() {
    if (!tools) return spinner("Checking Triton");
    const t = tools.triton, box = el("div", { class: "stack" });
    box.append(facts([t.state, `PyTorch ${t.torch || "?"}`, `matching build: ${t.requirement}`]));
    const testBtn = el("button", { class: "btn small", type: "button", disabled: t.running || !t.installed || tools.busy || null, text: "Test the kernel", title: "Compiles the fused kernel and compares it with PyTorch's optimizer",
      onclick: async () => { testBtn.disabled = true; testBtn.textContent = "Compiling and testing, about 1 minute the first time"; await act("/tools/triton/test", "Kernel test finished"); } });
    box.append(el("div", { class: "row" }, el("button", { class: "btn small", type: "button", disabled: t.running || tools.busy || null, text: t.running ? "Installing Triton" : t.installed ? "Reinstall Triton" : "Install Triton",
      title: `pip install --upgrade "${t.requirement}" into this environment. Needs internet, 1 to 3 minutes.`, onclick: () => act("/tools/triton/install", "Installing Triton") }), testBtn));
    if (t.failed) box.append(note("The Triton install failed. The standard optimizer is used and training is unaffected."));
    if (t.log) box.append(el("pre", { class: "log", text: t.log }));
    return box;
  }
  function gbmPanel() {
    if (!tools) return spinner("Checking LightGBM");
    const g = tools.gbm;
    if (g.installed && !g.running) return facts([`LightGBM ${g.version || ""} installed`, `CPU, ${g.threads} physical cores`]);
    const box = el("div", { class: "stack" });
    if (!g.running) box.append(msg("LightGBM is not installed in this environment. Install it here (pip, about 1 minute, needs internet).", "warn"));
    box.append(el("div", null, el("button", { class: "btn small", type: "button", disabled: g.running || tools.busy || null, text: g.running ? "Installing LightGBM" : "Install LightGBM", onclick: () => act("/tools/lightgbm/install", "Installing LightGBM") })));
    if (g.failed) box.append(note("Installing LightGBM failed. The pip output:"));
    if (g.log) box.append(el("pre", { class: "log", text: g.log }));
    return box;
  }

  // ------------------------------------------------------------ 6 run
  function check() {
    clearTimeout(checkT);
    checkT = setTimeout(async () => {
      if (!info) return;
      const seq = ++checkSeq;
      let r;
      try { r = await post("/train/check", payload()); } catch (e) { r = { error: e.message, n_models: null, settings: [], exact_note: "", active: last && last.active, bench: null }; }
      if (!alive || seq !== checkSeq) return;
      last = r;
      if (P.exact) clear(P.exact).append(r.exact_note ? note(r.exact_note) : "");
      if (P.chips) clear(P.chips).append(facts(r.settings));
      drawBar();
    }, 220);
  }
  function drawBar() {
    const wrapB = el("div", { class: "wrap" });
    clear(P.bar).append(wrapB);
    if (!info) { P.bar.hidden = true; return; }
    P.bar.hidden = false;
    const r = last || {}, busy = !!(r.active || (appRef.shell && appRef.shell.active));
    const blocked = !!r.error || busy || r.n_models == null;
    const est = el("button", { class: "btn", type: "button", disabled: blocked || null, text: "Estimate the time", title: M().gbm ? "Bins the largest fold and times 30 boosting rounds. Large CSA data takes 1 to 2 minutes." : "Measures the real step time on your GPU (about 15 s) and simulates the run.",
      onclick: async () => { est.disabled = true; est.textContent = M().gbm ? "Measuring on the CPU" : "Measuring on the GPU"; try { const b = await post("/train/benchmark", payload()); if (last) last.bench = b.bench; } catch (e) { toast(e.message, 8000); } drawBar(); } });
    const go = el("button", { class: "btn primary", type: "button", disabled: blocked || null, text: "Start training",
      onclick: async () => { go.disabled = true; try { const s = await post("/train/start", payload()); toast("Training started"); location.hash = "#/live/" + encodeURIComponent(s.run); } catch (e) { toast(e.message, 8000); go.disabled = false; } } });
    magnetic(go);
    if (r.bench) wrapB.append(el("div", { style: { marginBottom: "12px" } }, band(r.bench)));
    if (r.error) wrapB.append(el("div", { style: { marginBottom: "12px" } }, msg(r.error, "warn")));
    wrapB.append(el("div", { class: "row" }, el("div", { class: "count" }, r.n_models == null ? "Checking the settings" : `${Number(r.n_models).toLocaleString("en-US")} ${r.n_models === 1 ? "model" : "models"} to train`,
      el("small", { text: busy ? "A run is training now. One run at a time uses the GPU." : "Training runs in its own process. Closing the browser does not stop it." })), el("div", { class: "row" }, est, go)));
  }
  function drawBanner(s) {
    clear(P.banner);
    if (s && s.active) P.banner.append(el("div", { class: "row", style: { marginBottom: "26px" } }, el("div", { style: { flex: "1", minWidth: "260px" } }, msg(`A run is training: ${s.active.id || s.active}. One run at a time uses the GPU.`, "plain")),
      el("a", { class: "btn small", href: "#/live", text: "Follow it on Live" })));
  }

  drawModel(); drawData(); drawBanner(app.shell); loadData(); loadTools();
  let wasBusy = !!(app.shell && app.shell.active);
  const onShell = (s) => { const b = !!s.active; if (b !== wasBusy) { wasBusy = b; drawBanner(s); check(); } };
  app.onShell.add(onShell);
  timers.push(setInterval(async () => {                    // a file copied into the data folder appears on its own
    if (document.hidden || !alive) return;
    try { const s2 = await get("/train/schema"); if (!alive) return;
      if (JSON.stringify(s2.datasets) !== JSON.stringify(schema.datasets)) { schema = s2; if (!DS()) { F.data = schema.datasets[0].key; info = null; drawData(); loadData(); } else { const keepInfo = P.dataInfo; drawData(); P.dataInfo.replaceWith(keepInfo); P.dataInfo = keepInfo; } }
    } catch (e) { /* the server is restarting */ }
  }, 4000));
  timers.push(setInterval(() => { if (alive && tools && (tools.triton.running || tools.gbm.running)) loadTools(); }, 2000));
  mount.off = () => app.onShell.delete(onShell);
}
export function unmount() { alive = false; timers.forEach(clearInterval); timers = []; clearTimeout(checkT); if (mount.off) mount.off(); }
