/**
 * Per-path price rules — what a publisher charges for one SECTION of their site, rather
 * than one price for everything.
 *
 * The whole module is two functions with opposite jobs, and keeping them apart is the point:
 * `normalizePriceRules` runs once on the WRITE path and may throw a sentence a person can act
 * on; `resolvePriceRule` runs on every priced request and can only ever pick, never fail.
 *
 * ## One pattern dialect: RFC 9309
 *
 * Not a bespoke glob. RSL 1.0 requires RFC 9309 for `content@url`, the RSL documents this core's
 * consumers publish already carry that shape (`/prefix/*`), and a licence scope already matches
 * with it (`license.ts` → `matchesPublisherPattern`). So a price rule projects into RSL
 * `<content>` blocks instead of being translated into one, and the gate, the licence and the
 * published terms cannot disagree about which URLs a rule covers. Matching reads path plus query,
 * as RFC 9309 does; the one reading of our own is that `/a$` means the article whatever its query,
 * so it projects as `/a$` and `/a?*` (`publisherPatterns`).
 *
 * ## Overlap RESOLVES; it is not refused
 *
 * The design spec proposed refusing overlapping rules at the write path, by analogy with
 * `normalizeCrawlerPolicy`, which rejects overlapping crawler fragments because "which state
 * did they mean?" is a user error. That analogy does not carry, for two reasons:
 *
 *  - **Crawler fragments have no natural order; paths do.** RFC 9309 §2.2.2 settles the
 *    equivalent question with "the most specific match wins", RSL 1.0 states the same rule
 *    for its own declarations, and `specificity()` already implements it in this repo for
 *    exactly that purpose. There is no ambiguity to refuse.
 *  - **Refusing overlap removes the most ordinary thing a publisher wants to say.**
 *    "Everything under /papers costs $0.05, except the free preview" is two overlapping
 *    rules and one intent. A rule list that cannot express it is a worse product than one
 *    that resolves it deterministically and shows the publisher the order.
 *
 * What IS ambiguous is the same pattern written twice with different prices, and that is
 * refused. Rules are stored specificity-sorted, so the stored order IS the resolution order
 * and the editor can render it without inventing a second explanation of precedence.
 *
 * ## Free is a rule of its own, never a zero price
 *
 * `priceUsdc: 0` is refused. A hosted control plane built on this core fails closed on a quote
 * whose `price <= 0`, and nothing below `USDC_FLOOR` can settle at all, so a zero rule would
 * store an intent the money path can never honour.
 *
 * `free: true` says it instead. A free rule resolves like any other (the most specific match wins),
 * and a rule naming no money field beside a free one charges the site price, which is how a priced
 * section inside a free one is written. When a free rule wins, `quote` returns no quote, which is the
 * free read every runtime already serves for a page the credits source does not know. So a free
 * section can hold a priced one and a priced section a free one, which `excludePrefixes` cannot: an excluded path is never sent to the gate, so
 * nothing inside it can be priced again.
 */
import { matchesPublisherPattern, specificity } from "@naulon/sdk/rsl";
import { USDC_FLOOR } from "./types.ts";

/**
 * One price rule. Both money fields are optional and absent means INHERIT the site value —
 * a rule that raises the citation multiple on one section without touching its read price is
 * a real thing to want, and spelling it means writing only the field you are changing.
 */
export interface PriceRule {
  /** RFC 9309 path pattern — robots.txt syntax, `*` and a trailing `$`. Leading slash. */
  pattern: string;
  /** Absent ⇒ inherit the site base price. */
  priceUsdc?: number;
  /** Absent ⇒ inherit the site citation multiplier. */
  citationMultiplier?: number;
  /**
   * Binds the rule to ONE agent: a Web Bot Auth identity (its signature directory host, e.g.
   * `chatgpt.com`), lowercased. Absent ⇒ the rule prices every agent.
   *
   * Only a VERIFIED identity can select an agent rule. A User-Agent string is whatever the caller
   * says it is, so a cheaper rule keyed on one would be claimable by any scraper. A signature is the
   * one identity an agent cannot put on, so it is the only one a price may follow. It cannot be
   * forced on, though: an agent that stops signing is priced by the agentless rules, so a rule
   * dearer than those is collected only while that agent signs. An agent rule outranks every
   * agentless rule for the agent it names, whatever their specificity: "this company pays this" is
   * the more specific statement.
   */
  agent?: string;
  /**
   * The paths this rule matches read free: no quote, no 402, the read a person gets. Carries no
   * money field, because a free rule that also named a price would be two answers to one question.
   */
  free?: true;
}

