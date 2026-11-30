/**
 * The plugin inside Zotero: the reader's "Pin for naulon" button, the item pane section that lists an
 * item's pins and checks them, the sign-in through Zotero's local server, and the settings pane's state.
 *
 * Everything Zotero-specific lives here; the rules (what a pin is, how naulon is asked, what a sealed
 * document looks like) live in the pure modules beside it, which are tested on their own.
 *
 * A module Zotero loads runs in a scope without the window's globals, so `bootstrap.js` hands in
 * `Zotero`, `Services` and `Components`, and `fetch`, `crypto` and `Localization` are taken from the
 * main window when they are used.
 */
import { canonicalSentence, gradeOf, makePin, noteOf, pinOf, refusePin, refuseSentence, workKeyOf } from "./pin.mjs";
import { authorizeUrl, discover, exchange, newState, pkce, readCallback, refresh, register } from "./oauth.mjs";
import { check, seal } from "./client.mjs";
import { claimsOf, documentIdOf, entryOf, lockBodyOf, lockNoteOf, lockOf } from "./manuscript.mjs";

const DEFAULT_RESOURCE = "https://gate.naulon.app/_naulon/mcp/account";
const DEFAULT_PORTAL = "https://naulon.app";
const CALLBACK_PATH = "/naulon/oauth";
const FTL = "naulon-zotero.ftl";
const PANE_ID = "naulon-pins";
const LOGIN_ORIGIN = "chrome://naulon";
const LOGIN_REALM = "naulon for Zotero";
const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;
const HTML = "http://www.w3.org/1999/xhtml";

let Z = null;
let S = null;
let C = null;
let plugin = { id: null, rootURI: null };
let pending = null;
let token = { access: null, expiresAt: 0 };
let renewing = null;
let observerID = null;
const refreshers = new Map();
const strings = new Map();

const win = () => Z.getMainWindow();
const fetchFn = (...a) => win().fetch(...a);
const randomBytes = (n) => win().crypto.getRandomValues(new Uint8Array(n));
const resource = () => Z.Prefs.get("naulon.resource") || DEFAULT_RESOURCE;
const portal = () => Z.Prefs.get("naulon.issuer") || DEFAULT_PORTAL;
const log = (msg) => Z.debug(`naulon: ${msg}`);

// Strings used outside a localized document (the reader's popup, notes, the sign-in page), read once.
const STRING_IDS = [
  "naulon-pin-button", "naulon-pinned", "naulon-pin-again", "naulon-pin-no-parent", "naulon-pin-no-work",
  "naulon-pin-too-long", "naulon-pin-empty", "naulon-pin-read-only", "naulon-note-heading", "naulon-note-page", "naulon-note-sentence",
  "naulon-note-grade", "naulon-lock-heading", "naulon-lock-open", "naulon-callback-title", "naulon-callback-ok",
  "naulon-callback-failed", "naulon-callback-expired",
  "naulon-grade-supports", "naulon-grade-partly", "naulon-grade-does_not_support", "naulon-grade-contradicts",
  "naulon-grade-cannot_assess", "naulon-grade-unsettled",
];

async function loadStrings() {
  const l10n = new (win().Localization)([FTL]);
  const values = await l10n.formatValues(STRING_IDS.map((id) => ({ id })));
  STRING_IDS.forEach((id, i) => strings.set(id, values[i] ?? id));
}
const str = (id) => strings.get(id) ?? id;

/** The verdict as one line a person reads in the note, in their language. */
function gradeLine(grade) {
  if (!grade) return undefined;
  if (grade.grade === "cannot_assess" && grade.reason === "unsettled") return str("naulon-grade-unsettled");
  return str(`naulon-grade-${grade.grade}`);
}

const noteLabels = () => ({
  heading: str("naulon-note-heading"),
  page: str("naulon-note-page"),
  sentence: str("naulon-note-sentence"),
  grade: str("naulon-note-grade"),
});

// --- Items and notes ---------------------------------------------------------------------------

/** The regular item a pane or a reader shows: the item itself, or the paper an attachment is filed under. */
function paperOf(item) {
  if (!item) return null;
  if (item.isRegularItem()) return item;
  const parent = item.parentItem;
  return parent?.isRegularItem() ? parent : null;
}

