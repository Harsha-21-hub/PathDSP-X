// History: every prediction a signed-in user has run, newest first. Open one again, delete one or clear them all.
import { get, del, post, qs } from "./api.js";
import { el, clear, msg, spinner, empty, toast, confirmDialog } from "./ui.js";
import { auth, open as signIn, avatar, shrink, uploadAvatar, peek } from "./auth.js";

let offAuth = null, alive = false;
const when = (t) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const f3 = (v) => (v === null || v === undefined ? "–" : Number(v).toFixed(3));

export async function mount(root) {
  alive = true;
  const wrap = el("div", { class: "wrap" });
  root.className = "page page-enter"; root.append(wrap);
  const prof = el("div");
  wrap.append(el("header", { class: "page-head" }, el("h1", { text: "History" }),
    el("p", { class: "lede", text: "Every prediction you run while signed in, newest first. Open one to see it again with its full explanation." })));
  const body = el("div"); wrap.append(prof, body);
  profBox = prof;
  offAuth = auth.on(() => alive && paint());
  if (auth.user === null) await auth.refresh(); else paint();

  async function paint() {
    paintProfile();
    if (!auth.user) {
      clear(body).append(empty("Sign in to keep your predictions",
        "Your account and history are kept safely in the PathDSP-X account database. Passwords are never stored as plain text.",
        el("button", { class: "btn primary", type: "button", text: "Sign in or create an account", onclick: () => signIn("in") })));
      return;
    }
    clear(body).append(spinner("Loading your history"));
    let rows;
    try { rows = await get("/history"); } catch (e) { clear(body).append(msg(e.message, "warn")); return; }
    if (!alive) return;
    if (!rows.length) {
      clear(body).append(empty("No predictions yet", `Signed in as ${auth.user}. Run a prediction and it appears here.`,
        el("a", { class: "btn primary", href: "#/predict", text: "Run a prediction" })));
      return;
    }
    const list = el("ol", { class: "hist" });
    const count = el("p", { class: "sub" });
    const setCount = () => { count.textContent = `${list.children.length} prediction${list.children.length === 1 ? "" : "s"}, signed in as ${auth.user}.`; };
    rows.forEach((h) => {
      const href = "#/predict?" + qs({ h: h.id, model: h.model, drug: h.drug, cell: h.cell });   // opens the stored answer
      const call = (h.label || "").toLowerCase();
      const li = el("li", { class: "hist-row" },
        el("a", { class: "hist-main", href },
          el("span", { class: "hist-pair" }, el("b", { text: (h.drug || "").replace(" (-)", "") }), el("span", { text: " on " }), el("b", { text: h.cell_name || h.cell })),
          el("span", { class: "hist-meta", text: `${h.model_label || h.model}  ·  ${when(h.at)}` })),
        el("span", { class: "hist-val" }, el("b", { text: f3(h.pred) }), el("span", { text: (h.lo != null && h.hi != null) ? `${h.unit || ""}  ${f3(h.lo)} to ${f3(h.hi)}` : (h.unit || "") })),
        el("span", { class: "hist-call" + (call === "sensitive" ? " is-s" : ""), text: h.label || "" }),
        el("button", { class: "icon-btn", type: "button", "aria-label": `Delete ${h.drug} on ${h.cell_name || h.cell}`, title: "Delete",
          html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg>',
          onclick: async () => {
            try { await del("/history/" + h.id); li.remove(); setCount(); if (!list.children.length) paint(); }
            catch (e) { toast(e.message, 6000); }
          } }));
      list.append(li);
    });
    setCount();
    const clearAll = el("button", { class: "btn small", type: "button", text: "Clear the history", onclick: async () => {
      if (!(await confirmDialog("Clear the whole history?", `This deletes all ${list.children.length} saved predictions for ${auth.user}. It cannot be undone.`, "Clear the history"))) return;
      try { await del("/history"); toast("History cleared"); paint(); } catch (e) { toast(e.message, 6000); }
    } });
    const out = el("button", { class: "btn small", type: "button", text: "Sign out", onclick: () => auth.signOut() });
    clear(body).append(el("div", { class: "hist-bar" }, count, el("div", { class: "row" }, clearAll, out)), list);
  }
}

