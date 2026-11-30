/**
 * A pin: the passage of a paper a writer cites, kept as a child note on the paper's Zotero item.
 *
 * The note carries two things. What a person reads (the passage as a quote, its page, the work, the
 * sentence it is cited for, the last grade), and one `<pre>` block that starts with `naulon-pin v1`
 * followed by the same facts as JSON. Only the block is read back, so a person may edit the readable
 * part freely. The block holds the SHA-256 of the passage's words: a note whose words no longer hash
 * to it is not a pin, because a grade on it would describe text that is not in the note.
 *
 * Pure: no Zotero, no network. The plugin passes in what it read from the item.
 */

/** The longest passage the check will read as a pin (the server's own bound). */
export const MAX_PIN_CHARS = 1200;
/** The bounds the check puts on the sentence it grades. */
export const MIN_SENTENCE_CHARS = 12;
export const MAX_SENTENCE_CHARS = 500;
const MARK = "naulon-pin v1";

/** Whitespace folded and trimmed, in NFC, so the same words always hash the same. */
export const foldText = (s) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

/** Why a selection cannot be pinned, or null when it can. */
export function refusePin(text) {
  const t = foldText(text);
  if (t.length === 0) return "empty";
  if (t.length > MAX_PIN_CHARS) return "too_long";
  return null;
}

/**
 * The sentence as the check and the sealed draft both read it: folded, ending in one full stop. The
 * draft is written as `… [1].`, and naulon reads that back as the sentence with its mark taken out and
 * the stop kept, so a sentence stored this way is the same words in the check, the draft and the claim
 * that carries its paid grade into the draft. Empty stays empty.
 */
export function canonicalSentence(sentence) {
  const s = foldText(sentence).replace(/[\s.!…]+$/u, "");
  return s ? `${s}.` : "";
}

/** Why a sentence cannot be checked, or null when it can. A question claims nothing, so it is refused. */
export function refuseSentence(sentence) {
  const folded = foldText(sentence);
  if (/\?["')\]]*$/.test(folded)) return "question";
  const s = canonicalSentence(folded);
  if (s.length < MIN_SENTENCE_CHARS) return "too_short";
  if (s.length > MAX_SENTENCE_CHARS) return "too_long";
  return null;
}

/**
 * A new pin. `work` is the key the check resolves (`doi:…`, `arxiv:…`, see `workKeyOf`); `page` is the
 * reader's page label, which may be roman or empty.
 */
export function makePin({ text, page, work, sentence }) {
  const t = foldText(text);
  const pin = { v: 1, work: String(work), page: foldText(page) || null, text: t, sha256: sha256Hex(t) };
  const s = canonicalSentence(sentence);
  if (s) pin.sentence = s;
  return pin;
}

/** What a pin keeps of a grade the check returned: enough to show it and to say which judge gave it. */
export function gradeOf(wire, at) {
  if (!isObject(wire) || typeof wire.grade !== "string") return null;
  const g = { grade: wire.grade };
  if (typeof wire.reason === "string" && wire.reason) g.reason = wire.reason;
  if (typeof wire.why === "string" && wire.why) g.why = wire.why;
  if (isObject(wire.quote) && typeof wire.quote.text === "string" && wire.quote.text) g.quote = wire.quote.text;
  if (isObject(wire.judge) && typeof wire.judge.version === "string") g.judge = wire.judge.version;
  g.at = at;
  return g;
}

const LABELS = {
  heading: "Pinned for naulon",
  page: "Page",
  sentence: "Your sentence",
  grade: "Last check",
};

const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The note's HTML. `labels` are the plugin's localized words; `gradeLine` the localized verdict, when graded. */
export function noteOf(pin, { title, labels = LABELS, gradeLine } = {}) {
  const l = { ...LABELS, ...labels };
  const where = [pin.page ? `${l.page} ${pin.page}` : null, pin.work].filter(Boolean).join(" · ");
  const parts = [
    `<h2>${escapeHtml(l.heading)}${title ? `: ${escapeHtml(title)}` : ""}</h2>`,
    `<blockquote><p>${escapeHtml(pin.text)}</p></blockquote>`,
    `<p>${escapeHtml(where)}</p>`,
  ];
  if (pin.sentence) parts.push(`<p><strong>${escapeHtml(l.sentence)}:</strong> ${escapeHtml(pin.sentence)}</p>`);
  if (pin.grade && gradeLine) parts.push(`<p><strong>${escapeHtml(l.grade)}:</strong> ${escapeHtml(gradeLine)}</p>`);
  parts.push(`<pre>${escapeHtml(`${MARK}\n${JSON.stringify(pin)}`)}</pre>`);
  return parts.join("\n");
}

const unescapeHtml = (s) =>
  s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);

/** The pin a note holds, or null when it holds none or its words were altered. */
export function pinOf(html) {
  for (const m of String(html ?? "").matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    const body = unescapeHtml(m[1]).trim();
    if (!body.startsWith(MARK)) continue;
    let data;
    try {
      data = JSON.parse(body.slice(MARK.length).trim());
    } catch {
      return null;
    }
    if (!isObject(data) || data.v !== 1) return null;
    const { work, page, text, sha256, sentence, grade } = data;
    if (typeof work !== "string" || typeof text !== "string" || !/^[0-9a-f]{64}$/.test(String(sha256))) return null;
    if (page !== null && typeof page !== "string") return null;
    if (sha256Hex(text) !== sha256) return null;
    const pin = { v: 1, work, page, text, sha256 };
    if (typeof sentence === "string" && sentence) pin.sentence = sentence;
    if (isObject(grade) && typeof grade.grade === "string") pin.grade = grade;
    return pin;
  }
  return null;
}

const DOI = /\b(10\.\d{4,9}\/\S+)/;
const doiOf = (s) => {
  const m = DOI.exec(String(s ?? "").replace(/^\s*doi:\s*/i, ""));
  return m ? m[1].replace(/[.,;)\]]+$/, "") : null;
};
const extraLine = (extra, name) => new RegExp(`^\\s*${name}:\\s*(\\S+)\\s*$`, "im").exec(String(extra ?? ""))?.[1] ?? null;