function fieldOf(item, name) {
  try {
    return item.getField(name) || "";
  } catch {
    return "";
  }
}

const workOf = (paper) => workKeyOf({ field: (k) => fieldOf(paper, k) });

/** The item's pins, each with the note that holds it, in the order they were made. */
function pinsOf(paper) {
  const out = [];
  for (const note of Z.Items.get(paper.getNotes())) {
    if (note.deleted) continue;
    const pin = pinOf(note.getNote());
    if (pin) out.push({ note, pin });
  }
  return out.sort((a, b) => a.note.dateAdded.localeCompare(b.note.dateAdded) || a.note.id - b.note.id);
}

function lockNoteItemOf(paper) {
  for (const note of Z.Items.get(paper.getNotes())) {
    if (!note.deleted && lockOf(note.getNote(), portal())) return note;
  }
  return null;
}

async function writeNote(paper, note, html) {
  const item = note ?? new Z.Item("note");
  if (!note) {
    item.libraryID = paper.libraryID;
    item.parentID = paper.id;
  }
  item.setNote(html);
  await item.saveTx();
  return item;
}

const writePin = (paper, note, pin) =>
  writeNote(paper, note, noteOf(pin, { title: paper.getDisplayTitle(), labels: noteLabels(), gradeLine: gradeLine(pin.grade) }));

// --- Reader: Pin for naulon ----------------------------------------------------------------------

/** Pins the reader's selection to its paper; returns the line to show in the popup. */
async function pinSelection(reader, annotation) {
  const paper = paperOf(Z.Items.get(reader.itemID));
  if (!paper) return str("naulon-pin-no-parent");
  if (!Z.Libraries.isEditable(paper.libraryID)) return str("naulon-pin-read-only");
  const work = workOf(paper);
  if (!work) return str("naulon-pin-no-work");
  const why = refusePin(annotation?.text);
  if (why) return str(why === "too_long" ? "naulon-pin-too-long" : "naulon-pin-empty");
  const pin = makePin({ text: annotation.text, page: annotation.pageLabel, work });
  if (pinsOf(paper).some((p) => p.pin.sha256 === pin.sha256)) return str("naulon-pin-again");
  await writePin(paper, null, pin);
  return str("naulon-pinned");
}

function onSelectionPopup({ reader, doc, params, append }) {
  const annotation = params?.annotation;
  if (!annotation?.text) return;
  // The reader's own "Add to Note" is this button, so it looks and tabs like the rest of the popup.
  const button = doc.createElement("button");
  button.className = "toolbar-button wide-button";
  button.dataset.tabstop = "1";
  button.textContent = str("naulon-pin-button");
  const said = doc.createElement("div");
  said.setAttribute("role", "status");
  said.style.cssText = "padding: 4px 8px 0; max-width: 240px; white-space: normal;";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      said.textContent = await pinSelection(reader, annotation);
    } catch (err) {
      log(`pin failed: ${err}`);
      said.textContent = str("naulon-pin-empty");
      button.disabled = false;
    }
  });
  append(button, said);
}

// --- Sign-in -------------------------------------------------------------------------------------

async function storedRefresh(issuer) {
  const logins = await S.logins.searchLoginsAsync({ origin: LOGIN_ORIGIN, httpRealm: LOGIN_REALM });
  return logins.find((l) => l.username === issuer)?.password ?? null;
}

async function forgetRefresh() {
  for (const l of await S.logins.searchLoginsAsync({ origin: LOGIN_ORIGIN, httpRealm: LOGIN_REALM })) S.logins.removeLogin(l);
}

async function keepRefresh(issuer, value) {
  await forgetRefresh();
  const LoginInfo = C.Constructor("@mozilla.org/login-manager/loginInfo;1", C.interfaces.nsILoginInfo, "init");
  await S.logins.addLoginAsync(new LoginInfo(LOGIN_ORIGIN, null, LOGIN_REALM, issuer, value, "", ""));
}

let metaCache = null;
async function meta() {
  if (!metaCache || metaCache.resource !== resource()) metaCache = await discover(fetchFn, resource());
  return metaCache;
}