// the profile: avatar, name and email, with two actions: the photo, and Edit profile (a box with the details)
let profBox = null;
function paintProfile() {
  const host = profBox; if (!host) return;
  clear(host);
  if (!auth.user) return;
  const me = auth.me;
  const pick = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true });
  const busy = (on) => host.querySelectorAll("button").forEach((b) => { b.disabled = on; });
  pick.addEventListener("change", async () => {
    const f = pick.files && pick.files[0]; pick.value = ""; if (!f) return;
    busy(true);
    try { auth.set(await uploadAvatar(await shrink(f))); toast("Photo saved"); }
    catch (e) { toast(e.message, 6000); busy(false); }
  });
  host.append(el("section", { class: "profile", "aria-label": "Your profile" },
    avatar(me, "avatar avatar-big"),
    el("div", { class: "profile-main" },
      el("b", { class: "profile-name", text: me.full_name || me.name }),
      el("span", { class: "profile-user", text: me.email || "@" + me.name }),
      el("div", { class: "row profile-acts" },
        el("button", { class: "btn small", type: "button", text: me.avatar ? "Change photo" : "Add a photo", onclick: () => pick.click() }),
        me.avatar ? el("button", { class: "btn small", type: "button", text: "Remove photo", onclick: async () => {
          busy(true); try { auth.set(await del("/auth/avatar")); toast("Photo removed. Your initials are your avatar again."); } catch (e) { toast(e.message, 6000); busy(false); } } }) : null,
        el("button", { class: "btn small", type: "button", text: "Edit profile", onclick: editProfile }),
        el("button", { class: "btn small danger", type: "button", text: "Delete account", onclick: deleteAccount }),
        pick))));
}

