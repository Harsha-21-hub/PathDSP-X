// Accounts: sign in, create an account, sign out. Accounts and history live in the account database (MongoDB Atlas online, or SQLite on this computer).
import { get, post } from "./api.js";
import { el, toast } from "./ui.js";

const subs = new Set();
export const auth = {
  user: null,                                   // the signed-in name, or null
  me: null,                                     // { name, full_name, initials, avatar } when signed in
  admin: false,                                 // the server says this visitor may use the admin tools
  on(fn) { subs.add(fn); return () => subs.delete(fn); },
  async refresh() {
    try { setMe(await get("/auth/me")); } catch (e) { setMe(null); }
    return auth.user;
  },
  set(me) { setMe(me); },
  async signOut() {
    try { await post("/auth/logout"); } catch (e) { /* the cookie goes anyway */ }
    setMe({ name: null, admin: auth.admin }); toast("Signed out");
  },
  open,
};
function setMe(me) {
  auth.user = (me && me.name) || null;
  auth.me = auth.user ? me : null;
  if (me && typeof me.admin === "boolean") auth.admin = me.admin;
  paint();
}

// the round avatar: the photo when there is one, else the initials of the full name (Sorra Sri Harsha -> SSH)
export function avatar(me, cls = "avatar") {
  const a = el("b", { class: cls, "aria-hidden": "true" });
  if (me && me.avatar) a.append(el("img", { src: me.avatar, alt: "", decoding: "async" }));
  else { const t = (me && me.initials) || "?"; a.textContent = t; a.dataset.n = String(t.length); }
  return a;
}
export function repaint() { paint(); }
function paint() {
  document.documentElement.dataset.user = auth.user ? "in" : "out";
  document.documentElement.dataset.canAdmin = auth.admin ? "yes" : "no";
  document.querySelectorAll("[data-account]").forEach((b) => {
    const s = b.querySelector("span") || b;
    s.textContent = auth.user ? (auth.me.full_name || auth.user).split(" ")[0] : "Sign in";
    b.setAttribute("aria-label", auth.user ? `Signed in as ${auth.me.full_name || auth.user}. Open your profile and history` : "Sign in or create an account");
    const old = b.querySelector(":scope > .avatar");
    if (old) old.remove();
    b.classList.toggle("has-avatar", !!auth.user);
    if (auth.user) b.prepend(avatar(auth.me));
  });
  subs.forEach((fn) => { try { fn(auth.user); } catch (e) { console.error(e); } });
}

// the account button: signed out it opens the sign-in box, signed in it opens the history
export function accountClick() { if (auth.user) location.hash = "#/history"; else open("in"); }

// a photo for the avatar: redrawn here as a 256 px square WebP, so only a real picture is sent and any hidden data is dropped
export async function shrink(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Pick a PNG, JPEG or WebP photo.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Pick a photo smaller than 15 MB.");
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (e) { throw new Error("This file is not a photo that can be opened."); }
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const k = Math.min(bmp.width, bmp.height), x = c.getContext("2d");
  x.drawImage(bmp, (bmp.width - k) / 2, (bmp.height - k) / 2, k, k, 0, 0, 256, 256); bmp.close && bmp.close();
  const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86)) || await new Promise((r) => c.toBlob(r, "image/png"));
  if (!blob) throw new Error("The photo could not be prepared.");
  return blob;
}
export async function uploadAvatar(blob) {
  const r = await fetch("/api/auth/avatar", { method: "PUT", body: blob, headers: { "content-type": blob.type } });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error((d && d.error) || "The photo was not saved.");
  return d;
}

