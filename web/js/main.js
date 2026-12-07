// The site shell: which page is showing, the status pill, light / dark, smooth scrolling and the home-page cursor.
import { get } from "./api.js";
import { el, clear, msg, reduced } from "./ui.js";
import { decode, countUp } from "./fx.js";
import { logo } from "./logo.js";
import { auth, accountClick } from "./auth.js";
import { startGlass } from "./glass.js";
import { refreshLenses } from "./glasslens.js";

// One page: the 3-D world stays mounted underneath; every other view opens in a panel over it.
const PAGES = {
  predict: () => import("./predict.js"), map: () => import("./map.js"), results: () => import("./results.js"),
  history: () => import("./history.js"), train: () => import("./train.js"), live: () => import("./live.js"),
};
const TITLES = { "": "PathDSP-X", predict: "Predict", results: "Results", train: "Train", live: "Live", map: "Sensitivity map", history: "History" };
const ADMIN_PAGES = new Set(["train", "live"]);           // shown in admin mode only
const main = document.getElementById("main"), nav = document.getElementById("nav"), links = document.getElementById("nav-links");
const gsap = window.gsap, ScrollTrigger = window.ScrollTrigger;
if (gsap && ScrollTrigger) gsap.registerPlugin(ScrollTrigger);
if (reduced()) document.documentElement.classList.add("no-motion");

// ---------------------------------------------------------------- smooth scrolling (Lenis drives ScrollTrigger)
let lenis = null;
if (window.Lenis && !reduced() && window.matchMedia("(pointer: fine)").matches) {
  lenis = new window.Lenis({ duration: 1.05, smoothWheel: true });
  if (ScrollTrigger) { lenis.on("scroll", ScrollTrigger.update); gsap.ticker.add((t) => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0); }
  else { const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
}
export const app = {
  gsap, ScrollTrigger, lenis, shell: null,
  get admin() { return document.documentElement.dataset.admin === "on"; },
  go(path) { location.hash = "#/" + path; },
  scrollTop() { lenis ? lenis.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0); },
  onShell: new Set(),
};

// ---------------------------------------------------------------- the panel over the world
const panel = el("section", { class: "panel", id: "panel", "aria-hidden": "true", "aria-label": "PathDSP-X views", "data-lenis-prevent": "" });
const scrim = el("a", { class: "panel-scrim", href: "#/", tabindex: "-1", "aria-hidden": "true", "data-lenis-prevent": "" });
const tabs = el("nav", { class: "panel-tabs", "aria-label": "Views" },
  ["predict", "map", "results", "history", "train", "live"].map((k) => el("a", { href: "#/" + k, class: k === "train" || k === "live" ? "admin-only" : null, text: TITLES[k] })));