// (7 Dec) Delete account: its own box, only with the account's password, and it cannot be undone
function deleteAccount() {
  if (!auth.me) return;
  const pwIn = el("input", { class: "input", id: "da-pw", type: "password", maxlength: "128", autocomplete: "current-password" });
  const err = el("p", { class: "auth-err", role: "alert" });
  const go = el("button", { class: "btn danger", type: "submit", text: "Delete my account" });
  const cancel = el("button", { class: "btn", type: "button", text: "Cancel", onclick: () => d.close() });
  const form = el("form", { class: "auth-form", novalidate: true },
    el("label", { class: "field", for: "da-pw" }, el("span", { class: "label", text: "Password" }), peek(pwIn, "password")),
    err, el("div", { class: "row" }, cancel, go));
  const d = el("dialog", { class: "dlg profile-dlg", "aria-labelledby": "da-h" },
    el("h3", { id: "da-h", text: "Delete account" }),
    el("p", { class: "note", text: "This deletes your account, your saved predictions and your photo for good. It cannot be undone. Write your password to confirm." }),
    form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    if (!pwIn.value) { err.textContent = "Write your password to delete the account."; pwIn.focus(); return; }
    go.disabled = true; go.textContent = "Deleting…";
    try {
      await post("/auth/delete", { password: pwIn.value });
      d.close(); await auth.refresh(); toast("Your account was deleted"); location.hash = "#/";
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = "Delete my account"; }
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal(); pwIn.focus();
}

// Edit profile: full name, email and date of birth in a box; Save keeps them, Cancel or Escape leaves them as they were
function editProfile() {
  const me = auth.me; if (!me) return;
  const today = new Date().toISOString().slice(0, 10);
  const fullIn = el("input", { class: "input", id: "pe-full", value: me.full_name || "", maxlength: "60", autocomplete: "name", spellcheck: "false" });
  const mailIn = el("input", { class: "input", id: "pe-mail", type: "email", value: me.email || "", maxlength: "254", autocomplete: "email", spellcheck: "false", autocapitalize: "off" });
  const dobIn = el("input", { class: "input", id: "pe-dob", type: "date", min: "1900-01-01", max: today, autocomplete: "bday" });
  const err = el("p", { class: "auth-err", role: "alert" });
  const save = el("button", { class: "btn primary", type: "submit", text: "Save" });
  const cancel = el("button", { class: "btn", type: "button", text: "Cancel", onclick: () => d.close() });
  // change the password: the current one, then the new one
  const oldIn = el("input", { class: "input", id: "pe-old", type: "password", maxlength: "128", autocomplete: "current-password" });
  const newIn = el("input", { class: "input", id: "pe-new", type: "password", maxlength: "128", autocomplete: "new-password" });
  const pwErr = el("p", { class: "auth-err", role: "alert" });
  const pwGo = el("button", { class: "btn", type: "button", text: "Change password" });
  const pwBox = el("div", { class: "pe-pw", hidden: true },
    el("label", { class: "field", for: "pe-old" }, el("span", { class: "label", text: "Current password" }), peek(oldIn, "current password")),
    el("label", { class: "field", for: "pe-new" }, el("span", { class: "label", text: "New password" }), peek(newIn, "new password")),
    el("p", { class: "hint", text: "At least 8 characters. Other browsers signed in to this account are signed out." }),
    pwErr, el("div", { class: "row" }, pwGo));
  const pwOpen = el("button", { class: "btn ghost pe-pw-open", type: "button", text: "Change password", onclick: () => { pwBox.hidden = false; pwOpen.hidden = true; oldIn.focus(); } });
  pwGo.addEventListener("click", async () => {
    pwErr.textContent = "";
    if (!oldIn.value) { pwErr.textContent = "Write your current password."; oldIn.focus(); return; }
    if (newIn.value.length < 8) { pwErr.textContent = "Use a new password of at least 8 characters."; newIn.focus(); return; }
    pwGo.disabled = true; pwGo.textContent = "Changing…";
    try { auth.set(await post("/auth/password", { old: oldIn.value, password: newIn.value })); toast("Password changed"); d.close(); }
    catch (x) { pwErr.textContent = x.message; pwGo.disabled = false; pwGo.textContent = "Change password"; }
  });
  [oldIn, newIn].forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); pwGo.click(); } }));
  const form = el("form", { class: "auth-form", novalidate: true },
    el("label", { class: "field", for: "pe-full" }, el("span", { class: "label", text: "Full name" }), fullIn),
    el("label", { class: "field", for: "pe-mail" }, el("span", { class: "label", text: "Email" }), mailIn),
    el("label", { class: "field", for: "pe-dob" }, el("span", { class: "label", text: "Date of birth" }), dobIn),
    el("p", { class: "hint", text: me.has_dob ? "Your date of birth is saved. Pick it again only to change it." : "Add it so you can reset your password if you forget it." }),
    err, el("div", { class: "row" }, cancel, save),
    el("div", { class: "pe-sep" }), pwOpen, pwBox);
  const d = el("dialog", { class: "dlg profile-dlg", "aria-labelledby": "pe-h" },
    el("h3", { id: "pe-h", text: "Edit profile" }), el("p", { class: "note", text: "Your name, email and date of birth." }), form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    const full = fullIn.value.trim().replace(/\s+/g, " ");
    if (!/^[\p{L}][\p{L}\p{M} .'\-]{0,59}$/u.test(full)) { err.textContent = "Write your full name with letters, spaces, dots, apostrophes or dashes."; fullIn.focus(); return; }
    const body = { full_name: full };
    const mail = mailIn.value.trim().toLowerCase();
    if (mail !== (me.email || "") || dobIn.value) { body.email = mail === (me.email || "") ? "" : mail; body.dob = dobIn.value || ""; }
    save.disabled = true; save.textContent = "Saving…";
    try { auth.set(await post("/auth/profile", body)); toast("Profile saved"); d.close(); }
    catch (x) { err.textContent = x.message; save.disabled = false; save.textContent = "Save"; }
  });
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal(); fullIn.focus();
}

export function unmount() { alive = false; profBox = null; offAuth && offAuth(); offAuth = null; }