/**
 * The key the check reads a work by, from what the item holds: its DOI field, then the identifiers a
 * reference manager writes into Extra (`DOI:`, `arXiv:`, `PMID:`, `PMCID:`), then a DOI or arXiv URL.
 * Null when the item names no identifier the check can resolve.
 * `item.field(name)` returns the item's field value, or "" when it has none.
 */
export function workKeyOf(item) {
  const extra = item.field("extra");
  const url = item.field("url");
  const doi = doiOf(item.field("DOI")) ?? doiOf(extraLine(extra, "DOI")) ?? (/doi\.org\//i.test(url) ? doiOf(url) : null);
  if (doi) return `doi:${doi}`;
  const arxiv = extraLine(extra, "arXiv") ?? /arxiv\.org\/(?:abs|pdf)\/([^\s?#]+?)(?:\.pdf)?(?:[?#].*)?$/i.exec(url)?.[1] ?? null;
  if (arxiv) return `arxiv:${arxiv.replace(/^arxiv:/i, "")}`;
  const pmid = extraLine(extra, "PMID");
  if (pmid && /^\d+$/.test(pmid)) return `pmid:${pmid}`;
  const pmcid = extraLine(extra, "PMCID");
  if (pmcid && /^PMC\d+$/i.test(pmcid)) return `pmcid:${pmcid.toUpperCase()}`;
  return null;
}

// SHA-256 (FIPS 180-4), synchronous so a note can be checked as it is read. A module Zotero loads has
// no `node:crypto`, and `crypto.subtle` answers only asynchronously.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** The SHA-256 of a string's UTF-8 bytes, as hex. */
export const sha256Hex = (text) => Array.from(sha256Bytes(utf8(text)), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * A string's UTF-8 bytes. Written out because a module Zotero loads runs in a scope without the
 * window's `TextEncoder`; a lone surrogate is encoded as U+FFFD, as `TextEncoder` does.
 */
export function utf8(text) {
  const out = [];
  for (const ch of String(text)) {
    let c = ch.codePointAt(0);
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

/** The SHA-256 of some bytes, as 32 bytes. */
export function sha256Bytes(bytes) {
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  h.forEach((x, i) => outView.setUint32(i * 4, x));
  return out;
}
