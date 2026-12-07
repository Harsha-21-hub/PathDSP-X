// Live: the training process, refreshed every second.
import { get, post } from "./api.js";
import { el, clear, band, facts, note, msg, spinner, empty, table, field, fig, fold, stateChip, runSelect, progress, toast } from "./ui.js";
import { lines } from "./charts.js";

let alive = false, timer = 0, rid = null, logOpen = false, lastCurve = "", curveBox = null;

export async function mount(root, r, app) {
  alive = true; lastCurve = ""; curveBox = null;
  root.className = "page page-enter";
  const wrap = el("div", { class: "wrap" }); root.append(wrap);
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "Live" }), el("p", { class: "lede", text: "The training process, read from its own files every second. Closing this page does not stop a run." })));
  const body = el("div"); wrap.append(body); body.append(spinner("Looking for runs"));
  let runs;
  try { runs = await get("/runs"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
  if (!alive) return;
  if (!runs.length) { clear(body).append(empty("No runs yet", "Start a run and it shows up here at once.", el("a", { class: "btn primary", href: "#/train", text: "Train a model" }))); return; }
  const liveRun = runs.find((x) => ["starting", "loading", "running", "explaining"].includes(x.state));
  rid = runs.find((x) => x.id === r.arg) ? r.arg : (liveRun ? liveRun.id : runs[0].id);
  const pane = el("div");
  clear(body).append(field("Run", runSelect(runs, rid, (id) => { rid = id; lastCurve = ""; curveBox = null; clear(pane); history.replaceState(null, "", "#/live/" + encodeURIComponent(id)); tick(true); })), pane);

  const P = {};                                             // stable containers, refilled every second
  function build() {
    P.head = el("div", { class: "live-head", style: { marginTop: "20px" } });
    P.tiles = el("div"); P.bars = el("div", { class: "stack", style: { margin: "22px 0" } });
    P.curve = el("div"); P.sums = el("div"); P.models = el("div"); P.done = el("div"); P.err = el("div");
    P.log = el("pre", { class: "log", "data-lenis-prevent": true });
    const lg = fold("Console log", P.log, logOpen); lg.addEventListener("toggle", () => { logOpen = lg.open; });
    pane.append(P.head, P.tiles, P.bars, el("div", { class: "grid2 wide-left" }, P.curve, P.sums), P.models, P.done, P.err, el("div", { style: { marginTop: "26px" } }, lg));
  }
  async function act(path, done) { try { await post(`/runs/${encodeURIComponent(rid)}/${path}`); toast(done); tick(true); } catch (e) { toast(e.message); } }

  async function tick(now) {
    clearTimeout(timer);
    if (!alive) return;
    let d;
    try { d = await get("/live/" + encodeURIComponent(rid)); } catch (e) { if (!pane.firstChild) pane.append(msg(e.message, "warn")); timer = setTimeout(tick, 3000); return; }
    if (!alive || d.id !== rid) return;
    if (!pane.firstChild || !P.head || !P.head.isConnected) build();
    clear(P.head).append(...[stateChip(d.state), facts(d.facts, true),
      d.live ? el("button", { class: "btn small", type: "button", disabled: d.stopping || null, text: d.stopping ? "Stopping" : "Stop the run", title: "Stops within a second. Finished models are kept and the run can be resumed.", onclick: () => act("stop", "Stopping the run") }) : null,
      d.can_resume ? el("button", { class: "btn small primary", type: "button", text: "Resume the run", onclick: () => act("resume", "Resuming the run") }) : null,
      el("a", { class: "btn small", href: "#/results/" + encodeURIComponent(rid), text: "Open its results" })].filter(Boolean));
    clear(P.tiles).append(band(d.tiles));
    clear(P.bars).append(...d.bars.map((b, i) => progress(b.label, b.frac, b.text, i === 0 ? 120 : 0)));
    const key = d.curve.x.length + ":" + (d.curve.val[d.curve.val.length - 1] || 0);
    if (key !== lastCurve) {
      lastCurve = key;
      clear(P.curve).append(fig(`Mean loss per ${d.word} over all models`, d.curve.last || `The curve appears after the first ${d.word}.`,
        d.curve.x.length ? lines({ series: [{ name: "training", color: "var(--ink)", x: d.curve.x, y: d.curve.train }, { name: "validation", color: "var(--accent)", x: d.curve.x, y: d.curve.val }], xTitle: `${d.word} (each model's own)`, yTitle: "mean loss (RMSE)", label: "Mean training and validation loss", height: 270 }) : el("span")));
    }
    clear(P.sums).append(fig("Results so far", "From the held-out folds that have finished.", d.sums.length ? band(d.sums) : note("Metrics appear when the first fold model finishes.")));
    clear(P.models);
    if (d.models) P.models.append(el("h3", { class: "h", text: `Models training now. A model stops after ${d.pat} ${d.word}s without improvement` }), table(d.models, { height: 440 }));
    clear(P.done).append(el("h3", { class: "h", text: "Finished models" }), d.finished ? table(d.finished, { height: 320 }) : note("Finished models appear here the moment they stop."));
    clear(P.err);
    if (d.error) P.err.append(el("div", { style: { marginTop: "18px" } }, msg(d.error.message, "warn"), d.error.detail ? fold("Error details", el("pre", { class: "log", text: d.error.detail })) : null));
    if (logOpen || now) { const stick = P.log.scrollTop + P.log.clientHeight >= P.log.scrollHeight - 8; P.log.textContent = d.log || "(empty)"; if (stick) P.log.scrollTop = P.log.scrollHeight; }
    timer = setTimeout(tick, d.live ? 1000 : 5000);
  }
  tick(true);
}
export function unmount() { alive = false; clearTimeout(timer); }