// a password box with an eye button inside it that shows or hides what was typed
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.6A10 10 0 0 1 12 5.5C18 5.5 21.5 12 21.5 12a17 17 0 0 1-3.1 3.9M6.2 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
export function peek(input, what) {
  const b = el("button", { class: "pw-eye", type: "button", "aria-label": `Show ${what}`, "aria-pressed": "false", title: `Show ${what}`, html: EYE });
  b.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    b.innerHTML = show ? EYE_OFF : EYE;
    b.setAttribute("aria-pressed", String(show));
    b.setAttribute("aria-label", `${show ? "Hide" : "Show"} ${what}`); b.title = `${show ? "Hide" : "Show"} ${what}`;
    input.focus({ preventScroll: true });
    try { const n = input.value.length; input.setSelectionRange(n, n); } catch (e) { /* not a text box */ }
  });
  return el("span", { class: "pw-wrap" }, input, b);
}

const EMAIL = /^[^@\s]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;
const today = () => new Date().toISOString().slice(0, 10);

// the account box (a native modal dialog: focus stays inside, Escape closes it), in three modes:
//   in     sign in with the email (or the user name of an older account) and the password
//   up     create an account: full name, email, password, date of birth, a photo and the admin PIN (both optional)
//   reset  forgot password: the email and the date of birth set a new password at once
export function open(mode = "in") {
  return new Promise((resolve) => {
    let m = mode, photo = null;
    const inp = (id, attrs) => el("input", { class: "input", id, spellcheck: "false", ...attrs });
    const row = (id, label, input, hint) => {
      const r = el("div", { class: "auth-row" }, el("label", { class: "field", for: id }, el("span", { class: "label", text: label }), input));
      if (hint) r.append(el("p", { class: "hint", text: hint }));
      return r;
    };
    const full = inp("au-full", { name: "name", autocomplete: "name", maxlength: "60" });
    const email = inp("au-email", { name: "email", type: "email", autocomplete: "email", maxlength: "254", autocapitalize: "off", inputmode: "email" });
    const pw = inp("au-pw", { name: "password", type: "password", maxlength: "128" });
    const dob = inp("au-dob", { name: "bday", type: "date", autocomplete: "bday", min: "1900-01-01", max: today() });
    const pin = inp("au-pin", { name: "admin-pin", type: "password", inputmode: "numeric", autocomplete: "off", maxlength: "32" });
    const pick = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true });
    const face = el("b", { class: "avatar", "aria-hidden": "true", text: "?" });
    const photoBtn = el("button", { class: "btn small", type: "button", text: "Add a photo", onclick: () => pick.click() });
    const photoRow = el("div", { class: "auth-row auth-photo" }, face,
      el("div", null, el("span", { class: "label", text: "Photo (optional)" }), el("p", { class: "hint", text: "Without one, your initials are your avatar: Sorra Sri Harsha shows as SSH." }), photoBtn, pick));
    const rows = {
      full: row("au-full", "Full name", full),
      email: row("au-email", "Email", email),
      pw: row("au-pw", "Password", peek(pw, "password")),
      dob: row("au-dob", "Date of birth", dob, "Used only to reset your password if you forget it."),
      pin: row("au-pin", "Admin access PIN (optional)", peek(pin, "PIN"), "Only for the team. Leave it empty for a normal account."),
    };
    const trap = el("input", { id: "au-web", name: "website", type: "text", tabindex: "-1", autocomplete: "off" });   /* left empty by people, filled by bots */
    const err = el("p", { class: "auth-err", role: "alert" });
    const head = el("h3", { id: "au-h" }), sub = el("p", { class: "note" });
    const go = el("button", { class: "btn primary", type: "submit" });
    const swap = el("button", { class: "btn ghost", type: "button", onclick: () => set(m === "in" ? "up" : "in") });
    const forgot = el("button", { class: "btn ghost auth-forgot", type: "button", text: "Forgot your password?", onclick: () => set("reset") });
    const form = el("form", { class: "auth-form", novalidate: true },
      el("div", { class: "auth-trap", "aria-hidden": "true" }, el("label", { for: "au-web", text: "Website" }), trap),
      rows.full, photoRow, rows.email, rows.dob, rows.pw, rows.pin, forgot, err, el("div", { class: "row" }, go, swap));
    const close = el("button", { class: "icon-btn auth-x", type: "button", "aria-label": "Close", html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>', onclick: () => d.close() });
    const d = el("dialog", { class: "dlg auth", "aria-labelledby": "au-h" }, close, head, sub, form);
    const T = {
      in: ["Sign in", "Signed in, every prediction you run is kept in your history.", "Sign in", "New here? Create an account"],
      up: ["Create an account", "Your account and history are kept safely in the PathDSP-X account database.", "Create account", "Have an account? Sign in"],
      reset: ["Reset your password", "Write the email and the date of birth of your account, then pick a new password.", "Set the new password", "Back to sign in"],
    };
    function set(k) {
      m = k; err.textContent = "";
      [pw, pin].forEach((i) => { if (i.type !== "password") i.parentNode.querySelector(".pw-eye").click(); });   // a new mode starts hidden
      [head.textContent, sub.textContent, go.textContent, swap.textContent] = T[k];
      rows.full.hidden = photoRow.hidden = rows.pin.hidden = k !== "up";
      rows.dob.hidden = k === "in";
      forgot.hidden = k !== "in";
      rows.pw.querySelector(".label").textContent = k === "reset" ? "New password" : "Password";
      email.setAttribute("type", k === "in" ? "text" : "email");          // older accounts sign in with their user name
      pw.setAttribute("autocomplete", k === "in" ? "current-password" : "new-password");
      go.disabled = false;
    }
    pick.addEventListener("change", async () => {
      const f = pick.files && pick.files[0]; pick.value = ""; if (!f) return;
      try {
        photo = await shrink(f);
        const url = URL.createObjectURL(photo);
        face.textContent = ""; face.append(el("img", { src: url, alt: "" })); photoBtn.textContent = "Change photo";
      } catch (x) { err.textContent = x.message; }
    });
    full.addEventListener("input", () => { if (!photo) face.textContent = (full.value.trim().split(/\s+/).slice(0, 3).map((w) => w[0] || "").join("") || "?").toUpperCase(); });
    set(m);
    const fail = (msg, input) => { err.textContent = msg; input && input.focus(); };
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); err.textContent = "";
      const em = email.value.trim(), p = pw.value, f = full.value.trim().replace(/\s+/g, " "), b = dob.value;
      if (m === "up" && !/^[\p{L}][\p{L}\p{M} .'\-]{0,59}$/u.test(f)) return fail("Write your full name with letters, spaces, dots, apostrophes or dashes.", full);
      if (m === "in" && !em) return fail("Write your email.", email);
      if (m !== "in" && !EMAIL.test(em)) return fail("Write a valid email address, like name@example.com.", email);
      if (m !== "in" && p.length < 8) return fail("Use a password of at least 8 characters.", pw);
      if (!p) return fail("Write your password.", pw);
      if (m !== "in" && (!b || b < "1900-01-01" || b > today())) return fail("Pick your date of birth.", dob);
      go.disabled = true; go.textContent = { in: "Signing in…", up: "Creating…", reset: "Saving…" }[m];
      try {
        let r;
        if (m === "in") r = await post("/auth/login", { name: em, password: p });
        else if (m === "reset") r = await post("/auth/reset", { email: em, dob: b, password: p });
        else {
          r = await post("/auth/register", { full_name: f, email: em, password: p, dob: b, admin_pin: pin.value.trim(), website: trap.value });
          if (photo) { try { r = await uploadAvatar(photo); } catch (x) { toast("The account was made, but the photo was not saved: " + x.message, 6000); } }
        }
        setMe(r); d.close();
        toast(m === "in" ? `Signed in as ${r.full_name || r.name}` : m === "reset" ? "Password changed. You are signed in."
          : `Account created${r.admin ? " with admin access" : ""}. Signed in as ${r.full_name || r.name}`);
      } catch (x) { set(m); err.textContent = x.message; }
    });
    d.addEventListener("close", () => { d.remove(); resolve(auth.user); });
    document.body.append(d); d.showModal(); (m === "up" ? full : email).focus();
  });
}
