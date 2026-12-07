// The selection pill in the top bars (6 Dec, rewritten): one real glass pill (an element, bent by glass.js like every
// other glass surface) that sits exactly on the open tab and glides to the tab under the pointer with a small liquid
// overshoot. The tab names stay real text above it, so there is never a second, ghost copy of a word.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pills = new Set();

// strip: the element holding the links; links(): the links; current(): the resting link, or null (the pill then hides)
export function makeLens(strip, { links, current }) {
  const pill = document.createElement("span");
  pill.className = "tab-pill";
  pill.setAttribute("aria-hidden", "true");
  strip.classList.add("has-pill");
  strip.prepend(pill);

  let hover = null, box = null;
  const rectOf = (el) => {
    const r = el.getBoundingClientRect(), s = strip.getBoundingClientRect();
    return { x: r.left - s.left + strip.scrollLeft, y: r.top - s.top + strip.scrollTop, w: r.width, h: r.height };
  };

  function place(animate) {
    const el = hover || current();
    if (!el || !el.isConnected || el.offsetParent === null) { pill.classList.remove("on"); return; }
    const t = rectOf(el);
    const from = box && pill.classList.contains("on") ? box : null;
    pill.style.width = t.w + "px"; pill.style.height = t.h + "px";
    pill.style.left = t.x + "px"; pill.style.top = t.y + "px";
    if (animate && from && !reduced && (from.x !== t.x || from.w !== t.w)) {
      // FLIP: start where it was (moved and stretched back), then let it flow to the new tab
      pill.style.transition = "none";
      pill.style.transform = `translateX(${from.x - t.x}px) scaleX(${from.w / t.w})`;
      pill.getBoundingClientRect();
      pill.style.transition = "";
      pill.style.transform = "";
    } else pill.style.transform = "";
    pill.classList.add("on");
    box = t;
  }

  strip.addEventListener("pointerover", (e) => {
    const a = e.target.closest && e.target.closest("a");
    if (a && strip.contains(a) && links().includes(a) && a !== hover) { hover = a; place(true); }
  });
  strip.addEventListener("pointerleave", () => { hover = null; place(true); });
  strip.addEventListener("focusin", (e) => { if (links().includes(e.target)) { hover = e.target; place(true); } });
  strip.addEventListener("focusout", () => { hover = null; place(true); });
  strip.addEventListener("pointerdown", () => pill.classList.add("press"));
  window.addEventListener("pointerup", () => pill.classList.remove("press"));
  new ResizeObserver(() => place(false)).observe(strip);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => place(false));
  const api = { refresh: () => place(true) };
  pills.add(api);
  place(false);
  return api;
}

export function refreshLenses() { pills.forEach((p) => p.refresh()); }