/** More than this is not a pricing policy, it is an import that went wrong. */
export const MAX_PRICE_RULES = 50;
/** Longer than this is not a path pattern. The longest real URL path we serve is ~120. */
export const MAX_PATTERN_LEN = 200;

/** A signature directory host is a DNS name; longer than this is not one. */
export const MAX_AGENT_LEN = 253;
const AGENT_ID = /^[a-z0-9.-]+$/;

/** Printable ASCII, space excluded — the only bytes a URL path pattern may carry verbatim. */
const PRINTABLE_PATH = /^[\x21-\x7e]+$/;

/**
 * Normalise a publisher's rule list for storage, or throw with a message a person can act on.
 *
 * Returns a NEW array sorted most-specific-first — the order `resolvePriceRule` scans and the
 * order an editor should render. Never mutates the input. Ties (two different patterns of equal
 * specificity that could both match one path) keep their authored order, which is a stable
 * sort's own guarantee and is asserted by the tests rather than left to the engine.
 */
/**
 * Validate ONE RFC 9309 path pattern; return it trimmed, or throw a sentence a person can act on.
 *
 * `label` names the list the pattern came from ("price rule", "licence scope") so the message says
 * WHICH list is wrong, which is the only thing the caller knows and the validator does not.
 *
 * Shared by price rules and licence scopes deliberately. The header above is a warning about what
 * a second pattern dialect costs; two validators of one dialect is that second dialect with extra
 * steps, and it drifts the first time one of them learns a rule the other does not.
 */
export function normalizePathPattern(pattern: unknown, label: string): string {
  if (typeof pattern !== "string") throw new Error(`a ${label} has no pattern`);
  const p = pattern.trim();
  if (p === "") throw new Error(`a ${label} has an empty pattern`);
  if (!p.startsWith("/")) {
    throw new Error(`${label} "${p}" must start with "/" — an RFC 9309 pattern is an absolute path`);
  }
  if (p.length > MAX_PATTERN_LEN) {
    throw new Error(`${label} "${p.slice(0, 40)}…" is too long (max ${MAX_PATTERN_LEN})`);
  }
  // A pattern reaches a path comparison. Whitespace or a control character in it is a matcher
  // operating on something that is not a path, and it is far likelier to be a paste artefact
  // than an intent — a URL path carries %20, never a raw space.
  if (!PRINTABLE_PATH.test(p)) {
    throw new Error(`${label} "${p}" has a character that is not printable ASCII — percent-encode it (a space is %20)`);
  }
  return p;
}

/**
 * Validate a LIST of patterns and return it deduped and most-specific-first — the order
 * `matchesPattern` scanning should follow, the same order `normalizePriceRules` returns.
 *
 * `max` is the caller's ceiling: a price list and a licence scope have different reasons to cap,
 * so neither number belongs here.
 */
export function normalizePathPatterns(
  input: readonly unknown[],
  label: string,
  max: number,
): string[] {
  if (input.length > max) throw new Error(`too many ${label} patterns (max ${max})`);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const p = normalizePathPattern(raw, label);
    if (seen.has(p)) {
      throw new Error(`${label} "${p}" is listed twice`);
    }
    seen.add(p);
    out.push(p);
  }
  return out.sort((a, b) => specificity(b) - specificity(a));
}

