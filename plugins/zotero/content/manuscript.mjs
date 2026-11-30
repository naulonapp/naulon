/**
 * An item's pins as the document the seal call expects: each pinned sentence citing the paper as
 * `[1]`, then a reference list naming it. This is the shape of a manuscript pasted into naulon, so the
 * lockfile a Zotero item seals is read exactly as one written in the editor.
 *
 * Pure. Only pins that carry a sentence are part of the document; a passage with no sentence yet is
 * a note to self, not a claim.
 */
import { canonicalSentence, foldText } from "./pin.mjs";

/** The id the seal call finds this item's draft by: the same item always reaches the same draft. */
export const documentIdOf = (item) => `zotero:${item.libraryID}/${item.key}`;

/** `… [1].`: the mark before the stop, where a writer puts it. */
const sentenceWithMark = (s) => `${canonicalSentence(s).slice(0, -1)} [1].`;

/** One reference-list entry: first author (et al.), title, venue, year, then the work's key. */
export function entryOf({ creators = [], title, venue, year, work }) {
  const first = creators[0];
  const name = first ? foldText(first.lastName ?? first.name ?? "") : "";
  const authors = name ? `${name}${creators.length > 1 ? " et al." : ""}` : "";
  const part = (s) => {
    const t = foldText(s);
    return t ? t.replace(/[.\s]+$/, "") : "";
  };
  return [part(authors), part(title), part(venue), part(year)].filter(Boolean).map((p) => `${p}.`).concat(work).join(" ");
}

const withSentence = (pins) => pins.filter((p) => canonicalSentence(p.sentence));

/** The document's text. */
export const lockBodyOf = (pins, entry) =>
  `${withSentence(pins).map((p) => sentenceWithMark(p.sentence)).join("\n\n")}\n\n## References\n\n1. ${entry}\n`;

/** The sentences the plugin already had graded, so the seal keeps those grades rather than asking again. */
export const claimsOf = (pins) => withSentence(pins).map((p) => ({ sentence: canonicalSentence(p.sentence), work: p.work, pin: p.text }));

const LOCK_MARK = "naulon-lockfile v1";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) =>
  s.replace(/<[^>]*>/g, "").replace(/&quot;|&#34;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** The note that records the item's last seal: where its lockfile is, its hash and when. */
export function lockNoteOf(rec, { heading = "Sealed in naulon", open = "Open the lockfile" } = {}) {
  return [
    `<h2>${esc(heading)}</h2>`,
    `<p><a href="${esc(rec.url)}">${esc(open)}</a></p>`,
    `<pre>${esc(`${LOCK_MARK}\n${JSON.stringify(rec)}`)}</pre>`,
  ].join("\n");
}

/**
 * The seal a note records, or null. A note can arrive by sync from someone else's library, so its link
 * counts only when it is a page on `origin`, the naulon this Zotero is connected to, over https (or
 * plain http on this computer, where a local naulon runs).
 */
export function lockOf(html, origin) {
  for (const m of String(html ?? "").matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    const body = unesc(m[1]).trim();
    if (!body.startsWith(LOCK_MARK)) continue;
    try {
      const r = JSON.parse(body.slice(LOCK_MARK.length).trim());
      if (typeof r?.hash !== "string" || !/^[0-9a-f]{64}$/.test(r.hash)) return null;
      if (typeof r.url !== "string") return null;
      const url = new URL(r.url);
      const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (url.protocol !== "https:" && !local) return null;
      if (url.origin !== new URL(origin).origin) return null;
      return { hash: r.hash, url: r.url, at: String(r.at), sentences: Number(r.sentences) || 0 };
    } catch {
      return null;
    }
  }
  return null;
}
