// Sensitivity map: one drug against every cell line in a model's dataset, predicted in one batch and ranked.
import { get, qs } from "./api.js";
import { el, clear, msg, spinner, combo, select, field, facts, note, tip, esc } from "./ui.js";
import { decode } from "./fx.js";

let alive = false;
const S = { model: null, drug: null, tissue: null };

export async function mount(root, r, app) {
  alive = true;
  root.className = "page page-enter";
  const wrap = el("div", { class: "wrap" }); root.append(wrap);
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "Sensitivity map" }),
    el("p", { class: "lede", text: "One drug against every cancer cell line in the model's dataset, predicted in one batch and ranked from most sensitive to most resistant." })));
  const body = el("div"); wrap.append(body);
  body.append(spinner("Loading the trained models"));
  let all;
  try { all = await get("/models"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
  if (!alive) return;
  const admin = document.documentElement.dataset.admin === "on";
  const picks = all.filter((m) => m.pick).sort((a, b) => a.pick_order - b.pick_order);
  const models = admin ? picks.concat(all.filter((m) => !m.pick)) : picks;
  if (!models.length) { clear(body).append(msg("No trained model yet. Copy the release models into the models folder, then open this page again.", "plain")); return; }
  const want = r.query.get("model");
  S.model = models.find((m) => m.id === want) ? want : (models.find((m) => m.pick_key === "b_aac") || models[0]).id;
  const ctl = el("div", { class: "map-ctl" }), out = el("div");
  const sel = select(models.map((m) => ({ key: m.id, label: m.pick ? m.pick_label : `${m.role || m.tag} ${m.short || ""}` })), S.model, (id) => { S.model = id; loadOptions(); });
  clear(body).append(el("section", { class: "sect", style: { marginTop: 0 } }, ctl), out);

  async function loadOptions() {
    clear(ctl).append(field("Trained model", sel), spinner("Preparing the dataset"));
    let o;
    try { o = await get("/predict/options?" + qs({ model: S.model })); } catch (e) { clear(ctl).append(field("Trained model", sel), msg(e.message, "warn")); return; }
    if (!alive) return;
    const pick = r.query.get("drug");
    S.drug = o.drugs.find((d) => d.id === (S.drug || pick)) ? (S.drug || pick) : o.drugs[0].id;
    const dc = combo({ items: o.drugs, value: S.drug, label: "Drug", noun: "drugs", placeholder: "Name or target, for example Lapatinib, EGFR…", onChange: (id) => { S.drug = id; draw(); } });
    clear(ctl).append(el("div", { class: "predict-grid" }, field("Trained model", sel), el("div", { class: "field" }, el("span", { class: "label", text: "Drug" }), dc)));
    draw();
  }

  async function draw() {
    clear(out).append(el("section", { class: "sect" }, spinner("Predicting every cell line")));
    let d;
    try { d = await get("/predict/map?" + qs({ model: S.model, drug: S.drug })); } catch (e) { clear(out).append(el("section", { class: "sect" }, msg(e.message, "warn"))); return; }
    if (!alive || d.drug !== S.drug) return;
    const rows = d.rows, u = d.unit.name, n = rows.length;
    const lo = Math.min(...rows.map((x) => x.pred)), hi = Math.max(...rows.map((x) => x.pred));
    const tissues = Object.entries(rows.reduce((a, x) => { a[x.tissue] = (a[x.tissue] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
    if (S.tissue && !tissues.find((t) => t[0] === S.tissue)) S.tissue = null;
    // ---- the skyline: one bar per cell line, sorted
    const NS = "http://www.w3.org/2000/svg", W = 1100, H = 260, pad = 6, bw = (W - pad * 2) / n;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H + 24}`); svg.setAttribute("class", "sky"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${n} cell lines ranked by predicted ${u} for ${S.drug}`);
    const bars = rows.map((x, i) => {
      const h = 10 + ((x.pred - lo) / Math.max(1e-9, hi - lo)) * (H - 20);
      const r = document.createElementNS(NS, "rect");
      const at = { x: pad + i * bw, y: H - h, width: Math.max(1, bw - (bw > 3 ? 1 : 0)), height: h, rx: bw > 4 ? 1.5 : 0, class: "sk" };
      Object.entries(at).forEach(([a, v]) => r.setAttribute(a, v));
      r.style.setProperty("--d", (i / n) * 0.9 + "s");
      r.addEventListener("pointermove", (e) => tip.show(`<b>${esc(x.name)}</b>${x.type ? " · " + esc(x.type) : ""}<br>${esc(x.tissue)}<br>predicted ${x.pred.toFixed(3)} ${esc(u)}` + (x.measured !== null ? `<br>measured ${x.measured.toFixed(3)}` : "") + `<br>rank ${i + 1} of ${n}`, e.clientX, e.clientY));
      r.addEventListener("pointerleave", () => tip.hide());
      r.addEventListener("click", () => { location.hash = "#/predict?" + qs({ model: S.model, drug: S.drug, cell: x.cell, go: 1 }); });
      svg.append(r);
      if (x.measured !== null) { const c = document.createElementNS(NS, "circle"); const mh = 10 + ((Math.max(lo, Math.min(hi, x.measured)) - lo) / Math.max(1e-9, hi - lo)) * (H - 20);
        Object.entries({ cx: pad + i * bw + bw / 2, cy: H - mh, r: Math.max(1.4, Math.min(3, bw / 2)), class: "meas" }).forEach(([a, v]) => c.setAttribute(a, v)); svg.append(c); }
      return { r, x };
    });
    const t1 = document.createElementNS(NS, "text"); Object.entries({ x: pad, y: H + 18, class: "tk" }).forEach(([a, v]) => t1.setAttribute(a, v)); t1.textContent = "← most sensitive"; svg.append(t1);
    const t2 = document.createElementNS(NS, "text"); Object.entries({ x: W - pad, y: H + 18, class: "tk", "text-anchor": "end" }).forEach(([a, v]) => t2.setAttribute(a, v)); t2.textContent = "most resistant →"; svg.append(t2);
    const paintTissue = () => { bars.forEach(({ r, x }) => r.classList.toggle("dim", !!S.tissue && x.tissue !== S.tissue)); [...chips.children].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === (S.tissue || "")))); };
    const chips = el("div", { class: "chips" },
      el("button", { type: "button", class: "chip", "data-t": "", text: `All tissues (${n})`, onclick: () => { S.tissue = null; paintTissue(); } }),
      tissues.slice(0, 18).map(([t, c]) => el("button", { type: "button", class: "chip", "data-t": t, text: `${t} (${c})`, onclick: () => { S.tissue = S.tissue === t ? null : t; paintTissue(); } })));
    // ---- by tissue: median prediction
    const med = (a) => { const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const byT = tissues.filter(([, c]) => c >= 3).map(([t]) => [t, med(rows.filter((x) => x.tissue === t).map((x) => x.pred)), rows.filter((x) => x.tissue === t).length]).sort((a, b) => b[1] - a[1]);
    const tmax = Math.max(...byT.map((x) => x[1])), tmin = Math.min(...byT.map((x) => x[1]));
    const tissueList = el("div", { class: "tis" }, byT.map(([t, v, c]) => el("button", { type: "button", class: "tis-row", onclick: () => { S.tissue = S.tissue === t ? null : t; paintTissue(); } },
      el("span", { class: "tis-n", text: t }), el("i", null, el("em", { style: { width: (8 + 92 * ((v - tmin) / Math.max(1e-9, tmax - tmin))) + "%" } })), el("b", { text: v.toFixed(3) }), el("small", { text: `${c} lines` }))));
    const list = (title, xs) => el("div", { class: "fig" }, el("h4", { text: title }), el("ol", { class: "rank" }, xs.map((x) => el("li", null,
      el("a", { href: "#/predict?" + qs({ model: S.model, drug: S.drug, cell: x.cell, go: 1 }), text: x.name }), el("span", { text: x.tissue }), el("b", { text: x.pred.toFixed(3) })))));
    const heading = el("h2");
    clear(out).append(
      el("section", { class: "sect" }, heading,
        el("p", { class: "sub", text: `Bars: predicted ${u}, higher means more sensitive. Dots: measured in the lab, where the pair was screened. Click a bar to open that prediction.` }),
        chips, el("div", { class: "sky-wrap" }, svg),
        d.agree ? note(`Where the pair was measured (${d.agree.n} cell lines), the predictions agree with the lab: Pearson ${d.agree.pcc.toFixed(2)}, Spearman ${d.agree.spearman.toFixed(2)}.` + (d.q ? ` Each prediction's 90 % range is ±${d.q.toFixed(2)} ${u}.` : "")) : (d.q ? note(`Each prediction's 90 % range is ±${d.q.toFixed(2)} ${u}.`) : null)),
      el("section", { class: "sect" }, el("h2", { text: "By tissue" }), el("p", { class: "sub", text: "Median predicted response of each tissue with at least 3 cell lines. Click a tissue to highlight its bars." }), tissueList),
      el("section", { class: "sect" }, el("div", { class: "grid2" }, list("Most sensitive", rows.slice(0, 10)), list("Most resistant", rows.slice(-10).reverse()))),
      el("p", { class: "note", text: "Research use only. Predictions are for cell lines in the laboratory and are not medical advice." }));
    decode(heading, `${S.drug} across ${n} cell lines`, 600);
    paintTissue();
    requestAnimationFrame(() => svg.classList.add("in"));
  }
  loadOptions();
}
export function unmount() { alive = false; }
