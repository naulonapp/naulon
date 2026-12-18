/**
 * The evidence lockfile: what each cited sentence of one manuscript version stood on, pinned so that anyone can check
 * it without trusting the service that built it. The format is specified in `docs/lockfile.md`, and
 * `lockfile.schema.json` in this package is its JSON Schema.
 *
 * A lockfile's address is the SHA-256 of its sealed canonical JSON. Sealing replaces nothing but each passage's words,
 * which it drops while keeping their hash, so a lockfile served with the words withheld (a closed licence) has the same
 * address as the one served with them, and a reader recomputes the address from whatever they were shown.
 *
 * Everything here runs on WebCrypto, so the same code verifies a lockfile in Node and in a browser.
 */

/** The format this package writes. */
export const LOCKFILE_FORMAT = "naulon-lockfile/2" as const;
/** Every format a verifier reads. A lockfile is never rewritten into a newer format: its bytes are its address. */
export const LOCKFILE_FORMATS = ["naulon-lockfile/1", LOCKFILE_FORMAT] as const;
export type LockfileFormat = (typeof LOCKFILE_FORMATS)[number];

/** The judge that graded a claim, by a public version string that names no model. Format 2. */
export interface LockJudge { version: string }
/** How format 1 named its judge. Kept so a format-1 lockfile still verifies. */
export interface LockJudgeV1 { model: string; prompt: string }

/**
 * The words a grade stood on, inside the paragraph `passage.paragraph` names: UTF-16 offsets and the SHA-256 of the
 * words, never the words. `inText`, when the words fall inside `passage.text`, indexes that text, so the lockfile alone
 * checks the quote. `norm` hashes the words after normalising them, which is what a reader's own copy of the paper is
 * searched for.
 */
export interface LockQuote {
  start: number;
  end: number;
  sha256: string;
  inText?: { start: number; end: number };
  norm?: { sha256: string; words: number };
}

/** The passage a claim was graded against. `sha256` and `text` are null where the paper's licence withholds its words. */
export interface LockPassage {
  sha256: string | null;
  paragraph: string | null;
  version: number | null;
  section: string | null;
  text: string | null;
  quote?: LockQuote;
}

/** The full text the passage came from: its hash, where it was read, under what licence, and when. */
export interface LockText { sha256: string; source: string; licence: string | null; fetchedAt: string }

/** Set when the text was bought from its publisher: what was paid, in integer micro-USDC, to whom, and the proof. */
export interface LockReceipt {
  site: string;
  url: string;
  costMicro: number;
  authorMicro: number;
  settlement: string | null;
  license: string | null;
  provenance: "paid" | "unconfirmed" | "free" | "held" | "recorded";
}

/** Set when most of a sentence's words came from a fix its writer accepted: a graded rewrite, or the paper's figure. */
export type LockFix = "rewrite" | "figure";

/** One version in the manuscript's history: its number, day, word count and text hash. */
export interface LockGrowth { n: number; day: string; words: number; body_sha256: string }

/** One cited sentence and what it stood on. */
export interface LockClaim {
  key: string;
  sentence: string;
  reference: string;
  work: string | null;
  grade: string | null;
  reason: string | null;
  passage: LockPassage | null;
  text: LockText | null;
  judge: LockJudge | LockJudgeV1 | null;
  receipt?: LockReceipt;
  fix?: LockFix;
}

export interface Lockfile {
  format: LockfileFormat;
  /** The SHA-256 of the manuscript text the claims were read from. */
  body_sha256: string;
  /** When it was built, as an ISO 8601 instant. */
  built: string;
  claims: LockClaim[];
  growth?: LockGrowth[];
  /** The address the file names for itself, as a downloaded lockfile carries it. Sealing drops it, so it never counts
   *  towards the address it names. */
  hash?: string;
}

/** A lockfile as its address covers it: every passage without its words. */
export type SealedLockfile<L extends Lockfile = Lockfile> = Omit<L, "claims" | "hash"> & {
  claims: Array<Omit<L["claims"][number], "passage"> & { passage: Omit<LockPassage, "text"> | null }>;
};

/** JSON with every object's keys sorted and no whitespace: one text for one value, in any language. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Drops the address the file names for itself and each passage's words, and keeps everything else, the passage's own
 *  hash included. */
export function sealLockfile<L extends Lockfile>(l: L): SealedLockfile<L> {
  const { hash: _named, ...rest } = l;
  return {
    ...rest,
    claims: l.claims.map((c) => {
      if (!c.passage) return { ...c, passage: null };
      const { text: _words, ...rest } = c.passage;
      return { ...c, passage: rest };
    }),
  } as SealedLockfile<L>;
}

/** The SHA-256 of a UTF-8 string, as lowercase hex. */
export async function sha256Hex(s: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A lockfile's address. */
export const lockfileAddress = async (l: Lockfile): Promise<string> => sha256Hex(canonicalJson(sealLockfile(l)));

export interface LockfileVerdict {
  /** Whether the format is one a verifier reads. */
  format: boolean;
  address: { expected: string; got: string; ok: boolean };
  /** Null where the file names no address for itself, else whether the one it names is the one recomputed. */
  named: boolean | null;
  /** Per claim: null where no words were shown, else whether the words match the passage's hash. */
  passages: Array<boolean | null>;
  /** Per claim: null where the quote cannot be checked from the lockfile alone, else whether its words match. */
  quotes: Array<boolean | null>;
  /** Every check that could be made passed. */
  ok: boolean;
}

/**
 * Checks a lockfile against the address it was published under: the address from its sealed JSON, the address the file
 * names for itself when it names one, each shown passage against its hash, and each quote that falls inside a shown
 * passage against the quote's hash. A downloaded file is checked against its own: `verifyLockfile(file.hash, file)`.
 */
export async function verifyLockfile(address: string, l: Lockfile): Promise<LockfileVerdict> {
  const format = (LOCKFILE_FORMATS as readonly string[]).includes(l.format);
  const got = await lockfileAddress(l);
  // Words shown with no hash to hold them to fail: a passage is shown only under the hash that proves it. Empty words
  // are no words, as a view that withholds them may write them.
  const passages = await Promise.all(l.claims.map(async (c) => (c.passage?.text ? Boolean(c.passage.sha256) && (await sha256Hex(c.passage.text)) === c.passage.sha256 : null)));
  const quotes = await Promise.all(l.claims.map(async (c) => {
    const q = c.passage?.quote;
    const text = c.passage?.text;
    if (!q?.inText || text == null) return null;
    const { start, end } = q.inText;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start > end) return false;
    return (await sha256Hex(text.slice(start, end))) === q.sha256;
  }));
  const named = l.hash === undefined ? null : l.hash === got;
  const ok = format && got === address && named !== false && passages.every((p) => p !== false) && quotes.every((q) => q !== false);
  return { format, address: { expected: address, got, ok: got === address }, named, passages, quotes, ok };
}
