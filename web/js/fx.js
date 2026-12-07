// Small shared effects: text that decodes from random characters, and a soft wind sound made in the browser.
import { reduced } from "./ui.js";

const GLYPHS = "!<>-_\\/[]{}=+*^?#ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// Writes `text` into `node`, each character settling from random glyphs, left to right.
export function decode(node, text, ms = 700) {
  if (!node) return;
  text = String(text ?? "");
  if (node._decode) cancelAnimationFrame(node._decode);
  if (reduced() || !text) { node.textContent = text; return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), shown = Math.floor(k * text.length);
    let out = text.slice(0, shown);
    for (let i = shown; i < text.length; i++) out += text[i] === " " || text[i] === "\n" ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    node.textContent = out;
    if (k < 1) node._decode = requestAnimationFrame(step); else { node.textContent = text; node._decode = 0; }
  };
  node._decode = requestAnimationFrame(step);
}

// Decodes every [data-decode] inside root, one after another.
export function decodeAll(root, gap = 90) {
  [...root.querySelectorAll("[data-decode]")].forEach((n, i) => {
    const text = n.dataset.decode || n.textContent;
    n.dataset.decode = text;
    n.textContent = "";
    setTimeout(() => decode(n, text, 500 + text.length * 6), i * gap);
  });
}

// A quiet wind: brown noise through a slowly moving low-pass filter. Off until the visitor turns it on.
export function wind() {
  let ctx = null, gain = null, lfo = null, src = null, on = false;
  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520; lp.Q.value = 0.6;
    lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const depth = ctx.createGain(); depth.gain.value = 320;
    lfo.connect(depth).connect(lp.frequency);
    gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(lp).connect(gain).connect(ctx.destination);
    src.start(); lfo.start();
    return true;
  }
  return {
    get on() { return on; },
    toggle() {
      if (!ctx && !build()) return false;
      on = !on;
      if (ctx.state === "suspended") ctx.resume();
      gain.gain.setTargetAtTime(on ? 0.16 : 0, ctx.currentTime, 0.4);
      return on;
    },
    tick(level = 1) {                                   // a tiny glassy click, for hovers
      if (!on || !ctx) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = 1500 + Math.random() * 900;
      g.gain.setValueAtTime(0.025 * level, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
      o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.2);
    },
    destroy() { try { src && src.stop(); lfo && lfo.stop(); ctx && ctx.close(); } catch (e) { /* already closed */ } ctx = null; on = false; },
  };
}

// Numbers count up the first time they scroll into view (".band .v" and anything with [data-count]).
const counted = new WeakSet();
const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((list) => {
  list.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); run(e.target); } });
}, { threshold: 0.4 }) : null;
function run(node) {
  const text = node.dataset.countText || node.textContent;
  const m = text.match(/^([^0-9−\-]*)([−\-]?)([0-9][0-9,]*)(\.([0-9]+))?(.*)$/s);
  if (!m || reduced()) { node.textContent = text; return; }
  const sign = m[2] ? -1 : 1, whole = m[3], dec = m[5] ? m[5].length : 0, comma = whole.includes(",");
  const target = parseFloat(whole.replace(/,/g, "") + (dec ? "." + m[5] : "")), t0 = performance.now(), ms = 900;
  const fmt = (v) => { let s = v.toFixed(dec); if (comma) { const [i, f] = s.split("."); s = Number(i).toLocaleString("en-US") + (f ? "." + f : ""); } return m[1] + (sign < 0 ? m[2] : "") + s + m[6]; };
  const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); node.textContent = fmt(target * e); if (k < 1) requestAnimationFrame(step); else node.textContent = text; };
  requestAnimationFrame(step);
}
export function countUp(root) {
  if (!io) return;
  root.querySelectorAll(".band .v, [data-count]").forEach((n) => {
    if (counted.has(n)) return;
    counted.add(n);
    if (!/[0-9]/.test(n.textContent)) return;
    n.dataset.countText = n.textContent;
    io.observe(n);
  });
}

// An interactive correlation heatmap (−1 … 1): blue for negative, white at zero, ink for positive; values in the cells.
export function heatmap({ labels, m, n, digits = 2, size = 560, nLabel = null }) {
  const NS = "http://www.w3.org/2000/svg", k = labels.length, pad = Math.min(210, 30 + Math.max(...labels.map((l) => l.length)) * 6.4);
  const cell = (size - pad) / k, W = size + 80, H = size;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "heat"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Correlation matrix of ${k} variables`);
  const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([a, v]) => e.setAttribute(a, v)); if (text !== undefined) e.textContent = text; svg.append(e); return e; };
  const col = (v) => {
    if (v === null || !Number.isFinite(v)) return "var(--sunken)";
    const a = Math.min(1, Math.abs(v));
    return v >= 0 ? `color-mix(in oklch, var(--ink) ${Math.round(a * 88)}%, var(--surface))` : `color-mix(in oklch, oklch(0.55 0.13 250) ${Math.round(a * 90)}%, var(--surface))`;
  };
  labels.forEach((l, i) => {
    mk("text", { x: pad - 8, y: pad + cell * i + cell / 2 + 3.5, "text-anchor": "end", class: "hl" }, l);
    mk("text", { x: 0, y: 0, class: "hl", transform: `translate(${pad + cell * i + cell / 2 + 3.5},${pad - 8}) rotate(-50)` }, l);
  });
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    const v = m[i][j], g = document.createElementNS(NS, "g");
    const r = document.createElementNS(NS, "rect");
    Object.entries({ x: pad + cell * j + 1, y: pad + cell * i + 1, width: cell - 2, height: cell - 2, rx: 2, fill: col(v), class: "hc" }).forEach(([a, b]) => r.setAttribute(a, b));
    const tipTxt = `<b>${labels[i]}</b> × <b>${labels[j]}</b><br>r = ${v === null ? "–" : v.toFixed(3)}` + (n && Array.isArray(n) ? `<br>n = ${Number(n[i][j]).toLocaleString("en-US")} pairs` : "");
    r.addEventListener("pointermove", (e) => import("./ui.js").then((u) => u.tip.show(tipTxt, e.clientX, e.clientY)));
    r.addEventListener("pointerleave", () => import("./ui.js").then((u) => u.tip.hide()));
    g.append(r);
    if (cell > 22 && v !== null) {
      const t = document.createElementNS(NS, "text");
      Object.entries({ x: pad + cell * j + cell / 2, y: pad + cell * i + cell / 2 + 3.5, "text-anchor": "middle", class: "hv" + (Math.abs(v) > 0.55 ? " inv" : "") }).forEach(([a, b]) => t.setAttribute(a, b));
      t.textContent = (Math.round(v * 10 ** digits) / 10 ** digits + 0).toFixed(digits);
      g.append(t);
    }
    svg.append(g);
  }
  return svg;
}
