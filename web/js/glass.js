// Real liquid glass for the dashboard and the top bars (6 Dec).
// A plain CSS blur only smears what is behind; real glass bends it. Each glass surface gets an SVG filter made for its own
// size and corner radius: a displacement map that pushes the backdrop inwards near the edges (a curved rim, like a thick
// pane), with the red, green and blue channels bent by slightly different amounts (the faint colour fringe of real glass).
// Chromium browsers (Chrome, Edge, Brave) can run an SVG filter on the backdrop; other browsers keep the frosted blur.

const KINDS = [                                    // [selector, kind] - first match wins
  [".w-nav, .panel-head", "bar"],
  [".tab-pill", "pill"],
  ["dialog.dlg, .panel .combo-pop, .pal-card", "sheet"],
  [".w-tl, .w-tr, .w-cap", "card"],                 // (7 Dec) the world's name, project title and scene caption: the same glass as the Train cards
  [".panel .fig, .panel .tbl-wrap:not(.fig .tbl-wrap), .panel .model-card, .panel .verdict, .panel .sky-wrap, .panel .heat-wrap, .panel .profile, .panel ol.hist", "card"],
  [".panel .input, dialog.dlg .input", "field"],
  [".panel-btn, .panel .btn:not(.quiet), .panel .seg, .panel .chip, .panel-admin, dialog.dlg .btn:not(.quiet):not(.ghost)", "button"],
];
const SEL = KINDS.map((k) => k[0]).join(", ");
const LOOK = {                                     // displacement scale (px), bevel width as a share of the short side, its cap (px)
  bar: { s: 18, rim: 0.22, cap: 10 },             /* bars carry text: a thin bent edge only, no copies of what is behind */
  sheet: { s: 90, rim: 0.26, cap: 44 },
  card: { s: 90, rim: 0.28, cap: 44 },
  button: { s: 64, rim: 0.5, cap: 22 },
  field: { s: 34, rim: 0.34, cap: 14 },             /* long thin text fields: a gentle bend, so text stays clean */
  pill: { s: 22, rim: 0.5, cap: 14 },               /* the selection pill in the top bars */
};
const root = document.documentElement;
const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
const REAL = brands.some((b) => /Chromium|Google Chrome|Microsoft Edge|Brave|Opera/i.test(b.brand))
  && !matchMedia("(prefers-reduced-transparency: reduce)").matches;
root.dataset.glass = REAL ? "real" : "soft";

const NS = "http://www.w3.org/2000/svg";
let defs = null;
const made = new Map();                            // filter id -> how many surfaces use it (unused filters are removed at once)
const used = new WeakMap();                        // surface -> its filter id

function host() {
  if (defs) return defs;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  defs = document.createElementNS(NS, "defs"); svg.append(defs); document.body.append(svg);
  return defs;
}

// the displacement map of a rounded rectangle: red = sideways push, green = up/down push, 128 = none
function mapURL(w, h, r, rim) {
  const k = Math.min(1, 384 / Math.max(w, h));    // a small map is enough: the push changes smoothly
  const W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
  const R = r * k, B = Math.max(2, rim * k), hx = W / 2, hy = H / 2;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), img = x.createImageData(W, H), d = img.data;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const px = i + 0.5 - hx, py = j + 0.5 - hy;
      const qx = Math.abs(px) - (hx - R), qy = Math.abs(py) - (hy - R);
      let nx = 0, ny = 0, dist;                    // dist: how far inside the edge, normal: pointing out
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; dist = R - l; nx = (qx / l) * Math.sign(px); ny = (qy / l) * Math.sign(py); }
      else if (qx > qy) { dist = R - qx; nx = Math.sign(px); }
      else { dist = R - qy; ny = Math.sign(py); }
      const t = Math.min(1, Math.max(0, dist / B));
      const m = dist < 0 ? 0 : Math.pow(1 - t, 1.6);   // a thick, rounded bevel: strongest at the rim, fading into the clear middle
      const o = (j * W + i) * 4;
      d[o] = 128 - nx * m * 127; d[o + 1] = 128 - ny * m * 127; d[o + 2] = 128; d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

