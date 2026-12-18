// Home: one misty 3-D world the visitor scrolls through (see world.js), with a quiet overlay in the corners.
import { el, clear, reduced } from "./ui.js";
import { decode, decodeAll, wind } from "./fx.js";
import { logo } from "./logo.js";
import { repaint } from "./auth.js";

let world = null, off = [], sound = null, paused = false, reread = null;
const TITLE = "Cross-Study, Ranking-Aware and Calibrated Pathway-Based Prediction of Cancer Drug Sensitivity";
const fmtN = (n) => Number(n).toLocaleString("en-US");
const pad = (n, k = 2) => String(n).padStart(k, "0");

const html = `
<div class="world" id="world">
  <div class="w-canvas" id="w-canvas"></div>
  <div class="w-dots" id="w-dots" aria-hidden="true"></div>
  <canvas class="w-lines" id="w-lines" aria-hidden="true"></canvas>
  <div class="w-labels" id="w-labels" aria-hidden="true"></div>
  <div class="w-ui">
    <div class="w-tl">
      <h1 class="w-name"><a class="w-logo" href="#/" aria-label="PathDSP-X home"><span>PATHDSP-X</span></a></h1>
    </div>
    <nav class="w-nav w-fade" aria-label="Views">
      
      <button type="button" class="w-acct" data-account=""><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c1.2-3.6 3.8-5.4 7-5.4s5.8 1.8 7 5.4"/></svg><span>Sign in</span></button>
    </nav>
    <div class="w-tr w-fade">
      <p class="w-h1">${TITLE.split(" ").map((w) => `<span class="w-nb">${w}</span>`).join(" ")}</p>
    </div>
    <div class="w-cap" id="w-cap" aria-live="polite">
      <p class="w-idx" id="w-idx"></p>
      <p class="w-text" id="w-text"></p>
    </div>
    <div class="w-bl">
      <button class="w-btn" id="w-sound" type="button" aria-pressed="false" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w-wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg><span>Sound: Off</span></button>
    </div>
    <div class="w-br" hidden>
      <button class="w-btn" id="w-tour" type="button"><span>Tour</span></button>
      <button class="w-btn" id="w-menu" type="button" aria-haspopup="true"><span>Menu</span></button>
      <div class="w-prog" aria-hidden="true"><i id="w-bar"></i></div>
    </div>
    <div class="w-car" id="w-car" hidden>
      <p class="w-car-cap" id="w-car-cap"></p>
      <div class="w-car-row">
        <button class="w-arrow" id="w-prev" type="button" aria-label="Previous">←</button>
        <div class="w-car-items" id="w-items"></div>
        <button class="w-arrow" id="w-next" type="button" aria-label="Next">→</button>
      </div>
    </div>
    <aside class="w-team" id="w-team" hidden>
      ${logo("Team G1589 logo")}
      <p class="w-kick">////// Team G1589</p>
      <ul><li>Isha Damani</li><li>Akshadaa Kalyankar</li><li>Sri Harsha Sorra</li><li>Rishith Koduri</li><li>Shiva Rama Reddy Muchinthala</li></ul>
      <p class="w-small">CSM, NGIT. Built on PathDSP by Tang and Gottlieb, Scientific Reports 11, 3128 (2021).</p>
    </aside>
  </div>
  <div class="w-card" id="w-card" hidden role="dialog" aria-labelledby="w-card-h"></div>
  <div class="w-loader" id="w-loader" role="status"><p class="w-load-line" id="w-load"></p><p class="w-load-pct" id="w-pct">0 %</p></div>
</div>
<div class="w-scroll" id="w-scroll" aria-hidden="true"></div>`;

