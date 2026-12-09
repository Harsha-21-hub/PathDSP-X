// Predict: choose a trained model, a drug and a cancer cell line; read the response, its range and its rank.
import { get, post, qs } from "./api.js";
import { el, clear, band, facts, msg, note, spinner, empty, combo, select, field, table } from "./ui.js";
import { strip } from "./charts.js";
import { doseCurve } from "./think.js";
import { magnetic } from "./main.js";
import { decode } from "./fx.js";

let think = null;

let alive = false, watch = 0;

export async function mount(root, r, app) {
  alive = true;
  root.className = "page page-enter";
  const wrap = el("div", { class: "wrap" });
  root.append(wrap);
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "Predict a response" }),
    el("p", { class: "lede", text: "Pick a trained model, a drug and a cancer cell line. The answer comes with a 90 % range and its rank among the cell lines screened with that drug." })));
  const body = el("div"); wrap.append(body);
  body.append(spinner("Loading the trained models"));
  let all;
  try { all = await get("/models"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
  if (!alive) return;
  // everyone: the baseline and the enhanced models; admin mode: every trained model, those three first
  const admin = document.documentElement.dataset.admin === "on";
  const picks = all.filter((m) => m.pick).sort((a, b) => a.pick_order - b.pick_order);
  const models = admin ? picks.concat(all.filter((m) => !m.pick)) : picks;
  if (!models.length) {
    clear(body).append(empty("No trained model yet", admin ? "Every finished training run saves its model here automatically. Copy the release models into the models folder, or train one."
      : "Copy the release models into the models folder, then open this page again.",
      admin ? el("a", { class: "btn primary", href: "#/train", text: "Train a model" }) : null));
    watch = setInterval(async () => { try { if ((await get("/models")).length) { clearInterval(watch); mount(clear(root), r, app); } } catch (e) { /* keep waiting */ } }, 4000);
    return;
  }
  // (7 Dec) opened from the history: show the stored answer as it was, without predicting again
  let stored = null;
  const hid = r.query.get("h");
  let fromHist = !!hid;                                     // only the first drawing of the page follows the history link
  if (hid) {
    try { const s = await get("/history/" + encodeURIComponent(hid)); stored = s && s.saved ? s.data : null; } catch (e) { /* signed out or deleted: predict again below */ }
    if (!alive) return;
    if (stored && stored.model && models.find((m) => m.id === stored.model)) { r.query.set("model", stored.model); r.query.set("drug", stored.drug); r.query.set("cell", stored.cell); }
  }
  const first = (picks.find((m) => m.pick_key === "b_ic50") || picks[0] || models[0]).id;   // Enhanced (IC50), unless asked
  const state = { model: (r.query.get("model") && models.find((m) => m.id === r.query.get("model")) ? r.query.get("model") : first), drug: null, cell: null };
  const modelFacts = el("div"), pickers = el("div"), result = el("div", { class: "result", "aria-live": "polite" });
  const tech = (m) => [m.role, m.tag, m.data_name, m.kind, m.rmse !== null && m.rmse !== undefined ? `CV RMSE ${m.rmse.toFixed(3)}` : "", m.short].filter(Boolean).join("   ");
  const label = (m) => (m.pick ? m.pick_label + (admin ? "   " + m.short : "") : tech(m));
  const sel = select(models.map((m) => ({ key: m.id, label: label(m) })), state.model, (id) => { state.model = id; loadModel(); });
  clear(body).append(el("section", { class: "sect", style: { marginTop: "0" } }, el("h2", { text: "Model" }), el("p", { class: "sub", text: admin ? `${models.length} trained models. The baseline and enhanced models come first.` : "Baseline is the PathDSP network; Enhanced is this project's PathDSP-X, the pathway graph (with a drug structure encoder for AAC). Both were trained with identical settings: on GDSC for IC50 and on all five studies for AAC." }),
    field("Trained model", sel), el("div", { style: { marginTop: "12px" } }, modelFacts)), pickers, result);

  async function loadModel() {
    const m = models.find((x) => x.id === state.model);
    clear(modelFacts).append(facts(m.facts));
    clear(result); clear(pickers).append(el("section", { class: "sect" }, spinner("Preparing the dataset. The first time, a large file takes 10 to 60 seconds")));
    let o;
    try { o = await get("/predict/options?" + qs({ model: m.id })); } catch (e) { clear(pickers).append(el("section", { class: "sect" }, msg(e.message, "warn"))); return; }
    if (!alive || state.model !== m.id) return;
    const keep = (list, id) => (list.find((x) => x.id === id) ? id : list[0].id);
    state.drug = keep(o.drugs, state.drug || r.query.get("drug")); state.cell = keep(o.cells, state.cell || r.query.get("cell"));
    const dFacts = el("div"), cFacts = el("div");
    const paintFacts = () => { clear(dFacts).append(facts(o.drugs.find((x) => x.id === state.drug).facts, true)); clear(cFacts).append(facts(o.cells.find((x) => x.id === state.cell).facts, true)); };
    const dc = combo({ items: o.drugs, value: state.drug, label: "Drug", noun: "drugs", placeholder: "Name, target or pathway, for example BRAF, Lapatinib, apoptosis…", onChange: (id) => { state.drug = id; paintFacts(); clear(result); } });
    const cc = combo({ items: o.cells, value: state.cell, label: "Cancer cell line", noun: "cell lines", placeholder: "Name, cancer type, tissue or id, for example A375, melanoma, breast…", onChange: (id) => { state.cell = id; paintFacts(); clear(result); } });
    const go = el("button", { class: "btn primary big", type: "button", text: "Predict the response", onclick: run });
    magnetic(go);
    paintFacts();
    clear(pickers).append(el("section", { class: "sect" }, el("h2", { text: "Drug and cancer cell line" }),
      el("p", { class: "sub", text: `${o.drugs.length} drugs and ${o.cells.length} cell lines in this model's dataset. Click a box and type to search.` }),
      el("div", { class: "predict-grid" }, el("div", { class: "stack" }, el("div", { class: "field" }, el("span", { class: "label", text: "Drug" }), dc), dFacts),
        el("div", { class: "stack" }, el("div", { class: "field" }, el("span", { class: "label", text: "Cancer cell line" }), cc), cFacts)),
      el("div", { class: "row", style: { marginTop: "26px" } }, go)));
    async function run(again) {
      go.disabled = true; clear(result).append(spinner("Predicting"));
      try {
        const p = await post("/predict", { model: state.model, drug: state.drug, cell: state.cell, label: label(models.find((m) => m.id === state.model)), keep: again !== true });
        if (alive) show(p);
      } catch (e) { clear(result).append(msg(e.message, "warn")); }
      go.disabled = false;
    }
    if (fromHist && stored && stored.model === state.model && stored.drug === state.drug && stored.cell === state.cell) { fromHist = false; show(stored); }
    else if (fromHist) { fromHist = false; run(true); }   // an older history entry (no stored answer): predict it, but do not add it again
    else if (r.query.get("go")) run();
  }

  async function show(p) {
    if (think) { think.destroy(); think = null; }
    const theater = await theaterFor(p);
    const u = p.unit, t = Math.max(0, Math.min(1, p.pct / 100));
    const cmp = el("div");
    compare(p, cmp);
    const well = el("div", { class: "bigwell", role: "img", "aria-label": `Predicted ${u.name} ${p.pred.toFixed(3)}`,
      style: { "--wc": t < 0.5 ? `color-mix(in oklch, var(--well-0), var(--well-1) ${t * 200}%)` : `color-mix(in oklch, var(--well-1), var(--well-2) ${(t - 0.5) * 200}%)`, color: t > 0.72 ? "var(--on-accent)" : "var(--ink)" } },
      el("div", null, el("b", { text: "0.000" }), el("span", { text: u.name })));
    const num = well.querySelector("b");
    const reveal = () => {
      rest.classList.add("is-in");
      if (app.gsap && !document.documentElement.classList.contains("no-motion")) { const o = { v: 0 }; app.gsap.to(o, { v: p.pred, duration: 0.9, ease: "power2.out", onUpdate: () => { num.textContent = o.v.toFixed(3); } }); app.gsap.from(well, { scale: 0.86, opacity: 0, duration: 0.5, ease: "power3.out" }); }
      else num.textContent = p.pred.toFixed(3);
    };
    const tiles = [];
    if (p.interval) tiles.push({ label: "90 % range", value: `${p.interval.lo.toFixed(2)} to ${p.interval.hi.toFixed(2)}`, sub: [p.interval.ic50, p.interval.source].filter(Boolean).join(". "), key: true });
    if (p.ic50) tiles.push({ label: "Estimated IC50", value: `${p.ic50} µM`, sub: "the dose that halves cell growth" });
    tiles.push({ label: "Measured in the lab", value: p.measured !== null ? p.measured.toFixed(4) : "not screened", sub: p.measured !== null ? (p.measured_ic50 ? `IC50 ${p.measured_ic50} µM` : `${u.name}, measured`) : "this pair is not in the dataset" });
    tiles.push({ label: "Honest error", value: p.error, sub: p.error_note });
    tiles.push({ label: "Rank", value: `${p.pct.toFixed(0)} %`, sub: `of ${p.n} cell lines screened with this drug respond less`, accent: p.label === "Sensitive" });
    const rest = el("div", { class: "rest" },
      el("div", { class: "verdict" }, well, el("div", null, el("h2", { text: `${p.label} to ${p.drug.replace(" (-)", "")}` }), el("p", { text: p.text }))),
      el("section", { class: "sect dose-wrap" }, el("h2", { text: "Where the answer sits on a dose–response curve" }),
        el("p", { class: "sub", text: p.unit.ic50 ? "A schematic curve (Hill slope 1) that crosses 50 % growth at the predicted IC50. The band is the 90 % range; the dot is the lab measurement when the pair was screened." : "A schematic curve whose shaded area above it, over the tested doses, equals the predicted AAC. The band is the 90 % range; the dot is the lab measurement when the pair was screened." }),
        doseCurve(p)),
      band(tiles),
      cmp,
      el("section", { class: "sect" }, el("h2", { text: `${p.drug} across all ${p.n} screened cell lines` }),
        el("p", { class: "sub", text: "Each dot is one cell line's measured response. The lines mark this prediction and, when the pair was screened, its measurement." }),
        strip({ values: p.strip.values, cells: p.strip.cells, pred: p.pred, measured: p.measured, unit: u.name, interval: p.interval })));
    if (p.pair_shap) rest.append(whyBox(p));
    clear(result);
    if (theater) result.append(theater.node);
    result.append(rest);
    result.scrollIntoView({ behavior: "smooth", block: "start" });
    if (theater) theater.start(reveal); else reveal();
  }
  loadModel();
}
export function unmount() { alive = false; clearInterval(watch); if (think) { think.destroy(); think = null; } }

// ---------------------------------------------------------------- watch the model think (3-D)
const STEP_NAMES = { drug: "Drug", cell: "Cell line", pass: "Pathways", attend: "Attention", net: "Network", done: "Answer" };
async function theaterFor(p) {
  let T, graph, mols;
  try { T = await import("./think.js"); [graph, mols] = await T.loadAssets(); } catch (e) { return null; }
  const mol = T.findMolecule(mols, p.drug);
  let weights = null, kind = null, topText = "";
  const pw = (n) => n.replace(/^PID_/, "").replace(/_PATHWAY$/, "").replace(/_/g, " ");
  if (p.attention) {
    const mx = Math.max(...p.attention.alpha);
    weights = {}; p.attention.nodes.forEach((n, i) => { weights[n] = p.attention.alpha[i] / mx; });
    kind = "attention";
    topText = `Attention: the drug weighs all 196 pathways for this pair. Strongest: ${p.attention.top.slice(0, 3).map((x) => pw(x.name)).join(", ")}.`;
  } else if (p.pair_shap) {
    const mx = Math.max(...p.pair_shap.pathways.map((r) => Math.abs(r.v)), 1e-9);
    weights = {}; p.pair_shap.pathways.forEach((r) => { weights[r.name] = Math.abs(r.v) / mx; });
    kind = "shap";
    topText = `This model has no pathway graph, so SHAP shows the pathways that moved this prediction most: ${[...p.pair_shap.pathways].sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 3).map((r) => pw(r.name)).join(", ")}.`;
  } else topText = "This model has no pathway graph; its explanation is not available for this pair.";
  const stage = el("div", { class: "think-stage" }), labels = el("div", { class: "think-labels", "aria-hidden": "true" });
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg"); lines.setAttribute("class", "think-lines"); labels.append(lines);
  const graphModel = !!(p.arch && p.arch.graph);
  const stepName = (k) => (k === "attend" ? (kind === "attention" ? "Attention" : "Explanation") : k === "pass" && !graphModel ? "Features" : STEP_NAMES[k]);
  const steps = el("ol", { class: "think-steps" }, T.STEPS.map((s, i) => el("li", { "data-k": s.key }, el("b", { text: String(i + 1).padStart(2, "0") }), el("span", { text: stepName(s.key) }))));
  const cap = el("p", { class: "think-cap", "aria-live": "polite" });
  const btn = el("button", { class: "btn small think-btn", type: "button", text: "Skip" });
  const node = el("section", { class: "think", "aria-label": "The model at work" }, stage, labels, el("div", { class: "think-foot" }, steps, cap, btn));
  const pool = new Map();
  const tag = (id, cls) => { let n = pool.get(id); if (!n) { n = el("div", { class: "think-tag " + cls }); labels.append(n); pool.set(id, n); } return n; };
  let done = null, finished = false;
  return {
    node,
    start(onDone) {
      done = onDone;
      think = T.createThink(stage, {
        graph, mol, weights, kind, arch: p.arch,
        onStep: (k) => {
          [...steps.children].forEach((li) => { const i = T.STEPS.findIndex((s) => s.key === li.dataset.k), j = T.STEPS.findIndex((s) => s.key === k); li.classList.toggle("is-on", i === j); li.classList.toggle("is-past", i < j); });
          const txt = k === "pass" && !graphModel ? "This model has no pathway graph: the 1,031 pathway features go straight into the network." : k === "attend" ? topText : k === "done" ? `Answer: ${p.pred.toFixed(3)} ${p.unit.name}` + (p.interval ? `, 90 % range ${p.interval.lo.toFixed(2)} to ${p.interval.hi.toFixed(2)}.` : ".") : T.STEPS.find((s) => s.key === k).text;
          decode(cap, txt, 500);
          if (k === "done" && !finished) { finished = true; btn.textContent = "Replay"; done && done(); }
        },
        onLabels: (tops, anchors) => {
          const seen = new Set();
          // labels beside their pathways, pushed apart so they never overlap, with a leader line each
          const placed = tops.map((L) => ({ ...L, ly: L.y })).sort((a, b) => a.ly - b.ly);
          for (let i = 1; i < placed.length; i++) placed[i].ly = Math.max(placed[i].ly, placed[i - 1].ly + 17);
          const lx = Math.max(...placed.map((L) => L.x), 0) + 34;
          lines.setAttribute("width", labels.clientWidth); lines.setAttribute("height", labels.clientHeight);
          while (lines.firstChild) lines.firstChild.remove();
          placed.forEach((L) => {
            seen.add(L.id); const n = tag(L.id, "pw");
            if (!n.dataset.t) { n.dataset.t = "1"; n.textContent = (kind === "attention" ? "α  " : "SHAP  ") + pw(L.name).toUpperCase(); }
            n.style.opacity = L.op; n.style.transform = `translate(${lx + 6}px, ${L.ly - 8}px)`;
            const ln = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
            ln.setAttribute("points", `${L.x},${L.y} ${lx - 10},${L.ly} ${lx},${L.ly}`); ln.setAttribute("opacity", L.op);
            lines.append(ln);
          });
          const fixed = [["drug", "DRUG · " + p.drug + (mol ? "" : " (fingerprint)"), anchors.drug, anchors.t > 0.3], ["cell", "CELL LINE · " + p.cell_name + (p.cell_type ? " · " + p.cell_type : ""), anchors.cell, anchors.t > 1.2], ["net", "NETWORK · " + (p.arch && p.arch.graph ? "graph + FNN" : "FNN"), anchors.net, anchors.t > 4.3]];
          fixed.forEach(([id, text, a, on]) => { seen.add(id); const n = tag(id, "fx"); if (n.textContent !== text) n.textContent = text; n.style.opacity = on ? 1 : 0; n.style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -100%)`; });
          pool.forEach((n, id) => { if (!seen.has(id)) n.style.opacity = 0; });
        },
      });
      if (!think) { node.remove(); onDone && onDone(); return; }
      think.play();
      btn.onclick = () => { if (!finished) think.skip(); else { pool.forEach((n) => n.remove()); pool.clear(); think.play(); } };
    },
  };
}

// ---------------------------------------------------------------- SHAP for this one prediction
const BLOCK_NAME = { CHEM: "drug structure", DG: "drug targets", EXP: "gene expression", MUT: "mutations", CNV: "copy number", MOL: "drug molecule" };
const pwName = (n) => n.replace(/^PID_/, "").replace(/_PATHWAY$/, "").replace(/_/g, " ");
function whyBox(p) {
  const e = p.pair_shap, f = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(3);
  const max = Math.max(...e.pathways.map((r) => Math.abs(r.v)), 1e-9);
  const rows = e.pathways.map((r) => {
    const w = (50 * Math.abs(r.v)) / max;
    const parts = Object.entries(r.parts).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([b, v]) => `${BLOCK_NAME[b] || b} ${f(v)}`).join(", ");
    return el("div", { class: "why-row", title: parts },
      el("span", { class: "why-name", text: pwName(r.name) }),
      el("span", { class: "why-track" }, el("i", { class: r.v >= 0 ? "pos" : "neg", style: r.v >= 0 ? { left: "50%", width: w + "%" } : { left: 50 - w + "%", width: w + "%" } })),
      el("span", { class: "why-val", text: f(r.v) }));
  });
  return el("section", { class: "sect" },
    el("h2", { text: "Why this prediction (SHAP)" }),
    el("p", { class: "sub", text: `SHAP values for ${p.drug} on ${p.cell_name}: how much each pathway moved this prediction away from the model's average, in ${p.unit.name}. Dark bars push towards sensitive, grey bars towards resistant. Point at a bar to see its gene expression, mutation, copy number and drug-target parts.` }),
    facts(e.blocks.map((b) => `${BLOCK_NAME[b.name] || b.name} ${f(b.v)}`)),
    el("div", { class: "why", role: "list", "aria-label": "Pathways that moved this prediction most" }, rows),
    el("p", { class: "note", style: { marginTop: "12px" }, text: `${e.method}; background: 100 measured pairs of this dataset. All features together moved the prediction by ${f(e.total)}.` }));
}

// ---------------------------------------------------------------- baseline against the enhanced model, same pair
const SHORT = { base_ic50: "Baseline", base_aac: "Baseline", b_ic50: "Enhanced", b_aac: "Enhanced" };
const num = (v) => { const x = parseFloat(String(v).replace("−", "-")); return Number.isFinite(x) ? x : null; };
async function compare(p, box) {
  const all = await get("/models").catch(() => []);
  const me = all.find((m) => m.id === p.model);
  const other = me && me.pick && all.find((m) => m.pick && m.pick_key === me.partner);
  if (!other) return;
  let q;
  try { q = await post("/predict", { model: other.id, drug: p.drug, cell: p.cell, keep: false }); }
  catch (e) { box.append(el("section", { class: "sect" }, el("h2", { text: `${SHORT[me.pick_key]} against ${SHORT[other.pick_key]}` }), note(`${SHORT[other.pick_key]} cannot score this pair: ${e.message}`))); return; }
  const mineBase = me.pick_key.startsWith("base");
  const base = mineBase ? [p, me] : [q, other], enh = mineBase ? [q, other] : [p, me];
  const u = p.unit.name, f3 = (v) => (v === null || v === undefined ? "–" : v.toFixed(3));
  const range = (x) => (x.interval ? `${x.interval.lo.toFixed(2)} to ${x.interval.hi.toFixed(2)} (width ${(x.interval.hi - x.interval.lo).toFixed(2)})` : "–");
  const rows = [
    ["Prediction (" + u + ")", f3(base[0].pred), f3(enh[0].pred)],
    ["Call", base[0].label, enh[0].label],
    ["90 % range", range(base[0]), range(enh[0])],
    ["Measured in the lab", f3(base[0].measured), f3(enh[0].measured)],
    ["Honest error (held-out)", String(base[0].error), String(enh[0].error)],
    ["Rank among screened cell lines", `${base[0].pct.toFixed(0)} %`, `${enh[0].pct.toFixed(0)} %`]];
  const eb = num(base[0].error), ee = num(enh[0].error);
  const nb = SHORT[base[1].pick_key], ne = SHORT[enh[1].pick_key];
  const lines = [];
  if (eb !== null && ee !== null) lines.push(ee < eb ? `${ne} was closer to the measured value for this pair on held-out data (error ${ee.toFixed(3)} against ${eb.toFixed(3)}).`
    : ee > eb ? `${nb} was closer to the measured value for this pair on held-out data (error ${eb.toFixed(3)} against ${ee.toFixed(3)}).` : "Both were equally close to the measured value on held-out data.");
  if (base[0].interval && enh[0].interval) { const wb = base[0].interval.hi - base[0].interval.lo, we = enh[0].interval.hi - enh[0].interval.lo;
    lines.push(we < wb ? `${ne} is more certain: its 90 % range is ${((1 - we / wb) * 100).toFixed(0)} % narrower.` : we > wb ? `${nb} is more certain: its 90 % range is ${((1 - wb / we) * 100).toFixed(0)} % narrower.` : "Both 90 % ranges are equally wide."); }
  if (base[0].label !== enh[0].label) lines.push(`They disagree on the call: ${nb} says ${base[0].label.toLowerCase()}, ${ne} says ${enh[0].label.toLowerCase()}.`);
  box.append(el("section", { class: "sect" },
    el("h2", { text: `${nb} against ${ne} for this pair` }),
    el("p", { class: "sub", text: `The same drug and cell line, predicted by both models (${u}). One pair is an example; the Results page compares the models over every held-out pair.` }),
    table({ columns: [{ key: "w", label: "", fmt: "text" }, { key: "b", label: nb, fmt: "text" }, { key: "e", label: ne, fmt: "text" }], rows }),
    lines.length ? el("p", { class: "note strong", style: { marginTop: "12px" }, text: lines.join(" ") }) : null));
}