function filterFor(w, h, r, kind) {
  const L = LOOK[kind];
  w = Math.max(8, Math.round(w / 2) * 2); h = Math.max(8, Math.round(h / 2) * 2); r = Math.min(Math.round(r), Math.floor(Math.min(w, h) / 2));
  const key = `${kind}-${w}-${h}-${r}`;
  const id0 = "lg-" + key;
  if (made.has(id0)) return id0;
  const rim = Math.min(L.cap, Math.min(w, h) * L.rim), id = id0;
  const f = document.createElementNS(NS, "filter");
  for (const [a, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" })) f.setAttribute(a, v);
  const s = Math.min(L.s, Math.min(w, h) * 0.9);
  const img = `<feImage href="${mapURL(w, h, r, rim)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>`;
  // one clean bending pass (no colour split: it streaked over the busy 3-D world and tripled the graphics memory)
  f.innerHTML = img + `<feDisplacementMap in="SourceGraphic" in2="map" scale="${s.toFixed(1)}" xChannelSelector="R" yChannelSelector="G"/>`;
  host().append(f);
  made.set(id, 0);
  return id;
}
function use(n, id) {                              // count users, so a filter goes away with its last surface
  const old = used.get(n);
  if (old === id) return;
  if (old) release(old);
  if (id) { made.set(id, (made.get(id) || 0) + 1); used.set(n, id); } else used.delete(n);
}
function release(id) {
  const c = (made.get(id) || 1) - 1;
  if (c > 0) { made.set(id, c); return; }
  made.delete(id); const f = document.getElementById(id); if (f) f.remove();
}

const kindOf = (n) => { for (const [s, k] of KINDS) if (n.matches(s)) return k; return null; };
// (6 Dec) the bend maps are drawn a few at a time when the browser is idle, so opening a page never stutters
const queue = new Set();
let qt = 0;
const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 250 }) : (f) => setTimeout(f, 30);
function later(n) { if (n) queue.add(n); if (!qt && queue.size) qt = idle(drain); }
function drain(deadline) {
  qt = 0;
  for (const n of queue) {
    queue.delete(n); fit(n);
    if (deadline && deadline.timeRemaining && deadline.timeRemaining() < 4) break;
  }
  later();
}
const ro = REAL ? new ResizeObserver((list) => list.forEach((e) => later(e.target))) : null;

function fit(n) {
  if (!n.isConnected) { ro.unobserve(n); use(n, null); return; }
  const kind = n.dataset.lg; if (!kind) return;
  const w = n.offsetWidth, h = n.offsetHeight;
  if (w < 8 || h < 8) return;
  const cs = getComputedStyle(n);
  const r = parseFloat(cs.borderTopLeftRadius) || 0;
  const id = filterFor(w, h, r, kind);
  use(n, id);
  n.style.setProperty("--lg-f", `url(#${id})`);
}

function adopt(n) {
  if (n.dataset.lg) return;
  const kind = kindOf(n); if (!kind) return;
  n.dataset.lg = kind; n.classList.add("lg");
  if (REAL) { ro.observe(n); later(n); }
}

// the 3-D glass drop in the top bars (any browser with WebGL)
const LENS = ".w-nav, .panel-tabs";
const ink = (v) => () => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || "#222";
function lens(n) {
  if (n.dataset.lens) return;
  n.dataset.lens = "1";
  import("./glasslens.js").then(({ makeLens }) => {
    if (n.classList.contains("w-nav")) makeLens(n, { links: () => [...n.querySelectorAll(":scope > a")], current: () => null, ink: () => "#1a1a1a", inkOn: () => "#1a1a1a" });
    else makeLens(n, { links: () => [...n.querySelectorAll(":scope > a")].filter((a) => a.offsetParent !== null),
      current: () => n.querySelector(':scope > a[aria-current="page"]'), ink: ink("--ink-2"), inkOn: ink("--ink") });
  }).catch((e) => console.warn("glass drop off:", e));
}

function scan(rootNode) {
  if (rootNode.nodeType !== 1) return;
  if (rootNode.matches(SEL)) adopt(rootNode);
  rootNode.querySelectorAll(SEL).forEach(adopt);
  if (rootNode.matches(LENS)) lens(rootNode);
  rootNode.querySelectorAll(LENS).forEach(lens);
}

// light that follows the pointer across a glass surface
document.addEventListener("pointermove", (e) => {
  const g = e.target.closest && e.target.closest(".lg"); if (!g) return;
  const r = g.getBoundingClientRect();
  g.style.setProperty("--mx", ((e.clientX - r.left) / r.width * 100).toFixed(1) + "%");
  g.style.setProperty("--my", ((e.clientY - r.top) / r.height * 100).toFixed(1) + "%");
}, { passive: true });

export function startGlass() {
  scan(document.body);
  new MutationObserver((muts) => muts.forEach((m) => {
    m.addedNodes.forEach(scan);
    m.removedNodes.forEach((r) => {                // a page left: free the filters of its glass
      if (r.nodeType !== 1 || r.isConnected) return;
      if (r.dataset && r.dataset.lg) use(r, null);
      r.querySelectorAll && r.querySelectorAll("[data-lg]").forEach((x) => use(x, null));
    });
  })).observe(document.body, { childList: true, subtree: true });
  const head = document.querySelector(".panel-head"), panel = document.getElementById("panel");
  if (head && panel) new ResizeObserver(() => panel.style.setProperty("--ph", head.offsetHeight + "px")).observe(head);
}