/** A current access token from the stored refresh token. One renewal at a time: a refresh token is single-use. */
function renew() {
  renewing ??= (async () => {
    try {
      const m = await meta();
      const rt = await storedRefresh(m.issuer);
      if (!rt) return null;
      try {
        const t = await refresh(fetchFn, m, { clientId: Z.Prefs.get("naulon.clientId"), refreshToken: rt });
        token = { access: t.access, expiresAt: t.expiresAt };
        if (t.refresh) await keepRefresh(m.issuer, t.refresh);
        return t.access;
      } catch (err) {
        // Refused by the server: the connection is over. Anything else (no network) is thrown on as offline.
        if (/token request failed: 4\d\d/.test(String(err?.message))) {
          await forgetRefresh();
          token = { access: null, expiresAt: 0 };
          changed();
          return null;
        }
        throw err;
      }
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

const session = () => ({
  fetch: fetchFn,
  api: new URL(resource()).origin,
  access: async () => (token.access && Date.now() < token.expiresAt - 30_000 ? token.access : renew()),
  renew,
});

/** Opens naulon's sign-in in the browser; the browser returns to Zotero's local server. */
export async function connect() {
  if (Z.Prefs.get("httpServer.enabled") === false) throw new Error("server_off");
  const m = await meta();
  const redirectUri = `http://127.0.0.1:${Z.Prefs.get("httpServer.port") || 23119}${CALLBACK_PATH}`;
  let clientId = Z.Prefs.get("naulon.clientId");
  if (!clientId || Z.Prefs.get("naulon.clientFor") !== `${m.issuer} ${redirectUri}`) {
    clientId = await register(fetchFn, m, redirectUri);
    Z.Prefs.set("naulon.clientId", clientId);
    Z.Prefs.set("naulon.clientFor", `${m.issuer} ${redirectUri}`);
  }
  const { verifier, challenge } = pkce(randomBytes);
  const state = newState(randomBytes);
  pending = { state, verifier, meta: m, clientId, redirectUri, at: Date.now() };
  Z.launchURL(authorizeUrl(m, { clientId, redirectUri, challenge, state }));
}

export async function disconnect() {
  await forgetRefresh();
  token = { access: null, expiresAt: 0 };
  pending = null;
  changed();
}

/** Whether a connection is stored, and the naulon it is to. */
export async function status() {
  const issuer = Z.Prefs.get("naulon.issuer") || null;
  return { connected: Boolean(issuer && (await storedRefresh(issuer))), portal: issuer || DEFAULT_PORTAL };
}

// naulon's tile, the mark naulon.app uses as its icon, so the page the browser lands on is recognisably naulon's.
const TILE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" role="img" aria-label="naulon" width="40" height="40">'
  + '<rect width="32" height="32" rx="7" fill="#1f6b58"/><g fill="none" transform="translate(6.72 6.72) scale(0.7733)">'
  + '<path d="M5.5 19.5V11a6.5 6.5 0 0 1 13 0v8.5" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>'
  + '<circle cx="12" cy="13.2" r="1.85" fill="#fff"/></g></svg>';

/** The page the browser shows after naulon's sign-in sends it back to Zotero. Self-contained: no request leaves it. */
function page(title, line) {
  const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let lang = "en";
  try {
    lang = S.locale.appLocaleAsBCP47 || "en";
  } catch {
    // keep English
  }
  const icon = `data:image/svg+xml,${encodeURIComponent(TILE)}`;
  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">`
    + `<meta name="color-scheme" content="light dark"><title>${esc(title)}</title><link rel="icon" href="${icon}">`
    + "<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;"
    + "background:Canvas;color:CanvasText}main{max-width:30rem;padding:2rem 1.5rem}h1{font-size:1.25rem;margin:1rem 0 .25rem}"
    + "p{margin:0;opacity:.78}</style></head>"
    + `<body><main>${TILE}<h1>${esc(title)}</h1><p>${esc(line)}</p></main></body></html>`;
}

async function finishSignIn(params) {
  const p = pending;
  if (!p || Date.now() - p.at > SIGN_IN_WINDOW_MS) return [400, "text/html; charset=utf-8", page(str("naulon-callback-title"), str("naulon-callback-expired"))];
  const r = readCallback(params, { state: p.state, issuer: p.meta.issuer });
  if ("error" in r) {
    log(`sign-in refused: ${r.error}`);
    if (r.error !== "state_mismatch") pending = null;
    return [400, "text/html; charset=utf-8", page(str("naulon-callback-title"), str("naulon-callback-failed"))];
  }
  pending = null;
  try {
    const t = await exchange(fetchFn, p.meta, { clientId: p.clientId, code: r.code, verifier: p.verifier, redirectUri: p.redirectUri });
    token = { access: t.access, expiresAt: t.expiresAt };
    if (t.refresh) await keepRefresh(p.meta.issuer, t.refresh);
    Z.Prefs.set("naulon.issuer", p.meta.issuer);
    changed();
    return [200, "text/html; charset=utf-8", page(str("naulon-callback-title"), str("naulon-callback-ok"))];
  } catch (err) {
    log(`token exchange failed: ${err}`);
    return [400, "text/html; charset=utf-8", page(str("naulon-callback-title"), str("naulon-callback-failed"))];
  }
}

class SignInEndpoint {
  supportedMethods = ["GET"];
  // A browser lands here after naulon's sign-in. The request carries only a single-use code and the
  // state this plugin generated, and is refused unless both match the sign-in it started.
  allowRequestsFromUnsafeWebContent = true;
  init(request) {
    return finishSignIn(request.searchParams);
  }
}

// --- Item pane section ---------------------------------------------------------------------------

/** Re-renders every open section, after a pin, a check or a connection changed. */
function changed() {
  for (const r of refreshers.values()) r();
}

const el = (doc, tag, attrs = {}, ...children) => {
  const e = doc.createElementNS(HTML, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "l10n") doc.l10n.setAttributes(e, v[0], v[1]);
    else if (k === "on") for (const [type, fn] of Object.entries(v)) e.addEventListener(type, fn);
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  e.append(...children.filter(Boolean));
  return e;
};

function say(statusEl, id, args) {
  statusEl.ownerDocument.l10n.setAttributes(statusEl, id, args);
}

/** What the link after a refusal does: open the page in naulon where it is fixed, or sign in again. */
const REFUSAL_ACTIONS = {
  allow_checks: () => Z.launchURL(`${portal()}/connected-apps`),
  no_credits: () => Z.launchURL(`${portal()}/o/me/research`),
  allow_drafts: () => connect().catch((err) => log(`connect failed: ${err}`)),
};

/**
 * The last line said in a paper's section, kept so the redraw that follows a pin, a check or a seal
 * says it again. The new status region is inserted empty and filled a moment later, so a screen
 * reader announces it rather than missing a region that arrived already full.
 */
const carried = new Map();
function tell(paper, statusEl, apply) {
  apply(statusEl);
  carried.set(paper.id, apply);
}

/** Tells the person why a call did not go through, with a link when naulon is where it is fixed. */
function sayRefusal(statusEl, r) {
  const doc = statusEl.ownerDocument;
  statusEl.replaceChildren();
  const line = el(doc, "span", { l10n: [`naulon-refused-${r.reason.replace(/_/g, "-")}`, r.retryAfterSec ? { minutes: Math.max(1, Math.ceil(r.retryAfterSec / 60)) } : undefined] });
  statusEl.append(line);
  const act = REFUSAL_ACTIONS[r.reason];
  if (act) statusEl.append(" ", el(doc, "a", { href: "#", l10n: [`naulon-refused-${r.reason.replace(/_/g, "-")}-link`], on: { click: (e) => { e.preventDefault(); act(); } } }));
  if (r.reason === "reconnect") changed();
}

/** The reasons naulon gives for not grading; any other reason shows the verdict alone. */
const REASONS = new Set(["not_held", "no_text", "no_open_copy", "unknown_paper", "unresolved", "abstract_only", "retracted", "withdrawn", "not_a_paper", "wrong_work", "ungrounded", "unsettled"]);
const VERDICTS = new Set(["supports", "partly", "does_not_support", "contradicts", "cannot_assess"]);

function verdictOf(doc, grade) {
  if (!VERDICTS.has(grade.grade)) return null;
  const unsettled = grade.grade === "cannot_assess" && grade.reason === "unsettled";
  const id = unsettled ? "naulon-grade-unsettled" : `naulon-grade-${grade.grade}`;
  const detail = unsettled || grade.grade === "cannot_assess"
    ? (REASONS.has(grade.reason) ? el(doc, "span", { l10n: [`naulon-reason-${grade.reason.replace(/_/g, "-")}`] }) : null)
    : el(doc, "span", { l10n: [`naulon-says-${grade.grade.replace(/_/g, "-")}`] });
  return el(doc, "div", { class: "naulon-verdict", "data-grade": unsettled ? "unsettled" : grade.grade },
    el(doc, "strong", { l10n: [id] }), detail ? " " : null, detail,
    grade.quote ? el(doc, "blockquote", { class: "naulon-paper-words", text: grade.quote }) : null);
}

function pinRow(doc, paper, { note, pin }, statusEl, canWrite) {
  const sentenceId = `naulon-sentence-${note.key}`;
  const textarea = el(doc, "textarea", { id: sentenceId, rows: 3, maxlength: 520, readonly: !canWrite, l10n: ["naulon-sentence-placeholder"] });
  textarea.value = pin.sentence ?? "";
  const checkButton = el(doc, "button", { class: "naulon-check", disabled: !canWrite, l10n: [pin.grade ? "naulon-check-again" : "naulon-check"] });
  const saveSentence = async () => {
    const next = canonicalSentence(textarea.value);
    if (next === (pin.sentence ?? "")) return pin;
    const updated = { ...pin };
    delete updated.grade; // the grade answered the old sentence
    if (next) updated.sentence = next;
    else delete updated.sentence;
    await writePin(paper, note, updated);
    return updated;
  };
  textarea.addEventListener("change", () => saveSentence().catch((err) => log(`save failed: ${err}`)));
  checkButton.addEventListener("click", async () => {
    const refusal = refuseSentence(textarea.value);
    if (refusal) {
      tell(paper, statusEl, (el) => say(el, `naulon-sentence-${refusal.replace(/_/g, "-")}`));
      textarea.focus();
      return;
    }
    checkButton.disabled = true;
    tell(paper, statusEl, (el) => say(el, "naulon-checking"));
    try {
      const current = await saveSentence();
      const r = await check(session(), { work: current.work, sentence: current.sentence, pin: current.text });
      if (!r.ok) return tell(paper, statusEl, (el) => sayRefusal(el, r));
      const grade = gradeOf(r.grade, new Date().toISOString());
      await writePin(paper, note, { ...current, grade });
      tell(paper, statusEl, (el) => say(el, "naulon-checked"));
    } catch (err) {
      log(`check failed: ${err}`);
      tell(paper, statusEl, (el) => say(el, "naulon-refused-unavailable"));
    } finally {
      checkButton.disabled = false;
    }
  });
  const remove = el(doc, "button", { class: "naulon-remove", disabled: !canWrite, l10n: ["naulon-remove"], on: { click: async () => {
    note.deleted = true;
    await note.saveTx();
    tell(paper, statusEl, (el) => say(el, "naulon-removed"));
  } } });
  return el(doc, "li", { class: "naulon-pin" },
    el(doc, "blockquote", { class: "naulon-passage", text: pin.text }),
    pin.page ? el(doc, "div", { class: "naulon-page", l10n: ["naulon-page", { page: pin.page }] }) : null,
    el(doc, "label", { for: sentenceId, class: "naulon-label", l10n: ["naulon-sentence-label"] }),
    textarea,
    pin.grade ? verdictOf(doc, pin.grade) : null,
    el(doc, "div", { class: "naulon-actions" }, checkButton, remove));
}

function sealBlock(doc, paper, pins, statusEl) {
  const withSentence = pins.filter((p) => p.pin.sentence);
  const lockNote = lockNoteItemOf(paper);
  const last = lockNote ? lockOf(lockNote.getNote(), portal()) : null;
  const button = el(doc, "button", { class: "naulon-seal", disabled: withSentence.length === 0, l10n: ["naulon-seal"] });
  button.addEventListener("click", async () => {
    button.disabled = true;
    tell(paper, statusEl, (el) => say(el, "naulon-sealing"));
    try {
      const work = workOf(paper);
      const entry = entryOf({
        creators: paper.getCreators().map((c) => ({ lastName: c.lastName, name: c.lastName || c.firstName })),
        title: paper.getField("title"),
        venue: fieldOf(paper, "publicationTitle"),
        year: (fieldOf(paper, "date").match(/\b\d{4}\b/) ?? [""])[0],
        work,
      });
      const live = withSentence.map((p) => p.pin);
      const r = await seal(session(), {
        document: documentIdOf(paper),
        title: (paper.getDisplayTitle() || work).slice(0, 120),
        body: lockBodyOf(live, entry),
        claims: claimsOf(live),
      });
      if (!r.ok && r.reason === "in_review") {
        tell(paper, statusEl, (el) => say(el, "naulon-in-review", { changes: r.changes ?? 0 }));
        return;
      }
      if (!r.ok) return tell(paper, statusEl, (el) => sayRefusal(el, r));
      const rec = { hash: r.hash, url: r.draft.url, at: new Date().toISOString(), sentences: live.length };
      await writeNote(paper, lockNote, lockNoteOf(rec, { heading: str("naulon-lock-heading"), open: str("naulon-lock-open") }));
      tell(paper, statusEl, (el) => say(el, "naulon-sealed-now"));
    } catch (err) {
      log(`seal failed: ${err}`);
      tell(paper, statusEl, (el) => say(el, "naulon-refused-unavailable"));
    } finally {
      button.disabled = withSentence.length === 0;
    }
  });
  const lastLine = last
    ? el(doc, "p", { class: "naulon-last-seal" },
      el(doc, "span", { l10n: ["naulon-sealed", { date: new Date(last.at).toLocaleString(), sentences: last.sentences }] }), " ",
      el(doc, "a", { href: "#", l10n: ["naulon-open-draft"], on: { click: (e) => { e.preventDefault(); Z.launchURL(last.url); } } }))
    : null;
  return el(doc, "div", { class: "naulon-seal-block" },
    el(doc, "p", { class: "naulon-hint", l10n: [withSentence.length ? "naulon-seal-help" : "naulon-seal-needs-sentence"] }),
    button, lastLine);
}

async function render(body, item, { editable, setSectionSummary }) {
  const doc = body.ownerDocument;
  const paper = paperOf(item);
  const statusEl = el(doc, "p", { class: "naulon-status", role: "status", "aria-live": "polite" });
  const root = el(doc, "div", { class: "naulon" });
  if (!paper) {
    root.append(el(doc, "p", { l10n: ["naulon-pin-no-parent"] }));
    return body.replaceChildren(root);
  }
  const pins = pinsOf(paper);
  const canWrite = editable !== false && Z.Libraries.isEditable(paper.libraryID);
  setSectionSummary?.(await doc.l10n.formatValue("naulon-summary", { count: pins.length }));
  const { connected } = await status();
  if (!connected) {
    const connectButton = el(doc, "button", { class: "naulon-connect", l10n: ["naulon-connect"] });
    connectButton.addEventListener("click", async () => {
      connectButton.disabled = true;
      try {
        await connect();
        tell(paper, statusEl, (el) => say(el, "naulon-connecting"));
      } catch (err) {
        log(`connect failed: ${err}`);
        tell(paper, statusEl, (el) => say(el, String(err?.message) === "server_off" ? "naulon-server-off" : "naulon-refused-offline"));
      } finally {
        connectButton.disabled = false;
      }
    });
    root.append(el(doc, "p", { l10n: ["naulon-connect-lead"] }), connectButton);
  }
  if (!workOf(paper)) root.append(el(doc, "p", { l10n: ["naulon-pin-no-work"] }));
  if (pins.length === 0) root.append(el(doc, "p", { class: "naulon-hint", l10n: ["naulon-empty"] }));
  else {
    root.append(el(doc, "ol", { class: "naulon-pins" }, ...pins.map((p) => pinRow(doc, paper, p, statusEl, canWrite))));
    if (!canWrite) root.append(el(doc, "p", { class: "naulon-hint", l10n: ["naulon-read-only"] }));
    else {
      if (connected) root.append(el(doc, "p", { class: "naulon-hint", l10n: ["naulon-credit-note"] }));
      root.append(sealBlock(doc, paper, pins, statusEl));
    }
  }
  root.append(statusEl);
  body.replaceChildren(root);
  const again = carried.get(paper.id);
  if (again) {
    carried.delete(paper.id);
    doc.defaultView.setTimeout(() => again(statusEl), 100);
  }
}

function registerSection() {
  Z.ItemPaneManager.registerSection({
    paneID: PANE_ID,
    pluginID: plugin.id,
    header: { l10nID: "naulon-section-header", icon: `${plugin.rootURI}content/icons/naulon-16.svg` },
    sidenav: { l10nID: "naulon-section-sidenav", icon: `${plugin.rootURI}content/icons/naulon-20.svg` },
    onInit: ({ body, refresh: redraw }) => refreshers.set(body, redraw),
    onDestroy: ({ body }) => refreshers.delete(body),
    onItemChange: ({ item, setEnabled }) => setEnabled(Boolean(paperOf(item))),
    onRender: () => {},
    onAsyncRender: ({ body, item, editable, setSectionSummary }) => render(body, item, { editable, setSectionSummary }),
  });
}

// --- Windows and lifecycle -----------------------------------------------------------------------

export function onMainWindowLoad(window) {
  window.MozXULElement.insertFTLIfNeeded(FTL);
  const doc = window.document;
  if (doc.getElementById("naulon-stylesheet")) return;
  const link = doc.createElementNS(HTML, "link");
  link.id = "naulon-stylesheet";
  link.rel = "stylesheet";
  link.href = `${plugin.rootURI}content/naulon.css`;
  doc.documentElement.appendChild(link);
}

export function onMainWindowUnload(window) {
  const doc = window.document;
  doc.getElementById("naulon-stylesheet")?.remove();
  doc.querySelector(`[href="${FTL}"]`)?.remove();
}

/**
 * Re-renders when a note under a shown item changes, in this window or by sync, and when a tab is
 * shown: a pin made in the reader asks the library tab's section to redraw while that tab is hidden,
 * Zotero skips a hidden section, and it would otherwise come back showing the pins it had before.
 */
const observer = {
  notify(event, type, ids) {
    if (type === "tab" && event === "select") return changed();
    if (type !== "item") return;
    const touched = Z.Items.get(ids.filter((id) => typeof id === "number")).some((i) => i?.isNote?.() && i.parentItemID);
    if (touched || event === "delete" || event === "trash") changed();
  },
};

export async function startup({ id, rootURI, Zotero, Services, Components }) {
  Z = Zotero;
  S = Services;
  C = Components;
  plugin = { id, rootURI };
  await Z.initializationPromise;
  for (const w of Z.getMainWindows()) if (w.ZoteroPane) onMainWindowLoad(w);
  await loadStrings();
  Z.Server.Endpoints[CALLBACK_PATH] = SignInEndpoint;
  Z.Reader.registerEventListener("renderTextSelectionPopup", onSelectionPopup, id);
  registerSection();
  Z.PreferencePanes.register({
    pluginID: id,
    src: `${rootURI}content/prefs.xhtml`,
    scripts: [`${rootURI}content/prefs.js`],
    label: "naulon",
    image: `${rootURI}content/icons/naulon-20.svg`,
  });
  observerID = Z.Notifier.registerObserver(observer, ["item", "tab"], "naulon");
}

export function shutdown() {
  if (!Z) return;
  if (observerID) Z.Notifier.unregisterObserver(observerID);
  Z.ItemPaneManager.unregisterSection(PANE_ID);
  Z.Reader.unregisterEventListener("renderTextSelectionPopup", onSelectionPopup);
  delete Z.Server.Endpoints[CALLBACK_PATH];
  for (const w of Z.getMainWindows()) if (w.ZoteroPane) onMainWindowUnload(w);
  refreshers.clear();
  pending = null;
  token = { access: null, expiresAt: 0 };
}