export function normalizePriceRules(input: readonly unknown[]): PriceRule[] {
  if (input.length > MAX_PRICE_RULES) {
    throw new Error(`priceRules exceeds ${MAX_PRICE_RULES} entries`);
  }
  const seen = new Set<string>();
  const out: PriceRule[] = [];

  for (const raw of input) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("priceRules contains an entry that is not an object");
    }
    const { pattern, priceUsdc, citationMultiplier, agent, free } = raw as Record<string, unknown>;

    const p = normalizePathPattern(pattern, "price rule");
    let a: string | undefined;
    if (agent !== undefined && agent !== null && agent !== "") {
      if (typeof agent !== "string") throw new Error(`price rule "${p}" names an agent that is not text`);
      a = agent.trim().toLowerCase();
      if (a.length > MAX_AGENT_LEN || !AGENT_ID.test(a)) {
        throw new Error(`price rule "${p}" names agent "${agent}", which is not a signature directory host such as chatgpt.com`);
      }
    }
    const key = a === undefined ? p : `${a}\u0000${p}`;
    if (seen.has(key)) {
      throw new Error(
        a === undefined
          ? `price rule "${p}" is listed twice — two prices for one pattern have no resolution order`
          : `price rule "${p}" for ${a} is listed twice — two prices for one pattern have no resolution order`,
      );
    }

    const rule: PriceRule = { pattern: p };
    if (a !== undefined) rule.agent = a;

    if (free !== undefined && free !== null && free !== false) {
      if (free !== true) throw new Error(`price rule "${p}" has a free flag that is not true or false`);
      const named = (v: unknown) => v !== undefined && v !== null;
      if (named(priceUsdc) || named(citationMultiplier)) {
        throw new Error(`price rule "${p}" is free and also names a price — a free rule carries no price`);
      }
      rule.free = true;
      seen.add(key);
      out.push(rule);
      continue;
    }

    if (priceUsdc !== undefined && priceUsdc !== null) {
      if (typeof priceUsdc !== "number" || !Number.isFinite(priceUsdc)) {
        throw new Error(`price rule "${p}" has a price that is not a number`);
      }
      // Deliberately NOT `>= 0`. See the header: a zero-priced rule stores an intent the settle
      // path refuses, which is worse than refusing it here where there is somewhere to say why.
      if (priceUsdc < USDC_FLOOR) {
        throw new Error(
          `price rule "${p}" is priced below ${USDC_FLOOR} USDC, which cannot settle — to make a section free, mark the rule free`,
        );
      }
      rule.priceUsdc = priceUsdc;
    }

    if (citationMultiplier !== undefined && citationMultiplier !== null) {
      if (typeof citationMultiplier !== "number" || !Number.isFinite(citationMultiplier)) {
        throw new Error(`price rule "${p}" has a citation multiplier that is not a number`);
      }
      if (citationMultiplier <= 0) {
        throw new Error(
          `price rule "${p}" has a citation multiplier of ${citationMultiplier} — it must be greater than zero`,
        );
      }
      rule.citationMultiplier = citationMultiplier;
    }

    seen.add(key);
    out.push(rule);
  }

  // A rule that overrides neither field charges the site price. That says something only where a
  // free rule could otherwise reach the path ("free /news, but /news/analysis is charged"); in a list
  // with no free rule it is a row a publisher will read as doing something when it does nothing.
  if (!out.some((r) => r.free)) {
    const idle = out.find((r) => r.priceUsdc === undefined && r.citationMultiplier === undefined);
    if (idle) throw new Error(`price rule "${idle.pattern}" sets neither a price, a citation multiplier nor free — it would change nothing`);
  }

  // Agent rules first, then most specific first. `sort` is stable in every runtime we target
  // (ES2019 requires it), so equal-rank rules keep the order the publisher wrote them in.
  return out.sort(
    (a, b) =>
      Number(b.agent !== undefined) - Number(a.agent !== undefined) || specificity(b.pattern) - specificity(a.pattern),
  );
}

/**
 * The rule that governs `target` (path plus query, `matchTarget`), or undefined when none does.
 * `verifiedAgent` is a signature-verified identity and nothing else: an unverified caller passes
 * undefined and is priced by the agentless rules alone.
 * A rule is a PUBLISHER pattern, so `/a$` also governs `/a?page=2` (`publisherPatterns`).
 *
 * Pure, synchronous and allocation-free on the miss path — it runs inside the price formula on
 * every priced request. It assumes the list is already normalised (most-specific-first); an
 * un-normalised list still resolves, just in the caller's order, which is why normalisation is
 * the write path's job and not re-done here per request.
 */
export function resolvePriceRule(
  rules: readonly PriceRule[] | undefined,
  target: string | undefined,
  verifiedAgent?: string,
): PriceRule | undefined {
  if (!rules || rules.length === 0 || target === undefined) return undefined;
  const agent = verifiedAgent?.toLowerCase();
  const t = normalizeMatchTarget(target);
  // A free rule is matched on the path alone. Free is the one outcome that costs the caller nothing,
  // so a match the caller could reach by writing a query (`/premium/x?ref=free` against a free
  // `/*free`) would let any agent read a priced page free.
  const q = t.indexOf("?");
  const path = q === -1 ? t : t.slice(0, q);
  let won: PriceRule | undefined;
  for (const rule of rules) {
    // An agent rule is invisible to every caller but the verified agent it names.
    if (rule.agent !== undefined && rule.agent !== agent) continue;
    if (matchesPublisherPattern(rule.pattern, rule.free ? path : t)) {
      won = rule;
      break;
    }
  }
  return won?.free ? freeUnderEverySpelling(rules, agent, path, won) : won;
}

