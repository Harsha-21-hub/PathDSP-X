// Small building blocks shared by every page: elements, stat bands, tables, tabs, pickers, messages.

export function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") { for (const [p, x] of Object.entries(v)) p.startsWith("--") ? node.style.setProperty(p, x) : (node.style[p] = x); }
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}
export const clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- formatting
export function hms(sec) {
  if (sec === null || sec === undefined || !isFinite(sec)) return "–";
  sec = Math.round(Math.max(0, sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : (m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`);
}
export function fmt(v, f) {
  if (v === null || v === undefined || v === "") return "–";
  if (typeof v !== "number") return String(v);
  if (!isFinite(v)) return "–";
  switch (f) {
    case "int": return Math.round(v).toLocaleString("en-US");
    case "f2": return v.toFixed(2);
    case "f3": return v.toFixed(3);
    case "pct0": return v.toFixed(0) + " %";
    case "hms": return hms(v);
    case "sci": return v.toExponential(2);
    case "text": return Number.isInteger(v) ? String(v) : v.toFixed(4);
    default: return v.toFixed(4);
  }
}

// ---------------------------------------------------------------- pieces
export function band(tiles) {
  return el("dl", { class: "band" }, tiles.map((t) =>
    el("div", { class: (t.key ? "is-key " : "") + (t.accent ? "is-accent" : "") },
      el("dt", { text: t.label }), el("dd", null, el("div", { class: "v", text: t.value }), t.sub ? el("div", { class: "s", text: t.sub }) : null))));
}
export const facts = (items, plain = false) => el("ul", { class: "facts" + (plain ? " plain" : "") }, (items || []).filter(Boolean).map((t) => el("li", { text: t })));
export const note = (text) => el("p", { class: "note", text });
export const notes = (list) => el("div", null, (list || []).map(note));
export const msg = (text, kind = "") => el("div", { class: "msg " + kind, role: kind === "warn" ? "alert" : null, text });
export const spinner = (text = "Loading") => el("div", { class: "spin", role: "status" }, el("i"), el("i"), el("i"), /[.…!?]$/.test(text) ? text : text + "…");
export function empty(title, text, action) {
  return el("div", { class: "empty" }, el("h3", { text: title }), el("p", { text }), action ? el("p", { style: { marginTop: "16px" } }, action) : null);
}
export function stateChip(state) {
  const live = ["starting", "loading", "running", "explaining"].includes(state);
  return el("span", { class: "state" + (live ? " live" : "") }, el("i", { class: "well" + (live ? " live" : (state === "finished" || state === "imported" ? " on" : "")) }), state);
}
export function fig(title, sub, body) {
  return el("div", { class: "fig" }, el("h4", { text: title }), sub ? el("p", { text: sub }) : null, body);
}
export function fold(title, body, open = false) {
  const d = el("details", { class: "fold", open });
  d.append(el("summary", { text: title }), el("div", { class: "fold-body" }, body));
  return d;
}
export function lazyFold(title, load) {
  const body = el("div");
  const d = fold(title, body);
  let done = false;
  d.addEventListener("toggle", async () => {
    if (!d.open || done) return;
    done = true; body.append(spinner());
    try { const node = await load(); clear(body).append(node); } catch (e) { clear(body).append(msg(e.message, "warn")); done = false; }
  });
  return d;
}

// ---------------------------------------------------------------- table (click a heading to sort)
export function table(t, opt = {}) {
  if (!t || !t.rows || !t.rows.length) return el("p", { class: "note", text: opt.empty || "Nothing to show yet." });
  const isNum = t.columns.map((c, i) => t.rows.some((r) => typeof r[i] === "number"));
  let sortCol = -1, asc = false, rows = t.rows.slice();
  const wrap = el("div", { class: "tbl-wrap", "data-lenis-prevent": true, style: opt.height ? { maxHeight: opt.height + "px" } : null });
  const tbody = el("tbody");
  const ths = t.columns.map((c, i) => el("th", { class: isNum[i] ? "r" : "", scope: "col", tabindex: "0", text: c.label,
    onclick: () => sort(i), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sort(i); } } }));
  function cell(v, c, i) {
    if (c.fmt && c.fmt.startsWith("bar:") && typeof v === "number") {
      const max = Number(c.fmt.slice(4)) || 1;
      return el("td", null, el("span", { class: "cellbar" }, el("i", null, el("b", { style: { width: Math.min(100, 100 * v / max) + "%" } })), `${v} / ${max}`));
    }
    const text = fmt(v, c.fmt);
    const td = el("td", { class: isNum[i] ? "r" : "", text });
    if (typeof v === "string" && v.length > 34) td.title = v;
    if (opt.gain && opt.gain.includes(c.key) && typeof v === "number" && v > 0) td.classList.add("pos");
    return td;
  }
  function draw() {
    clear(tbody).append(...rows.slice(0, opt.limit || 2000).map((r) => el("tr", null, r.map((v, i) => cell(v, t.columns[i], i)))));
    ths.forEach((th, i) => { if (i === sortCol) th.setAttribute("aria-sort", asc ? "ascending" : "descending"); else th.removeAttribute("aria-sort"); });
  }
  function sort(i) {
    asc = sortCol === i ? !asc : !isNum[i];
    sortCol = i;
    rows.sort((a, b) => {
      const x = a[i], y = b[i];
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      const d = (typeof x === "number" && typeof y === "number") ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return asc ? d : -d;
    });
    draw();
  }
  draw();
  wrap.append(el("table", { class: "tbl" }, el("thead", null, el("tr", null, ths)), tbody));
  return wrap;
}

// ---------------------------------------------------------------- choices
export function seg(options, value, onChange, opt = {}) {
  const box = el("div", { class: "seg" + (opt.wrap ? " wrapy" : ""), role: "group", "aria-label": opt.label || null });
  const multi = !!opt.multi;
  let cur = multi ? new Set(value || []) : value;
  options.forEach((o) => {
    const b = el("button", { type: "button", text: o.label, title: o.title || null, disabled: o.disabled || null,
      "aria-pressed": String(multi ? cur.has(o.key) : cur === o.key),
      onclick: () => {
        if (multi) { cur.has(o.key) ? cur.delete(o.key) : cur.add(o.key); } else { if (cur === o.key) return; cur = o.key; }
        [...box.children].forEach((c, i) => c.setAttribute("aria-pressed", String(multi ? cur.has(options[i].key) : cur === options[i].key)));
        onChange(multi ? options.map((x) => x.key).filter((k) => cur.has(k)) : cur);
      } });
    box.append(b);
  });
  return box;
}
export function toggle(label, checked, onChange, opt = {}) {
  const input = el("input", { type: "checkbox", checked: checked || null, disabled: opt.disabled || null, onchange: () => onChange(input.checked) });
  const lab = el("label", { class: "switch", title: opt.title || null }, input, el("i"), el("span", { text: label }));
  if (opt.help) lab.append(help(opt.help));
  return lab;
}
export function help(text) {
  return el("button", { class: "help", type: "button", "aria-label": text, "data-tip": text, text: "?" });
}
export function field(label, control, helpText) {
  const id = "f" + Math.random().toString(36).slice(2, 9);
  if (control.matches && control.matches("input,select")) control.id = id;
  return el("div", { class: "field" }, el("label", { for: id }, label, helpText ? help(helpText) : null), control);
}
export function select(options, value, onChange) {
  const s = el("select", { class: "input", onchange: () => onChange(options[s.selectedIndex].key) },
    options.map((o) => el("option", { text: o.label, selected: o.key === value || null })));
  return s;
}
export function number(value, min, max, step, onChange) {
  const i = el("input", { class: "input num", type: "number", value, min, max, step, inputmode: "decimal",
    onchange: () => { let v = Number(i.value); if (!isFinite(v)) v = value; v = Math.min(max, Math.max(min, v)); i.value = v; onChange(v); } });
  return i;
}

// searchable picker: type any words, every word must match
export function combo({ items, value, onChange, placeholder, noun, label }) {
  let cur = items.find((x) => x.id === value) || items[0] || null;
  let open = false, shown = items, active = 0;
  const root = el("div", { class: "combo" });
  const btn = el("button", { class: "input combo-btn", type: "button", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-label": label });
  const pop = el("div", { class: "combo-pop", hidden: true });
  const input = el("input", { type: "text", placeholder, "aria-label": "Search " + noun, autocomplete: "off", spellcheck: "false" });
  const list = el("ul", { class: "combo-list", role: "listbox", "data-lenis-prevent": true });
  const count = el("div", { class: "combo-count" });
  pop.append(input, list, count);
  root.append(btn, pop);
  const paintBtn = () => { clear(btn).append(el("b", { text: cur ? cur.name : "Choose" }), el("span", { text: cur ? cur.sub || "" : "" })); };
  function paintList() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    shown = words.length ? items.filter((x) => words.every((w) => x.text.includes(w))) : items;
    active = Math.max(0, Math.min(active, shown.length - 1));
    clear(list).append(...shown.slice(0, 400).map((x, i) => el("li", { role: "option", "aria-selected": String(i === active), class: cur && x.id === cur.id ? "is-current" : "",
      onmousedown: (e) => { e.preventDefault(); choose(x); }, onmousemove: () => { if (active !== i) { active = i; mark(); } } },
      el("b", { text: x.name }), el("span", { text: x.sub || "" }))));
    count.textContent = words.length ? (shown.length ? `${shown.length} of ${items.length} ${noun} match` : `No ${noun} match. Try a shorter word.`) : `${items.length} ${noun}`;
  }
  const mark = () => [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
  function setOpen(v) {
    open = v; pop.hidden = !v; btn.setAttribute("aria-expanded", String(v));
    if (v) { input.value = ""; active = Math.max(0, items.indexOf(cur)); paintList(); input.focus(); const li = list.children[active]; li && li.scrollIntoView({ block: "nearest" }); }
  }
  function choose(x) { cur = x; paintBtn(); setOpen(false); btn.focus(); onChange(x.id); }
  btn.addEventListener("click", () => setOpen(!open));
  input.addEventListener("input", () => { active = 0; paintList(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))); mark(); const li = list.children[active]; li && li.scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter") { e.preventDefault(); shown[active] && choose(shown[active]); }
    else if (e.key === "Escape") { setOpen(false); btn.focus(); }
  });
  input.addEventListener("blur", () => setTimeout(() => open && setOpen(false), 120));
  paintBtn();
  root.value = () => (cur ? cur.id : null);
  root.item = () => cur;
  root.set = (id) => { const x = items.find((i) => i.id === id); if (x) { cur = x; paintBtn(); } };
  return root;
}

export function tabs(list, current, onChange) {
  const bar = el("div", { class: "tabs", role: "tablist" });
  list.forEach((t) => bar.append(el("button", { type: "button", role: "tab", "aria-selected": String(t.key === current), text: t.label,
    onclick: () => { [...bar.children].forEach((b, i) => b.setAttribute("aria-selected", String(list[i].key === t.key))); onChange(t.key); } })));
  return bar;
}

export function progress(label, frac, text, wellsMax = 0) {
  const p = el("div", { class: "prog" }, el("header", null, el("span", { text: label }), el("span", { text })));
  const m = /^(\d+)\/(\d+)$/.exec(text || "");
  if (wellsMax && m && Number(m[2]) <= wellsMax && Number(m[2]) > 0) {
    p.append(el("div", { class: "wells", role: "img", "aria-label": `${m[1]} of ${m[2]}` }, Array.from({ length: Number(m[2]) }, (_, i) => el("i", { class: "well" + (i < Number(m[1]) ? " on" : "") }))));
  } else {
    p.append(el("div", { class: "bar", role: "progressbar", "aria-valuenow": Math.round(100 * frac), "aria-valuemin": "0", "aria-valuemax": "100" }, el("b", { style: { width: Math.max(0, Math.min(100, 100 * frac)) + "%" } })));
  }
  return p;
}

export function toast(text, ms = 4200) {
  const t = el("div", { class: "toast", text });
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), ms);
}
export function confirmDialog(title, text, actionLabel) {
  return new Promise((resolve) => {
    const d = el("dialog", { class: "dlg" }, el("h3", { text: title }), el("p", { class: "note", text }),
      el("div", { class: "row" }, el("button", { class: "btn small", type: "button", text: "Keep it", onclick: () => { d.close(); resolve(false); } }),
        el("button", { class: "btn small primary", type: "button", text: actionLabel, onclick: () => { d.close(); resolve(true); } })));
    d.addEventListener("close", () => d.remove());
    document.body.append(d); d.showModal();
  });
}

// one shared tooltip: any element with data-tip, plus charts calling tip.show()
const tipEl = () => document.getElementById("tip");
export const tip = {
  show(html, x, y) {
    const t = tipEl(); t.innerHTML = html; t.classList.add("on");
    const r = t.getBoundingClientRect();
    t.style.left = Math.max(8, Math.min(window.innerWidth - r.width - 8, x + 14)) + "px";
    t.style.top = Math.max(8, (y + 16 + r.height > window.innerHeight ? y - r.height - 12 : y + 16)) + "px";
  },
  hide() { tipEl().classList.remove("on"); },
};
document.addEventListener("pointerover", (e) => { const h = e.target.closest && e.target.closest("[data-tip]"); if (h) { const r = h.getBoundingClientRect(); tip.show(esc(h.dataset.tip), r.left, r.bottom - 8); } });
document.addEventListener("pointerout", (e) => { if (e.target.closest && e.target.closest("[data-tip]")) tip.hide(); });
document.addEventListener("focusin", (e) => { const h = e.target.closest && e.target.closest("[data-tip]"); if (h) { const r = h.getBoundingClientRect(); tip.show(esc(h.dataset.tip), r.left, r.bottom - 8); } });
document.addEventListener("focusout", () => tip.hide());

export const runLabel = (r) => `${r.short}  ${r.tag}  ${r.data}  ${r.schemes.join(", ")}` + (r.note ? `  (${r.note})` : "");
export function runSelect(runs, value, onChange) {
  return select(runs.map((r) => ({ key: r.id, label: (["starting", "loading", "running", "explaining"].includes(r.state) ? "● " : "") + runLabel(r) + (r.state !== "finished" && r.state !== "imported" ? `  [${r.state}]` : "") })), value, onChange);
}
export const download = (href, label) => el("a", { class: "btn small", href, download: "", text: label });
