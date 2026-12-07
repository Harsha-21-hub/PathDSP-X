// Charts drawn as plain SVG. Colours come from the CSS variables in app.css, so they follow the light / dark theme.
import { el, tip, esc } from "./ui.js";

const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs, ...kids) {
  const n = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
export const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
export const BLOCK_COLOR = { CHEM: SERIES[0], DG: SERIES[1], EXP: SERIES[2], MUT: SERIES[3], CNV: SERIES[4], MOL: "var(--ink-3)" };

function ticks(lo, hi, n = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}
const nice = (v) => nice0(v).replace("-", "−");
const nice0 = (v) => { const a = Math.abs(v); return a === 0 ? "0" : a >= 1000 ? Math.round(v).toLocaleString("en-US") : a >= 10 ? v.toFixed(0) : a >= 1 ? v.toFixed(1).replace(/\.0$/, "") : a >= 0.1 ? v.toFixed(2).replace(/0$/, "") : v.toFixed(3).replace(/0+$/, ""); };
const lin = (d0, d1, r0, r1) => (v) => r0 + (d1 === d0 ? 0.5 : (v - d0) / (d1 - d0)) * (r1 - r0);
const ext = (arr) => { let lo = Infinity, hi = -Infinity; for (const v of arr) if (v !== null && isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
const pad = ([lo, hi], f = 0.06) => { const d = (hi - lo) || Math.abs(hi) || 1; return [lo - d * f, hi + d * f]; };

// draws into a host and redraws when its width changes
function responsive(height, draw) {
  const host = el("div", { class: "chart-host" });
  let w = 0;
  const paint = () => { const nw = Math.max(260, Math.round(host.clientWidth || 600)); if (nw === w) return; w = nw; host.replaceChildren(draw(w, typeof height === "function" ? height(w) : height)); };
  new ResizeObserver(paint).observe(host);
  requestAnimationFrame(paint);
  return host;
}
function frame(w, h, m, label) {
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: "img", "aria-label": label });
  return { svg, x0: m.l, x1: w - m.r, y0: h - m.b, y1: m.t };
}
function axisX(f, sc, tk, title, fmtTick = nice) {
  const g = s("g", { class: "ax" }, s("line", { x1: f.x0, x2: f.x1, y1: f.y0, y2: f.y0 }));
  tk.forEach((t) => g.append(s("line", { x1: sc(t), x2: sc(t), y1: f.y0, y2: f.y0 + 4 }), s("text", { x: sc(t), y: f.y0 + 16, "text-anchor": "middle" }, fmtTick(t))));
  if (title) g.append(s("text", { x: (f.x0 + f.x1) / 2, y: f.y0 + 34, "text-anchor": "middle" }, title));
  return g;
}
function axisY(f, sc, tk, title, grid = true) {
  const g = s("g", { class: "ax" });
  if (grid) g.append(s("g", { class: "grid" }, tk.map((t) => s("line", { x1: f.x0, x2: f.x1, y1: sc(t), y2: sc(t) }))));
  const step = tk.length > 1 ? Math.abs(tk[1] - tk[0]) : 0, dec = step ? Math.min(5, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))) : -1;
  tk.forEach((t) => g.append(s("text", { x: f.x0 - 8, y: sc(t) + 3.5, "text-anchor": "end" }, dec < 0 || Math.abs(t) >= 1000 ? nice(t) : t.toFixed(dec).replace("-", "−"))));
  if (title) g.append(s("text", { x: 12, y: (f.y0 + f.y1) / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${(f.y0 + f.y1) / 2})` }, title));
  return g;
}
function hover(node, html) {
  node.addEventListener("pointermove", (e) => tip.show(typeof html === "function" ? html(e) : html, e.clientX, e.clientY));
  node.addEventListener("pointerleave", () => tip.hide());
}
export function legend(items) {
  return el("div", { class: "legend" }, items.map((i) => el("span", null, el("i", { class: i.dot ? "dot" : "", style: { background: i.color } }), i.label)));
}

// ---------------------------------------------------------------- strip: one drug over all its cell lines
export function strip({ values, cells, pred, measured, unit, interval }) {
  return el("div", null,
    legend([{ color: "var(--accent)", label: "this prediction" }, ...(measured !== null && measured !== undefined ? [{ color: "var(--ink)", label: "measured" }] : []),
      ...(interval ? [{ color: "var(--accent-wash)", label: "90 % range" }] : []), { color: "var(--ink-3)", label: "each screened cell line", dot: true }]),
    responsive(170, (w, h) => {
      const f = frame(w, h, { l: 14, r: 14, t: 10, b: 42 }, `Measured ${unit} of every cell line screened with this drug`);
      const all = values.concat([pred], measured !== null && measured !== undefined ? [measured] : [], interval ? [Math.max(interval.lo, Math.min(...values) - 1), Math.min(interval.hi, Math.max(...values) + 1)] : []);
      const [lo, hi] = pad(ext(all), 0.04), x = lin(lo, hi, f.x0, f.x1);
      const mid = (f.y0 + f.y1) / 2, amp = (f.y0 - f.y1) / 2 - 12;
      if (interval) f.svg.append(s("rect", { x: x(Math.max(lo, interval.lo)), y: f.y1, width: Math.max(0, x(Math.min(hi, interval.hi)) - x(Math.max(lo, interval.lo))), height: f.y0 - f.y1, fill: "var(--accent-wash)", rx: 6 }));
      f.svg.append(axisX(f, x, ticks(lo, hi, Math.max(4, Math.round(w / 110))), `${unit}   (left: resistant, right: sensitive)`));
      let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const g = s("g");
      values.forEach((v, i) => { const c = s("circle", { cx: x(v), cy: mid + (rnd() * 2 - 1) * amp, r: 3.4, fill: "var(--ink-3)", "fill-opacity": 0.55 }); hover(c, `<b>${esc(cells[i])}</b><br>${v.toFixed(3)}`); g.append(c); });
      f.svg.append(g);
      if (measured !== null && measured !== undefined) { const l = s("line", { x1: x(measured), x2: x(measured), y1: f.y1, y2: f.y0, stroke: "var(--ink)", "stroke-width": 2.5 }); hover(l, `<b>Measured</b><br>${measured.toFixed(3)}`); f.svg.append(l); }
      const p = s("line", { x1: x(pred), x2: x(pred), y1: f.y1, y2: f.y0, stroke: "var(--accent)", "stroke-width": 2.5 }); hover(p, `<b>Prediction</b><br>${pred.toFixed(3)}`); f.svg.append(p);
      return f.svg;
    }));
}

// ---------------------------------------------------------------- predicted vs measured, binned
export function density({ lo, hi, w: bw, cells }, unit) {
  return responsive((w) => Math.min(400, Math.max(280, w * 0.78)), (w, h) => {
    const f = frame(w, h, { l: 50, r: 12, t: 10, b: 42 }, `Predicted against measured ${unit} for the held-out pairs`);
    const x = lin(lo, hi, f.x0, f.x1), y = lin(lo, hi, f.y0, f.y1), tk = ticks(lo, hi, 5);
    f.svg.append(axisY(f, y, tk, `predicted ${unit}`), axisX(f, x, tk, `measured ${unit}`));
    f.svg.append(s("line", { x1: x(lo), y1: y(lo), x2: x(hi), y2: y(hi), stroke: "var(--accent)", "stroke-width": 1.3, "stroke-dasharray": "5 4" }));
    const max = Math.max(...cells.map((c) => c[2])), rmax = Math.max(1.6, Math.abs(x(lo + bw) - x(lo)) * 0.62);
    const g = s("g", { fill: "var(--ink)" });
    for (const [mx, my, n] of cells) g.append(s("circle", { cx: x(mx), cy: y(my), r: Math.max(0.9, rmax * Math.sqrt(n / max)), "fill-opacity": 0.35 + 0.6 * Math.log(1 + n) / Math.log(1 + max) }));
    hover(f.svg, (e) => { const r = f.svg.getBoundingClientRect(), sx = w / r.width; const mx = lo + ((e.clientX - r.left) * sx - f.x0) / (f.x1 - f.x0) * (hi - lo), my = lo + (f.y0 - (e.clientY - r.top) * sx) / (f.y0 - f.y1) * (hi - lo);
      let best = null, bd = 1e9; for (const c of cells) { const d = (c[0] - mx) ** 2 + (c[1] - my) ** 2; if (d < bd) { bd = d; best = c; } }
      return best && bd < (bw * 2) ** 2 ? `measured ${best[0].toFixed(2)}, predicted ${best[1].toFixed(2)}<br><b>${best[2].toLocaleString("en-US")} pairs</b>` : "Dot size shows the number of pairs"; });
    f.svg.append(g);
    return f.svg;
  });
}

// ---------------------------------------------------------------- lines: loss curves, live curve, few-shot
export function lines({ series, thin = [], xTitle, yTitle, logX = false, xInt = true, label, height = 300 }) {
  const body = responsive(height, (w, h) => {
    const f = frame(w, h, { l: 52, r: 14, t: 10, b: 42 }, label);
    const xs = [], ys = [];
    for (const sr of series.concat(thin)) { for (const v of sr.x) xs.push(logX ? Math.log10(Math.max(1, v)) : v); for (const v of sr.y) ys.push(v); }
    const [x0, x1] = ext(xs), [y0, y1] = pad(ext(ys), 0.07);
    const tx = (v) => (logX ? Math.log10(Math.max(1, v)) : v);
    const x = lin(x0, x1, f.x0, f.x1), y = lin(y0, y1, f.y0, f.y1);
    const xt = logX ? [...new Set(series.flatMap((sr) => sr.x))].sort((a, b) => a - b) : ticks(x0, x1, Math.max(3, Math.round(w / 120))).filter((t) => !xInt || Number.isInteger(t));
    f.svg.append(axisY(f, y, ticks(y0, y1, 5), yTitle));
    const gx = s("g", { class: "ax" }, s("line", { x1: f.x0, x2: f.x1, y1: f.y0, y2: f.y0 }));
    xt.forEach((t) => gx.append(s("text", { x: x(tx(t)), y: f.y0 + 16, "text-anchor": "middle" }, logX && t <= 1 ? "0" : nice(t))));
    gx.append(s("text", { x: (f.x0 + f.x1) / 2, y: f.y0 + 34, "text-anchor": "middle" }, xTitle));
    f.svg.append(gx);
    const path = (sr) => sr.x.map((v, i) => (sr.y[i] === null ? "" : `${i && sr.y[i - 1] !== null ? "L" : "M"}${x(tx(v)).toFixed(1)} ${y(sr.y[i]).toFixed(1)}`)).join("");
    const gt = s("g", { fill: "none", stroke: "var(--ink-3)", "stroke-width": 0.8, "stroke-opacity": 0.42 });
    thin.forEach((sr) => gt.append(s("path", { d: path(sr) })));
    f.svg.append(gt);
    series.forEach((sr) => {
      f.svg.append(s("path", { d: path(sr), fill: "none", stroke: sr.color, "stroke-width": 2, "stroke-linejoin": "round" }));
      if (sr.points) sr.x.forEach((v, i) => { if (sr.y[i] === null) return; const c = s("circle", { cx: x(tx(v)), cy: y(sr.y[i]), r: 4, fill: sr.color, stroke: "var(--bg)", "stroke-width": 2 }); hover(c, `<b>${esc(sr.name)}</b><br>${logX && v <= 1 ? "no measured pairs" : nice(v) + " " + (sr.unitX || "")}: ${sr.y[i].toFixed(3)}`); f.svg.append(c); });
    });
    if (!series.some((sr) => sr.points) && series.length) {
      const rule = s("line", { y1: f.y1, y2: f.y0, stroke: "var(--line-2)", "stroke-width": 1, visibility: "hidden" });
      f.svg.append(rule);
      const hit = s("rect", { x: f.x0, y: f.y1, width: f.x1 - f.x0, height: f.y0 - f.y1, fill: "transparent" });
      hover(hit, (e) => { const r = f.svg.getBoundingClientRect(); const vx = x0 + ((e.clientX - r.left) * (w / r.width) - f.x0) / (f.x1 - f.x0) * (x1 - x0);
        const ref = series[0]; let bi = 0, bd = 1e18; ref.x.forEach((v, i) => { const d = Math.abs(v - vx); if (d < bd) { bd = d; bi = i; } });
        rule.setAttribute("x1", x(ref.x[bi])); rule.setAttribute("x2", x(ref.x[bi])); rule.setAttribute("visibility", "visible");
        return `<b>${xTitle.split(" ")[0]} ${ref.x[bi]}</b><br>` + series.map((sr) => { const j = sr.x.indexOf(ref.x[bi]); return j < 0 || sr.y[j] === null ? "" : `${esc(sr.name)} ${sr.y[j].toFixed(4)}`; }).filter(Boolean).join("<br>"); });
      hit.addEventListener("pointerleave", () => rule.setAttribute("visibility", "hidden"));
      f.svg.append(hit);
    }
    return f.svg;
  });
  return el("div", null, legend(series.map((sr) => ({ color: sr.color, label: sr.name })).concat(thin.length ? [{ color: "var(--ink-3)", label: "each model's validation loss" }] : [])), body);
}

// ---------------------------------------------------------------- dots: one value per fold model, with the mean
export function dots({ items, mean, yTitle, label }) {
  return responsive(220, (w, h) => {
    const f = frame(w, h, { l: 52, r: 14, t: 12, b: 34 }, label);
    const [y0, y1] = pad(ext(items.map((i) => i.v).concat([mean])), 0.12);
    const x = lin(-0.6, items.length - 0.4, f.x0, f.x1), y = lin(y0, y1, f.y0, f.y1);
    f.svg.append(axisY(f, y, ticks(y0, y1, 4), yTitle), s("g", { class: "ax" }, s("line", { x1: f.x0, x2: f.x1, y1: f.y0, y2: f.y0 }), s("text", { x: (f.x0 + f.x1) / 2, y: f.y0 + 22, "text-anchor": "middle" }, `${items.length} fold models, in training order`)));
    f.svg.append(s("line", { x1: f.x0, x2: f.x1, y1: y(mean), y2: y(mean), stroke: "var(--accent)", "stroke-width": 1.4, "stroke-dasharray": "5 4" }),
      s("text", { x: f.x1, y: y(mean) - 6, "text-anchor": "end", class: "lab" }, `mean ${mean.toFixed(4)}`));
    const r = items.length > 120 ? 2.2 : 4;
    items.forEach((it, i) => { const c = s("circle", { cx: x(i), cy: y(it.v), r, fill: "var(--ink)", stroke: "var(--bg)", "stroke-width": items.length > 120 ? 0 : 2 }); hover(c, `<b>${esc(it.label)}</b><br>${it.tip}`); f.svg.append(c); });
    return f.svg;
  });
}

// ---------------------------------------------------------------- horizontal bars (single or stacked)
export function bars({ rows, keys = null, colors = null, rule = null, ruleLabel = "", xTitle = "", label, unitFmt = (v) => v.toFixed(4) }) {
  const stacked = !!keys;
  const total = (r) => (stacked ? keys.reduce((a, k) => a + (r.parts[k] || 0), 0) : r.v);
  const body = responsive(Math.max(120, rows.length * 24 + 46), (w, h) => {
    const longest = Math.max(...rows.map((r) => r.name.length));
    const left = Math.min(w * 0.46, Math.max(70, longest * 6.4 + 14));
    const f = frame(w, h, { l: left, r: 58, t: 6, b: 34 }, label);
    const max = Math.max(...rows.map(total), rule || 0) || 1;
    const x = lin(0, max, f.x0, f.x1), bh = 14, step = (f.y0 - f.y1) / rows.length;
    f.svg.append(axisX(f, x, ticks(0, max, Math.max(3, Math.round((f.x1 - f.x0) / 90))), xTitle));
    rows.forEach((r, i) => {
      const cy = f.y1 + step * (i + 0.5);
      f.svg.append(s("text", { x: f.x0 - 8, y: cy + 4, "text-anchor": "end", class: "lab" }, r.name.length > 44 ? r.name.slice(0, 42) + "…" : r.name));
      if (stacked) {
        let acc = 0;
        keys.forEach((k, ki) => { const v = r.parts[k] || 0; if (v <= 0) return; const x0 = x(acc), x1 = x(acc + v); acc += v;
          const rect = s("rect", { x: x0 + (ki ? 1 : 0), y: cy - bh / 2, width: Math.max(0.5, x1 - x0 - (ki ? 1 : 0)), height: bh, fill: colors[k], rx: 2 }); hover(rect, `<b>${esc(r.name)}</b><br>${k}: ${unitFmt(v)}`); f.svg.append(rect); });
      } else {
        const rect = s("rect", { x: f.x0, y: cy - bh / 2, width: Math.max(1, x(r.v) - f.x0), height: bh, fill: r.color || "var(--ink)", rx: 3 }); hover(rect, `<b>${esc(r.name)}</b><br>${unitFmt(r.v)}`); f.svg.append(rect);
      }
      f.svg.append(s("text", { x: x(total(r)) + 6, y: cy + 4 }, unitFmt(total(r))));
    });
    if (rule !== null) f.svg.append(s("line", { x1: x(rule), x2: x(rule), y1: f.y1, y2: f.y0, stroke: "var(--accent)", "stroke-width": 1.4, "stroke-dasharray": "5 4" }), s("text", { x: x(rule) + 5, y: f.y0 - 5 }, ruleLabel));
    return f.svg;
  });
  return el("div", null, stacked ? legend(keys.map((k) => ({ color: colors[k], label: k, dot: true }))) : null, body);
}

// ---------------------------------------------------------------- matrix: rows trained on, columns tested on
export function matrix({ G, names, digits = 3, higherBetter = true, label }) {
  return responsive((w) => Math.min(360, Math.max(230, w * 0.62)), (w, h) => {
    const f = frame(w, h, { l: 74, r: 8, t: 26, b: 30 }, label);
    const flat = G.flat().filter((v) => v !== null), lo = Math.min(...flat), hi = Math.max(...flat);
    const n = names.length, cw = (f.x1 - f.x0) / n, ch = (f.y0 - f.y1) / n;
    names.forEach((nm, i) => f.svg.append(s("text", { x: f.x0 + cw * (i + 0.5), y: f.y1 - 8, "text-anchor": "middle", class: "lab" }, nm), s("text", { x: f.x0 - 8, y: f.y1 + ch * (i + 0.5) + 4, "text-anchor": "end", class: "lab" }, nm)));
    f.svg.append(s("text", { x: (f.x0 + f.x1) / 2, y: h - 8, "text-anchor": "middle" }, "Rows: trained on. Columns: tested on."));
    G.forEach((row, i) => row.forEach((v, j) => {
      if (v === null) return;
      let t = hi === lo ? 1 : (v - lo) / (hi - lo); if (!higherBetter) t = 1 - t;
      const strong = t > 0.6;
      const r = s("rect", { x: f.x0 + cw * j + 2, y: f.y1 + ch * i + 2, width: cw - 4, height: ch - 4, rx: 6, fill: "var(--accent)", "fill-opacity": (0.06 + 0.86 * t).toFixed(3) });
      hover(r, `trained on <b>${names[i]}</b>, tested on <b>${names[j]}</b><br>${v.toFixed(4)}`);
      f.svg.append(r, s("text", { x: f.x0 + cw * (j + 0.5), y: f.y1 + ch * (i + 0.5) + 4, "text-anchor": "middle", "pointer-events": "none", style: `fill:${strong ? "var(--on-accent)" : "var(--ink)"};font-size:12px;font-weight:${i === j ? 700 : 500}` }, v.toFixed(digits)));
    }));
    return f.svg;
  });
}