/**
 * Free only when the free rule still wins under every spelling an origin may serve as the same page.
 *
 * The gate forwards the path as written, and origins disagree about which spellings are one page:
 * nginx decodes `%2F`, servlet containers drop `;params`, IIS ignores case, Express answers a
 * trailing slash. A spelling that falls out of a priced rule into a free one would read the priced
 * page for nothing: `/premium%2Fx` under a free `/*` is the `/premium/*` page on nginx. The check
 * costs nothing on a priced read: it runs only after a free rule has won.
 *
 * A trailing slash is weighed more gently: `/news` under a free `/news/` legitimately falls to the
 * site price, so dropping the slash may find no rule, but it may never find a priced one.
 */
function freeUnderEverySpelling(
  rules: readonly PriceRule[],
  agent: string | undefined,
  path: string,
  free: PriceRule,
): PriceRule | undefined {
  const page = canonicalPath(path);
  const bare = page.length > 1 && page.endsWith("/") ? page.slice(0, -1) : page;
  for (const [spelling, fold, mayMiss] of [
    [page, false, false],
    [page, true, false],
    [bare, false, true],
    [bare, true, true],
  ] as const) {
    if (spelling === path && !fold) continue;
    const r = firstRule(rules, agent, fold ? spelling.toLowerCase() : spelling, fold);
    if (r?.free) continue;
    if (r === undefined && mayMiss) continue;
    return r;
  }
  return free;
}

/** The first path rule a path meets, optionally with case ignored on both sides. */
function firstRule(rules: readonly PriceRule[], agent: string | undefined, path: string, fold: boolean): PriceRule | undefined {
  for (const rule of rules) {
    if (rule.agent !== undefined && rule.agent !== agent) continue;
    if (matchesPublisherPattern(fold ? rule.pattern.toLowerCase() : rule.pattern, path)) return rule;
  }
  return undefined;
}

/**
 * The page an origin is most likely to serve for `path`: `%2F`, `%3B` and `%2E` decoded, `;params`
 * dropped from each segment, empty segments collapsed and `.` and `..` resolved. A trailing slash
 * is kept; the caller weighs it on its own.
 */
function canonicalPath(path: string): string {
  const decoded = path.replace(/%2[Ff]/g, "/").replace(/%3[Bb]/g, ";").replace(/%2[Ee]/g, ".");
  const out: string[] = [];
  for (const part of decoded.split("/")) {
    const seg = part.split(";")[0] ?? "";
    if (seg === "" || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  const trailing = decoded.endsWith("/") && out.length > 0;
  return `/${out.join("/")}${trailing ? "/" : ""}`;
}

/** RFC 3986 §2.3: these never need escaping, so `%61` and `a` are the same path to any origin. */
const UNRESERVED_ESCAPE = /%(?:4[1-9A-Fa-f]|5[0-9Aa]|6[1-9A-Fa-f]|7[0-9Aa]|3[0-9]|2[DdEe]|5[Ff]|7[Ee])/g;

/**
 * The target a rule is matched against: repeated slashes in the path collapsed to one, and
 * percent-escapes of unreserved characters decoded, before the query.
 *
 * Rules nest (a priced `/news/analysis` inside a free `/news`), so a path an origin serves as the
 * priced page must never be spellable as one only the free rule matches. `/news//analysis/x` and
 * `/news/%61nalysis/x` reach the same page on most origins; unnormalised, both slipped past the priced
 * rule and read free. Reserved escapes (`%2F`, `%3F`) are left alone: decoding them changes the path.
 */
export function normalizeMatchTarget(target: string): string {
  const q = target.indexOf("?");
  const path = q === -1 ? target : target.slice(0, q);
  const rest = q === -1 ? "" : target.slice(q);
  const clean = path.replace(UNRESERVED_ESCAPE, (e) => String.fromCharCode(parseInt(e.slice(1), 16))).replace(/\/{2,}/g, "/");
  return clean + rest;
}
