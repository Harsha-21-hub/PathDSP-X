// Ctrl+K (or Cmd+K): jump to any page, drug or cell line.
import { get, qs } from "./api.js";
import { el, clear } from "./ui.js";

let box = null, data = null;
const PAGES = [
  { name: "Home", sub: "the 3-D story", go: "#/" }, { name: "Predict", sub: "a drug and a cell line", go: "#/predict" },
  { name: "Results", sub: "held-out scores", go: "#/results" }, { name: "Sensitivity map", sub: "one drug, every cell line", go: "#/map" },
  { name: "Train", sub: "admin", go: "#/train", admin: true }, { name: "Live", sub: "admin", go: "#/live", admin: true },
];
async function load() {
  if (data) return data;
  try {
    const models = await get("/models");
    const m = models.filter((x) => x.pick).sort((a, b) => a.pick_order - b.pick_order)[0] || models[0];
    if (!m) return (data = { model: null, drugs: [], cells: [] });
    const o = await get("/predict/options?" + qs({ model: m.id }));
    data = { model: m.id, drugs: o.drugs, cells: o.cells };
  } catch (e) { data = { model: null, drugs: [], cells: [] }; }
  return data;
}
function close() { if (box) { box.remove(); box = null; } }
export async function open() {
  if (box) return close();
  const input = el("input", { type: "text", placeholder: "Search pages, drugs and cell lines…", "aria-label": "Search", autocomplete: "off", spellcheck: "false" });
  const list = el("ul", { class: "pal-list", role: "listbox", "data-lenis-prevent": true });
  const hint = el("p", { class: "pal-hint", text: "↑ ↓ to move · Enter to open · Esc to close" });
  box = el("div", { class: "pal", role: "dialog", "aria-modal": "true", "aria-label": "Search" }, el("div", { class: "pal-card" }, input, list, hint));
  box.addEventListener("mousedown", (e) => { if (e.target === box) close(); });
  document.body.append(box);
  input.focus();
  let items = [], active = 0;
  const admin = document.documentElement.dataset.admin === "on";
  const paint = () => {
    const w = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const pages = PAGES.filter((p) => (!p.admin || admin) && w.every((x) => (p.name + " " + p.sub).toLowerCase().includes(x))).map((p) => ({ kind: "Page", name: p.name, sub: p.sub, go: p.go }));
    const d = data || { drugs: [], cells: [] };
    const drugs = w.length ? d.drugs.filter((x) => w.every((q) => x.text.includes(q))).slice(0, 8).map((x) => ({ kind: "Drug", name: x.name, sub: x.sub, go: "#/predict?" + qs({ model: d.model, drug: x.id }) })) : [];
    const cells = w.length ? d.cells.filter((x) => w.every((q) => x.text.includes(q))).slice(0, 8).map((x) => ({ kind: "Cell line", name: x.name, sub: x.sub, go: "#/predict?" + qs({ model: d.model, cell: x.id }) })) : [];
    items = pages.concat(drugs, cells); active = Math.min(active, Math.max(0, items.length - 1));
    clear(list).append(...items.map((it, i) => el("li", { role: "option", "aria-selected": String(i === active), onmousedown: (e) => { e.preventDefault(); go(it); }, onmousemove: () => { active = i; mark(); } },
      el("small", { text: it.kind }), el("b", { text: it.name }), el("span", { text: it.sub || "" }))));
    if (!items.length) list.append(el("li", { class: "pal-none", text: data ? "Nothing matches. Try a shorter word." : "Loading drugs and cell lines…" }));
  };
  const mark = () => [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
  const go = (it) => { close(); location.hash = it.go; };
  input.addEventListener("input", () => { active = 0; paint(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, Math.min(items.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); items[active] && go(items[active]); }
  });
  paint();
  await load();
  if (box) paint();
}