const acct = el("button", { class: "panel-btn", type: "button", "data-account": "", onclick: accountClick },
  el("i", { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c1.2-3.6 3.8-5.4 7-5.4s5.8 1.8 7 5.4"/></svg>' }), el("span", { text: "Sign in" }));
const back = el("a", { class: "panel-btn panel-back", href: "#/" },
  el("i", { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' }), el("span", { text: "Back to the world" }));
const adminP = el("label", { class: "switch panel-admin", title: "Shows the Train and Live pages, every run and the training details",
  html: '<input type="checkbox" id="admin-p" aria-label="Admin mode"><i></i><span>Admin</span>' });
const pbody = el("div", { class: "panel-body", "data-lenis-prevent": "" });
const pslot = el("div", { class: "panel-page" });
const foot = document.querySelector(".foot");
pbody.append(pslot); if (foot) pbody.append(foot);
panel.append(el("header", { class: "panel-head" },
  el("a", { class: "panel-logo", href: "#/", "aria-label": "PathDSP-X, back to the world", html: logo() + "<span>PathDSP-X</span>" }),
  tabs, el("div", { class: "panel-tools" }, adminP, acct, back)), pbody);
document.body.append(scrim, panel);
startGlass();                                              // real glass on the dashboard and the top bars
document.querySelectorAll(".brand i").forEach((i) => { i.className = "brand-mark"; i.innerHTML = logo(); });

let home = null;                                           // the world: mounted once, kept for the whole visit
function ensureHome() {
  if (!home) home = import("./home.js").then(async (mod) => {
    const root = el("div", { class: "page-enter" });
    main.append(root);
    await mod.mount(root, { page: "", arg: null, query: new URLSearchParams() }, app);
    if (panelOpen) mod.pause && mod.pause(true);
    return mod;
  }).catch((e) => { console.error(e); main.append(el("div", { class: "page" }, el("div", { class: "wrap" }, msg("The home page could not be opened: " + e.message, "warn")))); return null; });
  return home;
}
let panelOpen = false, lastFocus = null;
function setPanel(on) {
  if (on === panelOpen) return;
  panelOpen = on;
  document.documentElement.classList.toggle("panel-open", on);
  panel.classList.toggle("is-open", on);
  panel.setAttribute("aria-hidden", String(!on));
  main.toggleAttribute("inert", on);
  if (home) home.then((m) => m && m.pause && m.pause(on));
  if (on) { lastFocus = document.activeElement; }
  else if (lastFocus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true, focusVisible: false }); } catch (e) { /* */ } }
}

// ---------------------------------------------------------------- router
let current = null, token = 0, force = false, keepAt = null;   // keepAt: where the dashboard was scrolled, kept when a switch redraws the page
function parse() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  return { page: parts[0] || "", arg: parts[1] ? decodeURIComponent(parts[1]) : null, query: new URLSearchParams(query) };
}
function unmountCurrent() {
  if (current && current.mod.unmount) { try { current.mod.unmount(); } catch (e) { console.error(e); } }
  current = null;
}
async function route() {
  const r = parse(), my = ++token, again = force;
  force = false;
  const pageKey = PAGES[r.page] ? r.page : "";
  const gated = ADMIN_PAGES.has(pageKey) && !app.admin;
  document.body.classList.add("is-home");
  ensureHome();
  openSide(false);
  [...links.children].forEach((a) => (a.getAttribute("href") === "#/" + pageKey ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  [...tabs.children].forEach((a) => (a.getAttribute("href") === "#/" + pageKey ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  refreshLenses();                                          // the glass drop moves to the new page's tab
  document.title = pageKey ? `${TITLES[pageKey]} | PathDSP-X` : "PathDSP-X";
  if (!pageKey) {                                          // the world itself
    unmountCurrent(); setPanel(false);
    setTimeout(() => { if (!panelOpen) clear(pslot); }, 450);
    return;
  }
  if (!again && !gated && current && current.key === pageKey && current.mod.update) { current.mod.update(r); return; }
  unmountCurrent();
  clear(pslot); pbody.scrollTop = 0;
  setPanel(true);
  if (gated) {                                             // Train and Live belong to admin mode
    pslot.append(el("div", { class: "page page-enter" }, el("div", { class: "wrap" }, el("header", { class: "page-head" }, el("h1", { text: TITLES[pageKey] }),
      el("p", { class: "lede", text: auth.admin ? "This page is for training models. Turn on admin mode to open it." : "This page is for admins only. Sign in with an admin account to open it." })),
      el("div", { class: "row" }, auth.admin ? el("button", { class: "btn primary", type: "button", text: "Turn on admin mode", onclick: () => setAdmin(true) }) : null,
        el("a", { class: "btn", href: "#/predict", text: "Run a prediction" })))));
    return;
  }
  try {
    const mod = await PAGES[pageKey]();
    if (my !== token) return;
    const root = el("div", { class: "page-enter" });
    pslot.append(root);
    current = { key: pageKey, mod };
    await mod.mount(root, r, app);
    const h1 = root.querySelector("h1"); if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
    if (again && keepAt !== null && my === token) pbody.scrollTo({ top: keepAt, behavior: "instant" });   // (7 Dec) stay where the visitor was
  } catch (e) {
    console.error(e);
    if (my === token) clear(pslot).append(el("div", { class: "page" }, el("div", { class: "wrap" }, msg("This view could not be opened: " + e.message, "warn"))));
  }
}
document.addEventListener("keydown", (e) => {               // Escape closes the panel (not while a dialog, the search or the menu is open)
  if (e.key !== "Escape" || !panelOpen || e.defaultPrevented) return;
  if (document.querySelector("dialog[open], .pal") || nav.classList.contains("open")) return;
  if (e.target.closest && e.target.closest(".combo, input, select, textarea")) return;
  location.hash = "#/";
});
window.addEventListener("hashchange", route);

// ---------------------------------------------------------------- nav: settles into a bar after the first screen

// ---------------------------------------------------------------- sidebar: collapses to icons (remembered); a drawer on phones
const menuBtn = document.getElementById("menu"), sideBtn = document.getElementById("side-toggle");
function openSide(on) { nav.classList.toggle("open", on); menuBtn.setAttribute("aria-expanded", String(on)); }
menuBtn.addEventListener("click", () => openSide(!nav.classList.contains("open")));
document.getElementById("side-scrim").addEventListener("click", () => openSide(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.classList.contains("open")) openSide(false); });
const paintSide = () => { const c = document.documentElement.dataset.side === "collapsed"; sideBtn.setAttribute("aria-expanded", String(!c)); sideBtn.setAttribute("aria-label", c ? "Expand the sidebar" : "Collapse the sidebar"); };
paintSide();
sideBtn.addEventListener("click", () => {
  const c = document.documentElement.dataset.side !== "collapsed";
  if (c) document.documentElement.dataset.side = "collapsed"; else delete document.documentElement.dataset.side;
  try { localStorage.setItem("pdx-side", c ? "collapsed" : "open"); } catch (e) { /* private window */ }
  paintSide();
  setTimeout(() => window.dispatchEvent(new Event("resize")), 280);       // charts and 3-D scenes take the new width
});

// ---------------------------------------------------------------- theme (the browser bar follows the page ground)
const themeMeta = document.querySelector('meta[name="theme-color"]');
const paintBar = () => { if (themeMeta) themeMeta.content = document.documentElement.dataset.theme === "dark" ? "#0e1623" : "#f0f4f9"; };
paintBar();
document.getElementById("theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  paintBar();
  // (6 Dec) the site always opens light: a dark switch lasts until the page is reloaded
});

// ---------------------------------------------------------------- admin mode: Train, Live, every run and the training details
const adminBox = document.getElementById("admin");
const adminBoxP = document.getElementById("admin-p");      // the same switch in the dashboard header
adminBox.checked = app.admin; adminBoxP.checked = app.admin;
function setAdmin(on) {
  document.documentElement.dataset.admin = on ? "on" : "off";
  adminBox.checked = on; adminBoxP.checked = on;
  try { localStorage.setItem("pdx-admin", on ? "on" : "off"); } catch (e) { /* private window */ }
  import("./ui.js").then((u) => u.toast(on ? "Admin mode on: Train and Live are in the top bar" : "Admin mode off"));
  keepAt = pbody.scrollTop;                                 // (7 Dec) stay on this page, at the same place: Train and Live show
  force = true; route();                                    // their "admin only" note instead of sending you back to the world
}
adminBox.addEventListener("change", () => setAdmin(adminBox.checked));
adminBoxP.addEventListener("change", () => setAdmin(adminBoxP.checked));
auth.on(() => {                                             // only the server decides who may use admin mode
  if (!auth.admin && app.admin) {
    document.documentElement.dataset.admin = "off"; adminBox.checked = adminBoxP.checked = false;
    try { localStorage.setItem("pdx-admin", "off"); } catch (e) { /* private window */ }
    keepAt = pbody.scrollTop; force = true; route();
  }
});

// ---------------------------------------------------------------- status pill (GPU and the run that is training)
const pill = document.getElementById("status");
async function shell() {
  try {
    const s = await get("/shell");
    app.shell = s;
    const live = !!s.active;
    pill.classList.toggle("is-live", live);
    pill.firstElementChild.className = "well" + (live ? " live" : s.gpu_state === "idle" ? " on" : "");
    pill.lastElementChild.textContent = live ? `Training ${s.active.tag}` + (s.active.pct !== null ? ` ${s.active.pct}%` : "")
      : s.gpu ? `${s.gpu.name}${s.gpu.used_gb !== null ? ` ${s.gpu.used_gb.toFixed(1)}/${s.gpu.total_gb.toFixed(1)} GB` : ""}` : "No GPU found, CPU only";
    pill.title = s.gpu_text;
    pill.setAttribute("href", live ? "#/live/" + encodeURIComponent(s.active.id) : "#/live");
    app.onShell.forEach((fn) => fn(s));
  } catch (e) {
    pill.classList.remove("is-live"); pill.firstElementChild.className = "well"; pill.lastElementChild.textContent = "Program not answering"; pill.title = e.message;
  }
}
shell(); setInterval(() => { if (!document.hidden) shell(); }, 2500);

// ---------------------------------------------------------------- cursor: a dot and a ring, home page and fine pointers only
if (!reduced() && window.matchMedia("(pointer: fine)").matches && gsap) {
  const dot = document.querySelector(".cur-dot"), ring = document.querySelector(".cur-ring");
  const dx = gsap.quickTo(dot, "x", { duration: 0.08 }), dy = gsap.quickTo(dot, "y", { duration: 0.08 });
  const rx = gsap.quickTo(ring, "x", { duration: 0.35, ease: "power3" }), ry = gsap.quickTo(ring, "y", { duration: 0.35, ease: "power3" });
  window.addEventListener("pointermove", (e) => {
    const on = document.body.classList.contains("is-home") && !panelOpen && e.pointerType === "mouse";
    document.body.classList.toggle("has-cursor", on);
    if (!on) return;
    dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY);
    ring.classList.toggle("is-over", !!(e.target.closest && e.target.closest("a, button, canvas")));
  }, { passive: true });
  document.addEventListener("pointerleave", () => document.body.classList.remove("has-cursor"));
}

// the main action pulls slightly toward the pointer
export function magnetic(node) {
  if (!gsap || reduced() || !window.matchMedia("(pointer: fine)").matches) return;
  const mx = gsap.quickTo(node, "x", { duration: 0.4, ease: "power3" }), my = gsap.quickTo(node, "y", { duration: 0.4, ease: "power3" });
  node.addEventListener("pointermove", (e) => { const r = node.getBoundingClientRect(); mx((e.clientX - r.left - r.width / 2) * 0.22); my((e.clientY - r.top - r.height / 2) * 0.3); });
  node.addEventListener("pointerleave", () => { mx(0); my(0); });
}

// numbers count up when they first scroll into view, on every page (also for content loaded later)
new MutationObserver(() => { clearTimeout(window.__cu); window.__cu = setTimeout(() => countUp(pslot), 60); }).observe(pslot, { childList: true, subtree: true });

// Ctrl+K / Cmd+K: search pages, drugs and cell lines
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); import("./palette.js").then((m) => m.open()); }
});
const searchBtn = document.getElementById("search");
if (searchBtn) searchBtn.addEventListener("click", () => { openSide(false); import("./palette.js").then((m) => m.open()); });

// the account: one button in the world corner, the sidebar and the panel header
document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-account]"); if (b && b !== acct) { e.preventDefault(); openSide(false); accountClick(); } });
auth.refresh();
route();