export async function mount(root, r, app) {
  root.className = "home-world";
  root.innerHTML = html;
  document.body.classList.add("world-on");
  repaint();
  const $ = (id) => root.querySelector("#" + id);
  const loader = $("w-loader"), loadLine = $("w-load"), pct = $("w-pct");

  // ---------- loader: characters flicker while the data loads, then settle into the name
  let shownPct = 0, stopLoad = false;
  const glyphs = "-–—=+*#";
  (function spin() {
    if (stopLoad) return;
    loadLine.textContent = Array.from({ length: 22 }, () => glyphs[(Math.random() * glyphs.length) | 0]).join("");
    pct.textContent = Math.round(shownPct) + " %";
    setTimeout(spin, 60);
  })();
  const t0 = performance.now();
  const step = (v) => { shownPct = Math.max(shownPct, v); };

  let data;
  try {
    step(10);
    const [w, g, dr] = await Promise.all([fetch("data/world.json").then((x) => x.json()), fetch("data/graph.json").then((x) => x.json()),
      fetch("data/drugs.json").then((x) => (x.ok ? x.json() : [])).catch(() => [])]);
    step(45);
    try { await Promise.all([document.fonts.load("800 92px 'Bricolage Grotesque'"), document.fonts.load("500 26px 'IBM Plex Mono'")]); } catch (e) { /* fonts are optional */ }
    step(60);
    data = { world: w, graph: g, drugs: dr };
    (async () => {                                          // optional: the drugs' targets from the running program
      try {
        const ms = await (await fetch("/api/models")).json(), m = Array.isArray(ms) && (ms.find((x) => x.pick) || ms[0]);
        if (!m) return;
        const o = await (await fetch("/api/predict/options?model=" + encodeURIComponent(m.id))).json(), t = {};
        (o.drugs || []).forEach((x) => { if (x.sub) t[String(x.name).toLowerCase()] = String(x.sub).split(/,\s*/).slice(0, 4).join(", "); });
        data.targets = t;
      } catch (e) { /* no program running: the line stays general */ }
    })();
  } catch (e) { stopLoad = true; return fallback(root, "The 3-D data could not be loaded: " + e.message); }
  if (!root.isConnected) { stopLoad = true; return; }

  // ---------- the world
  const mod = await import("./world.js");
  if (!root.isConnected) { stopLoad = true; return; }
  step(75);
  sound = wind();
  const labels = $("w-labels"), lines = $("w-lines"), lctx = lines.getContext("2d");
  const pool = new Map();
  let sceneIdx = -1, stageShown = false, touring = false, tourT = 0, autoT = 0;

  const ui = {
    tick: (l) => sound && sound.tick(l),
    onStudy: (st) => openCard(st),
    onOpen: (i) => openShape(i),
    onView: (page) => { location.hash = "#/" + page; },
    onShape: (i, sh) => paintCarousel(i, sh),
    onFrame: (f) => paint(f),
  };
  world = mod.createWorld($("w-canvas"), data, ui);
  if (!world) { stopLoad = true; return fallback(root, "This browser cannot draw the 3-D world (WebGL is switched off)."); }
  // opened straight onto a page: the world runs light behind the dashboard
  if (paused && world.setLite) world.setLite(true);
  const glc = $("w-canvas").querySelector("canvas");
  if (glc) glc.addEventListener("webglcontextlost", () => {   // the browser took the graphics away (often: the computer ran out of memory)
    try { world && world.destroy(); } catch (e) { /* already gone */ }
    world = null; stopLoad = true;
    fallback(root, "The 3-D world stopped because the browser's graphics were reset (this happens when the computer runs low on memory). Close other tabs or programs, then reload this page.");
  }, { once: true });
  step(100);
  const wait = Math.max(0, 1100 - (performance.now() - t0));
  setTimeout(() => {
    stopLoad = true;
    pct.textContent = "100 %";
    decode(loadLine, "PATHDSP-X", 600);
    setTimeout(() => { loader.classList.add("is-done"); decodeAll(root.querySelector(".w-ui"), 70); setScene(sceneIdx < 0 ? 0 : sceneIdx, true); }, 750);
  }, wait);

  // ---------- scroll drives the story; the end loops back to the start
  const spacer = $("w-scroll");
  let p = 0, looping = false;
  // scroll position -> story progress: the last scene (06, the stage) gets a longer stretch of scrolling before the loop
  const KN = [[0, 0], [0.62, 0.748], [0.74, 0.8], [0.93, 0.875], [1, 1]];
  const map = (v, a, b) => { for (let k = 1; k < KN.length; k++) if (v <= KN[k][a] || k === KN.length - 1) { const [x0, x1] = [KN[k - 1][a], KN[k][a]]; return KN[k - 1][b] + (KN[k][b] - KN[k - 1][b]) * Math.min(1, Math.max(0, (v - x0) / (x1 - x0))); } return v; };
  const S2P = (v) => map(v, 0, 1), P2S = (v) => map(v, 1, 0);
  const read = () => {
    if (paused) { world && world.setProgress(0); return; }   // (7 Dec) behind the dashboard the world always shows scene 01, the cell
    const total = Math.max(1, spacer.offsetHeight - window.innerHeight);
    p = S2P(Math.min(1, Math.max(0, window.scrollY / total)));
    world && world.setProgress(p);
    $("w-bar").style.transform = `scaleX(${p})`;
    root.classList.toggle("is-scrolled", p > 0.015);
    let idx = 0;
    mod.SCENES.forEach((s, i) => { if (p >= s.at) idx = i; });
    if (idx === mod.SCENES.length - 1) idx = 0;
    if (idx !== sceneIdx && loader.classList.contains("is-done")) setScene(idx);
    else if (idx !== sceneIdx) sceneIdx = idx;
    if (p > 0.9985 && !looping && !touring) {
      looping = true;
      if (app.lenis) app.lenis.scrollTo(0, { immediate: true, force: true }); else window.scrollTo(0, 0);
      setTimeout(() => { looping = false; }, 300);
    }
  };
  window.addEventListener("scroll", read, { passive: true });
  reread = read;
  off.push(() => window.removeEventListener("scroll", read));
  read();

  const ink = () => (root.classList.contains("in-mist") ? "#ffffff" : "#2a2f3b");   // leader lines: dark on the light world, white in scenes 05-07
  function setScene(i, first) {
    sceneIdx = i;
    const s = mod.SCENES[i];
    decode($("w-idx"), `${pad(i + 1)} / ${pad(mod.SCENES.length - 1)}  ·  ${s.title.toUpperCase()}`, 500);
    decode($("w-text"), s.text, first ? 900 : 700);
    root.classList.toggle("in-first", i === 0);
    root.classList.toggle("in-mist", i >= 4 && i <= 6);   // (7 Dec) scenes 05-07 keep their earlier mid-grey look, with white type
  }

  // ---------- labels with leader lines
  function sizeLines() {
    const d = Math.min(2, window.devicePixelRatio || 1);
    lines.width = innerWidth * d; lines.height = innerHeight * d; lines.style.width = innerWidth + "px"; lines.style.height = innerHeight + "px";
    lctx.setTransform(d, 0, 0, d, 0, 0);
  }
  sizeLines(); window.addEventListener("resize", sizeLines); off.push(() => window.removeEventListener("resize", sizeLines));

  function labelBody(L) {
    const w = data.world;
    if (L.kind === "tile") {
      const name = w.features[L.i], blk = name.split(" · ")[0], b = w.blocks.find((x) => x.key === blk);
      const out = [`FEATURE_${pad(L.i + 1, 4)}`, name, b ? b.desc : ""];
      if (L.of) out.push(`↳ ${L.n} OF ${L.of} LINKED PATHWAYS IN VIEW`);
      return out;
    }
    if (L.kind === "link") { const name = w.features[L.i], cut = name.indexOf(" · "), pw = name.slice(cut + 3); return [name.slice(0, cut), pw.length > 22 ? pw.slice(0, 21) + "…" : pw]; }
    if (L.kind === "dchem") return ["CHEM · 256", "DRUG CHEMICAL FINGERPRINT", "FIXED: WHICH SUBSTRUCTURES THE DRUG HAS"];
    if (L.kind === "de") return ["e · 64", "DRUG EMBEDDING", "LEARNED BY THE MOLECULE GNN · 3 ROUNDS"];
    if (L.kind === "dq") return ["DRUG QUERY · 32", "CHEM + e", "→ STEERS ATTENTION OVER 196 PATHWAYS"];
    if (L.kind === "block") { const b = w.blocks[L.i]; return [`BLOCK_0${L.i + 1}`, `${b.key} · ${b.n}`, b.desc]; }
    if (L.kind === "study") { const s = w.studies[L.i]; return [`STUDY_0${L.i + 1}`, s.name, `PAIRS ${fmtN(s.pairs)}`, `CELLS ${s.cells}  ·  DRUGS ${s.drugs}`, "↳ CLICK TO EXPLORE"]; }
    if (L.kind === "ring") { const s = w.studies[L.i]; return [s.name, `${fmtN(s.pairs)} pairs`]; }
    if (L.kind === "core") return ["ENHANCED (AAC)", `TRAINED ON 5 STUDIES · ${fmtN(w.totals.pairs)} PAIRS`, "90 % RANGE: 89.6 % COVERAGE ON UNSEEN STUDIES"];
    return [];
  }
  const dots = $("w-dots");
  function paint(f) {
    lctx.clearRect(0, 0, innerWidth, innerHeight);
    // a faint grid of dots while the crystals float past (igloo's portfolio scene)
    const dp = Math.max(0, Math.min(1, (f.p - 0.42) / 0.04, (0.6 - f.p) / 0.04));
    dots.style.opacity = (dp * 0.8).toFixed(3);
    const seen = new Set();
    (f.links || []).forEach((k) => {                       // linked pathways: a thin line and a small cross, igloo style
      if (k.op <= 0.01) return;
      lctx.globalAlpha = k.op * 0.75; lctx.strokeStyle = ink(); lctx.lineWidth = 1;
      lctx.beginPath(); lctx.moveTo(k.x1, k.y1); lctx.lineTo(k.x2, k.y2); lctx.stroke();
      lctx.beginPath(); lctx.moveTo(k.x2 - 5, k.y2); lctx.lineTo(k.x2 + 5, k.y2); lctx.moveTo(k.x2, k.y2 - 5); lctx.lineTo(k.x2, k.y2 + 5); lctx.stroke();
    });
    // linked tags: two columns (left and right of the hovered tile), pushed apart so none overlap each other or the main label
    const main = f.labels.find((L) => L.kind === "tile");
    const my = main ? main.y + main.dy : -1e9;
    [true, false].forEach((leftSide) => {
      const col = f.labels.filter((L) => L.kind === "link" && (L.dx < 0) === leftSide).map((L) => ({ L, y: L.y })).sort((p, q) => p.y - q.y);
      for (let it = 0; it < 24; it++) {
        for (let k = 1; k < col.length; k++) { const gap = col[k].y - col[k - 1].y; if (gap < 38) { const d = (38 - gap) / 2; col[k - 1].y -= d; col[k].y += d; } }
        if (!leftSide) col.forEach((o) => { if (o.y > my - 58 && o.y < my + 58) o.y = o.y < my ? my - 58 : my + 58; });
        col.forEach((o) => { o.y = Math.max(110, Math.min(innerHeight - 80, o.y)); });
      }
      col.forEach((o) => { o.L.ty = o.y; });
    });
    f.labels.forEach((L) => {
      seen.add(L.id);
      let n = pool.get(L.id);
      const key = L.kind + ":" + L.i;
      if (!n) { n = el("div", { class: "w-label k-" + L.kind }); labels.append(n); pool.set(L.id, n); }
      if (n.dataset.key !== key) {
        n.dataset.key = key; clear(n);
        labelBody(L).forEach((t, j) => { const s = el("span", { class: j === 0 ? "w-l0" : j === 1 ? "w-l1" : "w-l2" }); n.append(s); decode(s, t, 380 + t.length * 8); });
      }
      const op = L.op === undefined ? 1 : Math.max(0, Math.min(1, L.op));
      const left = L.dx < 0, bx = Math.min(innerWidth - 24, Math.max(24, L.x + L.dx)), by = Math.min(innerHeight - 90, Math.max(96, L.y + L.dy));
      if (L.kind === "link") {                             // small tag joined to its cross by a short line
        const ty = L.ty;
        n.style.opacity = op;
        n.style.transform = `translate(${bx}px, ${ty}px) translate(${left ? "-100%" : "0"}, -50%)`;
        lctx.globalAlpha = op * 0.6; lctx.strokeStyle = ink(); lctx.lineWidth = 1;
        lctx.beginPath(); lctx.moveTo(L.x, L.y); lctx.lineTo(bx, ty); lctx.stroke();
        return;
      }
      n.style.opacity = op;
      n.style.transform = `translate(${bx + (left ? -8 : 8)}px, ${by}px) translate(${left ? "-100%" : "0"}, -50%)`;
      n.classList.toggle("is-hot", !!L.hover && L.hover > 0.5);
      lctx.globalAlpha = op * (L.hover ? 0.7 + L.hover * 0.3 : 0.8);
      lctx.strokeStyle = ink(); lctx.fillStyle = ink(); lctx.lineWidth = 1.2;
      lctx.beginPath(); lctx.arc(L.x, L.y, 2.8, 0, Math.PI * 2); lctx.fill();
      lctx.beginPath(); lctx.moveTo(L.x, L.y); lctx.lineTo(bx, by); lctx.lineTo(bx + (left ? -6 : 6), by); lctx.stroke();
    });
    pool.forEach((n, id) => { if (!seen.has(id)) { n.remove(); pool.delete(id); } });
    lctx.globalAlpha = 1;
    if (f.stage !== stageShown) {
      stageShown = f.stage;
      $("w-car").hidden = !f.stage;
      if (f.stage) { paintCarousel(world.shape, world.shapes[world.shape]); armAuto(); } else { $("w-team").hidden = true; clearTimeout(autoT); }
    }
  }

  // ---------- stage carousel
  const items = $("w-items");
  function armAuto() { clearTimeout(autoT); if (!reduced()) autoT = setTimeout(() => { if (stageShown && !touring) world.setShape(world.shape + 1); armAuto(); }, 9000); }
  function paintCarousel(i, sh) {
    const all = world ? world.shapes : [];
    if (!all.length || !sh) return;
    clear(items);
    const n = all.length, prev = (i - 1 + n) % n, next = (i + 1) % n;
    (n >= 3 ? [prev, i, next] : n === 2 ? [i, next] : [i]).forEach((k) => {           // two shapes: each named once
      const on = k === i, b = el("button", { class: "w-item" + (on ? " is-on" : ""), type: "button" });
      b.textContent = on ? `[ ${all[k].label} ]` : all[k].label;
      b.addEventListener("click", () => { if (on) openShape(k); else { world.setShape(k); armAuto(); } });
      items.append(b);
    });
    decode($("w-car-cap"), (sh.page || sh.url ? "Click the shape to open. " : "") + sh.caption, 500);
    $("w-team").hidden = !(stageShown && sh.key === "team");
  }
  $("w-prev").addEventListener("click", () => { world.setShape(world.shape - 1); armAuto(); });
  $("w-next").addEventListener("click", () => { world.setShape(world.shape + 1); armAuto(); });
  function openShape(i) {
    const sh = world.shapes[i];
    if (sh.url) { window.open(sh.url, "_blank", "noopener"); return; }
    if (!sh.page) { world.setShape(i); return; }
    location.hash = "#/" + sh.page;
  }
  const onKey = (e) => {
    if (e.key === "Escape") { closeCard(); stopTour(); }
    if (!stageShown || (e.target.closest && e.target.closest("input, textarea, select"))) return;
    if (e.key === "ArrowLeft") { world.setShape(world.shape - 1); armAuto(); }
    if (e.key === "ArrowRight") { world.setShape(world.shape + 1); armAuto(); }
  };
  document.addEventListener("keydown", onKey); off.push(() => document.removeEventListener("keydown", onKey));

  // ---------- study card
  const card = $("w-card");
  function openCard(st) {
    const w = data.world, share = (st.pairs / w.totals.pairs) * 100;
    clear(card).append(
      el("p", { class: "w-kick", text: `////// Study ${pad(w.studies.indexOf(st) + 1)} of 05` }),
      el("h2", { id: "w-card-h", text: st.name }),
      el("div", { class: "w-stats" },
        el("div", null, el("b", { text: fmtN(st.pairs) }), el("span", { text: "measured pairs" })),
        el("div", null, el("b", { text: fmtN(st.cells) }), el("span", { text: "cell lines" })),
        el("div", null, el("b", { text: fmtN(st.drugs) }), el("span", { text: "drugs" })),
        el("div", null, el("b", { text: share.toFixed(1) + " %" }), el("span", { text: "of all pairs" }))),
      el("p", { class: "w-small", text: "Agreement with the other studies: Pearson r of AAC on the same cell line and drug pairs." }),
      el("ul", { class: "w-agree" }, st.agreement.map((a) => el("li", null, el("span", { text: a.study }), el("i", null, el("em", { style: `width:${Math.max(0, a.r) * 100}%` })), el("b", { text: a.r.toFixed(2) }), el("small", { text: `n = ${fmtN(a.n)}` })))),
      el("div", { class: "w-card-row" },
        el("a", { class: "w-btn solid", href: "#/results", text: "Open the results" }),
        el("button", { class: "w-btn", type: "button", text: "Close", onclick: closeCard })));
    card.hidden = false;
    requestAnimationFrame(() => card.classList.add("is-open"));
    sound && sound.tick(1.6);
  }
  function closeCard() { if (card.hidden) return; card.classList.remove("is-open"); setTimeout(() => { card.hidden = true; }, 250); }

  // ---------- sound, menu
  const sBtn = $("w-sound");
  sBtn.addEventListener("click", () => { const on = sound.toggle(); sBtn.setAttribute("aria-pressed", String(on)); decode(sBtn.querySelector("span"), on ? "Sound: On" : "Sound: Off", 300); sBtn.classList.toggle("is-on", on); });
  $("w-menu").addEventListener("click", () => document.getElementById("menu").click());

  // ---------- tour: scrolls through the story by itself (Escape, the wheel or a touch stops it)
  const STOPS = [0.0, 0.05, 0.17, 0.22, 0.385, 0.44, 0.47, 0.51, 0.545, 0.575, 0.66, 0.713, 0.78, 0.86];
  function goTo(q, dur) {
    const total = Math.max(1, spacer.offsetHeight - window.innerHeight);
    if (app.lenis) app.lenis.scrollTo(P2S(q) * total, { duration: dur, easing: (t) => 1 - Math.pow(1 - t, 3) });
    else window.scrollTo({ top: P2S(q) * total, behavior: "smooth" });
  }
  function stopTour() { if (!touring) return; touring = false; clearTimeout(tourT); decode($("w-tour").querySelector("span"), "Tour", 250); }
  $("w-tour").addEventListener("click", () => {
    if (touring) return stopTour();
    touring = true; decode($("w-tour").querySelector("span"), "Stop", 250);
    let k = 0;
    const next = () => {
      if (!touring) return;
      if (k < STOPS.length) { const q = STOPS[k++]; goTo(q, k === 1 ? 1.2 : 3.2); tourT = setTimeout(next, k === 1 ? 2200 : 5200); return; }
      let s = 0;                                       // at the stage, show every shape, then stop
      const cycle = () => { if (!touring) return; if (s < world.shapes.length) { world.setShape(s++); tourT = setTimeout(cycle, 4200); } else stopTour(); };
      cycle();
    };
    next();
  });
  const userScroll = () => { if (touring) stopTour(); };
  window.addEventListener("wheel", userScroll, { passive: true }); window.addEventListener("touchstart", userScroll, { passive: true });
  off.push(() => { window.removeEventListener("wheel", userScroll); window.removeEventListener("touchstart", userScroll); clearTimeout(tourT); clearTimeout(autoT); });
}

function fallback(root, why) {
  document.body.classList.remove("world-on");
  clear(root).className = "page";
  root.append(el("div", { class: "wrap" },
    el("header", { class: "page-head" }, el("h1", { text: TITLE }),
      el("p", { class: "lede", text: "PathDSP-X predicts how 785 cancer cell lines respond to 749 drugs from the activity of 196 cancer pathways, trained across five drug screens, with a 90 % range on every prediction." })),
    el("p", { class: "note", text: why }),
    el("div", { class: "row" }, el("a", { class: "btn primary", href: "#/predict", text: "Run a prediction" }), el("a", { class: "btn", href: "#/results", text: "Read the results" }))));
}

// a panel covers the world
export function pause(on) {
  // (6 Dec) behind the dashboard the world keeps turning (so the glass always has a living picture to bend), only lighter:
  // half the pixels and 30 frames a second
  paused = !!on;
  world && world.setLite && world.setLite(paused);
  // (7 Dec) the dashboard always has scene 01 (the cell) behind it; closing it returns the world to where the visitor was
  if (paused) world && world.setProgress(0); else reread && reread();
  if (paused && sound && sound.on) { const b = document.getElementById("w-sound"); b && b.click(); }
}

export function unmount() {
  world && world.destroy(); world = null; reread = null;
  sound && sound.destroy(); sound = null;
  off.forEach((f) => f()); off = [];
  document.body.classList.remove("world-on");
}
