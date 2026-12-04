/**
 * Core domain types shared across the four naulon components.
 *
 * The thesis in one type: an attributed read/citation event resolves to one or
 * more author wallets, each owed a fraction of the toll. Attribution metadata
 * *is* the payout rule.
 */

// The wallet + credits contract primitives now live in @naulon/sdk (the
// publisher SDK — one source of truth for the money-routing wire contract).
// Imported for use in the gate-internal types below AND re-exported so every
// existing `from "@naulon/shared"` import keeps resolving unchanged.
import { walletAddress } from "@naulon/sdk";
import type { IdentityCheck } from "./crawlerProof.ts";
import type { WalletAddress, ArticleCredits, Contributor, CreditsResolver } from "@naulon/sdk";
import type { PaymentFailureReason } from "./paymentfailure.ts";
import type { LicenceFacts } from "./licence-facts.ts";
import type { ReadAttestation } from "./attest.ts";
import type { EventMandate } from "./licence-authority.ts";
export { walletAddress };
export type { WalletAddress, ArticleCredits, Contributor, CreditsResolver };

/** USDC amount in whole-token units (e.g. 0.001 = one tenth of a cent). */
export type Usdc = number & { readonly __brand: "Usdc" };

/** Gateway nanopayment floor. Amounts below this can't settle. */
export const USDC_FLOOR = 0.000001 as Usdc;

export function usdc(value: number): Usdc {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`invalid USDC amount: ${value}`);
  }
  return value as Usdc;
}

/** A reason a request must pay — what kind of machine consumption happened. */
export type TollKind = "read" | "citation";

/**
 * An author and the share of a toll they are owed.
 * `share` is a fraction in [0, 1]; shares across a split sum to 1.
 */
export interface AuthorShare {
  authorId: string;
  wallet: WalletAddress;
  share: number;
}

/** A 402 payment requirement the tollgate hands an agent. */
export interface PaymentRequirement {
  slug: string;
  kind: TollKind;
  price: Usdc;
  /** Where settlement lands — resolved author wallets + shares. */
  payees: AuthorShare[];
  /** Arc network coordinates the agent needs to construct payment. */
  network: { chainId: number; usdc: WalletAddress; gateway: string };
  /** Opaque nonce the agent echoes back in its signed payment. */
  nonce: string;
}

/**
 * Where attributed events are written and read. JSONL today; swap for
 * Supabase/Postgres by implementing this interface — callers (tollgate,
 * attribution, dashboard) don't change. Mirrors the CreditsResolver seam.
 */
export interface EventSink {
  record(event: AttributedEvent): Promise<void>;
  /**
   * Read events from the ledger. The optional `publisherId` filters to one
   * publisher's events — an embedding seam a downstream resolver-based deploy can
   * use to drain a single publisher in isolation. Omitted (the single-tenant
   * default, and every OSS caller — dashboard, attribution) returns every event.
   */
  readAll(publisherId?: string): Promise<AttributedEvent[]>;
  /**
   * Fetch a single event by id (= a license `jti`). Backs `GET /licenses/:jti`
   * without scanning the whole ledger — Supabase does a primary-key lookup;
   * jsonl short-circuits on the first match. Returns undefined if not found.
   */
  get(id: string): Promise<AttributedEvent | undefined>;
}

/** A settled, attributed event — the row the dashboard reads. */
/**
 * A leg the quote required and the buyer never authorized.
 *
 * Deliberately NOT a `PayoutLeg`: a PayoutLeg is an instruction to pay someone and carries a
 * validated `WalletAddress`, whereas this is a record that a payment did NOT happen. Branding it
 * would mean running an address validator on the settle path to describe money that did not move —
 * a throw where there is nothing to gain.
 *
 * It lives HERE rather than in `@naulon/tollgate` because `AttributedEvent` carries it and shared
 * is the base package; tollgate re-exports it so the settle surface reads unchanged.
 */
export interface ForgoneLeg {
  /** The ledger label the quote gave it ("operator", "coauthor", …). */
  role: string;
  /** Who would have been paid. Reported as advertised, not re-validated. */
  payTo: string;
  /** Atomic micro-USDC, integer string — the amount that went uncollected. */
  amount: string;
}

export interface AttributedEvent {
  id: string;
  /**
   * The publisher this event is attributed to — `PublisherConfig.id` (the default
   * resolver's is `"default"`). Optional: an embedding seam a downstream
   * resolver-based deploy uses to attribute earnings; the single-tenant core
   * neither filters nor drains on it, and every existing ledger row stays valid.
   */
  publisherId?: string;
  /**
   * The Host header this toll was collected on — the same identity the gate routes by, and the
   * same field `ObservationEvent` has carried since it existed.
   *
   * Optional for the same reason `publisherId` is: it is an embedding seam, and every ledger row
   * written before it existed stays valid. The single-tenant core neither filters nor drains on it.
   *
   * Why it is worth having: a publisher can serve MANY hosts, and without this the ledger can only
   * answer "has this publisher been paid recently", never "has THIS host been paid recently". A
   * resolver-based deploy that classifies per host then has to attribute a whole tenant's traffic
   * to each of its hosts — so a domain that has never been read once reads as actively earning. The
   * settle tail knows the host at the moment it writes the row; nothing downstream can recover it.
   */
  host?: string;
  /**
   * How the request reached the gate, when not by its own Host. `"ingress"`: the publisher's CDN
   * proxied it through the crawler-route ingress, and `host` is the site it named. Absent on every
   * other row, so rows written any other way are byte-identical to before this field existed.
   */
  servedVia?: "ingress";
  slug: string;
  kind: TollKind;
  amount: Usdc;
  payees: AuthorShare[];
  payerAddress: WalletAddress;
  /** Gateway settlement / batch reference. */
  settlementRef: string;
  /**
   * Every leg the quote required that this buyer never authorized — role, payee and amount, one
   * entry each. The booking side of honouring a STOCK x402 payment: such a client signs only
   * `accepts[0]` (the x402 spec defines `accepts` as alternatives and `payTo` as a single string),
   * and `build402` reduces `accepts[0]` to the PRIMARY author's own share — so on a co-authored,
   * fee-bearing toll the legs left here are the co-authors' cuts AND the operator fee together.
   *
   * **Per leg, never a sum.** A total cannot say whose money it was, and the two kinds are owed to
   * different people: an operator leg is naulon's, a coauthor leg is that author's. Summing them
   * made a co-author's unpaid cut report as naulon revenue — the exact confusion the fee-revenue
   * plane exists to end. It also cannot say WHICH co-author, and an author being shown someone
   * else's shortfall is worse than being shown none.
   *
   * A forgone leg has no signed authorization and no nonce, so it can never be a pending leg and
   * no drain can ever settle it. This row is the only trace it will ever leave — and it is the one
   * record BOTH settle paths write (the gate's proxy handler and the hosted `/verify`), so neither
   * path can book it differently.
   *
   * Optional, like `publisherId`/`host`: a multi-leg payer — the normal case — leaves it ABSENT
   * rather than `[]`, so "absent" and "nothing was forgone" are the same statement and no
   * historical row needs rewriting to say nothing happened.
   */
  forgoneLegs?: ForgoneLeg[];
  /**
   * The chain this event settled on (the per-tenant settlement network's chainId).
   * Optional: stamped by the settle tail so a later drain re-sends on the right
   * chain even across a multi-network fleet. Absent (every pre-per-tenant event) ⇒
   * the settlement body falls back to `activeNetwork().chainId`, unchanged.
   */
  chainId?: number;
  /**
   * What a SALE bought, when this event settled one: the scope, the RSL terms, the purchased
   * period and the buying subject. Absent on a toll — which is every event before W8 — so the
   * row stays byte-identical and nothing historical needs rewriting.
   *
   * It is on the EVENT and not only in the minted token because the access licence and the
   * citation record are two projections of ONE ledger row (`mintLicense` / `mintCitationRecord`).
   * `GET /licenses/:jti/record` mints the permanent projection from the stored row long after the
   * settle tail's in-memory `SettleArgs` is gone, so a fact the row does not carry cannot reach
   * it. Without this the permanent record of a scope purchase — the object a stranger checks, and
   * the whole product — could name the payment but not what was bought.
   */
  licence?: LicenceFacts;
  /**
   * The title of what was bought, as the credits contract named it at the moment of sale. The
   * citation record carries it so a record names a work, not a URL slug. Absent on older rows,
   * where the record falls back to the slug.
   */
  title?: string;
  /** The canonical URL that was bought: `https://<host><path>`, query string excluded. */
  resource?: string;
  /**
   * sha256 (lowercase hex) of the exact response body the gate served for this read. Lets anyone
   * holding a copy prove it is the text that was paid for. Absent when the gate did not serve the
   * bytes itself (a hosted `/verify`, where the publisher's own site serves them) and on a HEAD.
   */
  contentSha256?: string;
  /** The terms document in force at the moment of sale, pinned by hash. See `TermsDocument`. */
  termsDocument?: TermsDocument;
  /**
   * The buyer's own signature over the author leg. Present when the payment carried a real signed
   * authorization; absent on the mock rail, which has none. See `PaymentEvidence`.
   */
  evidence?: PaymentEvidence;
  /**
   * Present when the read was charged under a standing mandate rather than signed by the buyer at
   * request time. See `EventMandate`.
   */
  mandate?: EventMandate;
  /** Present only on a read that was recorded rather than bought: what the reader saw. */
  attest?: ReadAttestation;
  /** epoch ms — passed in by the caller (no ambient clock in shared code). */
  at: number;
}

/**
 * A publisher's machine-readable terms (an RSL document), pinned at the moment of sale.
 *
 * `sha256` is over the document BYTES as served at `url`, so a reader can fetch the URL today and
 * compare. When the publisher later changes their terms, the hash stops matching, and that is the
 * point: the record keeps the terms that were in force, not the ones in force now.
 */
export interface TermsDocument {
  url: string;
  /** sha256 of the document bytes, lowercase hex. */
  sha256: string;
}

/**
 * The buyer's signed EIP-3009 `TransferWithAuthorization` for the author leg, with the EIP-712
 * domain it was signed against.
 *
 * This is the part of a citation record the operator did not write. Anyone can recover the signer
 * from `signature` over (`domain`, `authorization`) and compare it with the record's payer, and can
 * ask the settlement rail for the transfer by `authorization.nonce`, which is unique per payment.
 * Neither check involves the gate that issued the record.
 */
export interface PaymentEvidence {
  scheme: "eip3009";
  domain: { name: string; version: string; chainId: number; verifyingContract: string };
  authorization: {
    from: string;
    to: string;
    value: string;
    validAfter: string;
    validBefore: string;
    nonce: string;
  };
  signature: string;
}

/**
 * What happened to a gated request, for the observability/audit plane. Unlike
 * `AttributedEvent` (which exists ONLY when money moved), an observation is
 * emitted for every gated-route decision — including the ones that earn nothing:
 * a crawler served free, an agent that got a 402 and walked away. That negative
 * space ("who is reading/scraping me without paying") is the audit product; the
 * settlement ledger structurally can't see it.
 */
/**
 * Why an agent read was served free. `classifyReason` says WHO the reader is; this says why it paid
 * nothing, which is a different question: a crawler on the site's charge list still reads free
 * when the site's terms give `ai-input` away.
 *  - `unpriced`: the page has no price (the credits source does not toll it).
 *  - `terms`:    the site's terms make AI reading free.
 *  - `fleet`:    the gate's own signed origin pull.
 *  - `unavailable`: the gate or its payment rail gave no verdict, so the read was served rather
 *    than refused. An outage, recorded so the publisher can see what it cost.
 *  - `rule`:     a path rule the publisher marked free covers the page.
 */
export const FREE_REASONS = ["unpriced", "terms", "fleet", "unavailable", "rule"] as const;
export type FreeReason = (typeof FREE_REASONS)[number];

/**
 * The gate's answer about a payment or a licence, carried as `verdict` on every body `/verify` and
 * `/license/check` write:
 *  - `paid`:        serve the resource (settled now, or a licence already paid for).
 *  - `refused`:     not paid; answer the agent with the 402 again.
 *  - `pending`:     a charge for this read is already running; answer 503 with `Retry-After`, never
 *    a second offer.
 *  - `unavailable`: the gate could not decide (its payment rail was down); serve the page.
 * Read it with `gateAnswer`, never by hand.
 */
export const GATE_VERDICTS = ["paid", "refused", "pending", "unavailable"] as const;
export type GateVerdict = (typeof GATE_VERDICTS)[number];

/** The `verdict` a gate body carries, or null when it carries none. */
export function gateVerdictOf(body: unknown): GateVerdict | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const v = (body as { verdict?: unknown }).verdict;
  return typeof v === "string" && (GATE_VERDICTS as readonly string[]).includes(v) ? (v as GateVerdict) : null;
}

/**
 * What a runtime does with an answer from `/verify` or `/license/check`: the body's `verdict` when it
 * has one; otherwise `refused` for a 4xx, and null (no verdict: serve the page) for anything else.
 * `status` is 0 when no answer arrived.
 *
 * A 4xx without a verdict is refused because a buyer can provoke one: the payment header is theirs,
 * so its size or bytes can trip a body limit (413), a WAF (403) or a rate limiter (429) in front of
 * the gate. Serving on that would make the header a free pass. Only a failure no request can choose
 * (no answer, a 5xx, a success without a verdict) serves the page.
 */
export function gateAnswer(status: number, body: unknown): GateVerdict | null {
  const v = gateVerdictOf(body);
  if (v !== null) return v;
  return status >= 400 && status < 500 ? "refused" : null;
}

export type ObservationVerdict =
  /** Read free — a human, or a crawler the publisher allow-listed (e.g. search). */
  | "served-free"
  /** An agent re-read on a valid, unexpired license (already paid earlier). */
  | "agent-reread"
  /** An agent got a 402 and presented no payment — the "scrape attempt, blocked". */
  | "denied"
  /** An agent the publisher explicitly blocked — refused 403, payment or not. */
  | "blocked"
  /** An agent presented payment that failed verify/settle — never served. */
  | "payment-failed"
  /**
   * An agent presented a payment we chose NOT to take, because the origin could not serve the
   * read. Nothing was charged and the origin's own status was passed back.
   *
   * Distinct from `payment-failed`: the PAYMENT was fine, the SALE was not. It is the publisher's
   * only signal that their catalog prices something their origin does not serve — invisible from
   * every other angle, because the quote is well-formed, the buyer is solvent, and the toll
   * "works". Before this existed the money moved first and the buyer received the origin's 404.
   */
  | "unservable"
  /** An agent paid; content served + license minted. Mirrors an `AttributedEvent`. */
  | "paid";

/**
 * What happened to a request, as far as every count and money figure is concerned. An observed read
 * (`observeOnly`) is stored as `denied` because that is what the publisher's policy decided, but the
 * publisher was observing, so the read was served and nothing was asked for: it is a free read, never
 * a denial and never missed money. Demand is read from `observeOnly` directly.
 */
export function effectiveVerdict(o: Pick<ObservationEvent, "verdict" | "observeOnly">): ObservationVerdict {
  return o.observeOnly ? "served-free" : o.verdict;
}

/**
 * The same vocabulary at RUNTIME — the one list anything that enumerates verdicts builds on.
 *
 * A union cannot be iterated, so every consumer that needed to count or render verdicts
 * hand-wrote its own copy, and three of them drifted: adding `unservable` above left the
 * dashboard's `traffic.ts`, `ops.ts` and `public/shell.js` on six entries. Both aggregators skip
 * a verdict they do not know (`if (o.verdict in byVerdict)`), so the new verdict counted toward
 * the total and toward none of the bars — the bars silently stopped summing. tsc could not see
 * it: those zero-maps are built with `Object.fromEntries(...) as Record<ObservationVerdict,
 * number>`, and a cast is a promise, not a check.
 *
 * The assertion below makes this list and the union one thing. Adding a member to either without
 * the other is a type error, not a runtime surprise.
 *
 * Order is presentation order — free → refused → money.
 */
export const OBSERVATION_VERDICTS = [
  "served-free",
  "agent-reread",
  "denied",
  "blocked",
  "payment-failed",
  "unservable",
  "paid",
] as const satisfies readonly ObservationVerdict[];

/** True only when A and B are the same type in both directions. */
type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Compile-time exhaustiveness: `OBSERVATION_VERDICTS` covers `ObservationVerdict` and nothing
 *  more. `satisfies` above already rejects an entry that is not a verdict; this rejects a verdict
 *  the list forgot — the direction that actually broke. */
const _verdictListIsExhaustive: MutuallyAssignable<
  ObservationVerdict,
  (typeof OBSERVATION_VERDICTS)[number]
> = true;
void _verdictListIsExhaustive;

/**
 * One gated-request observation. Telemetry only — it never gates a request or
 * moves money; emitting it must never change a serving decision. Higher volume
 * and lower value than `AttributedEvent`, so a sink is expected to TTL/sample it.
 */
export interface ObservationEvent {
  /** uuid. */
  id: string;
  /** The publisher this request resolved to (`PublisherConfig.id`); optional like `AttributedEvent`. */
  publisherId?: string;
  /** The Host header the request came in on. */
  host: string;
  /** Same as `AttributedEvent.servedVia`. Absent unless the request came through the ingress. */
  servedVia?: "ingress";
  /** The article slug the gate priced (empty string for a non-article gated path). */
  slug: string;
  /**
   * The request's pathname, without the query string. The slug is lossy (it drops the article
   * prefix), and a robots.txt rule or a price rule is written against the path, so a reader asking
   * "was this agent allowed here" needs the path itself. The query is left out because it can
   * carry a reader's own tokens. Optional so rows written before it existed stay valid.
   */
  path?: string;
  /**
   * The host of the page that sent a PERSON here (the `Referer` header's host), on human reads
   * only. It is what lets a publisher see readers arriving from an AI answer engine beside the
   * agents that engine sent to read. Host only: the rest of a referring URL can identify the
   * reader's own conversation, and a host is the whole answer to "which engine sent them".
   */
  referrerHost?: string;
  /** read | citation when the request reached the machine path; absent for a plain human read. */
  kind?: TollKind;
  verdict: ObservationVerdict;
  /** The classifier's call — what the gate thought the caller was. */
  classifiedAs: "human" | "agent";
  /** Why the classifier ruled that way (e.g. which UA pattern matched). */
  classifyReason?: string;
  /** Raw User-Agent — the MVP identity basis (spoofable; Web Bot Auth supersedes it). */
  agentUa?: string;
  /** True when the caller's Web Bot Auth signature (RFC 9421/Ed25519) verified. */
  verified?: boolean;
  /** The verified operator's directory host (e.g. "chatgpt.com"), when verified. */
  verifiedAgent?: string;
  /**
   * True when a signature was PRESENTED and failed verification — a masquerade
   * attempt (or a badly broken signer), distinct from plain unsigned traffic.
   */
  sigInvalid?: boolean;
  /** The crawler identity check, when the UA named a crawler with a known proof source. */
  identityCheck?: IdentityCheck;
  /** The operator whose claim decided `identityCheck` (`CRAWLER_PROOF` ids). */
  claimedOperator?: string;
  /** On `forged` rows only: the caller's /24 or /48. Never a full address. */
  forgedFrom?: string;
  /** The publisher was observing: this read was served, and no payment was asked for or taken. */
  observeOnly?: true;
  /** On an agent's `served-free` row: why nothing was charged. Absent on a human read (people
   *  always read free) and on rows written before the field existed. */
  freeReason?: FreeReason;
  /** On a priced agent read: whether the crawler's stated `crawler-max-price` /
   *  `crawler-exact-price` covered the ask. Absent when it stated none. */
  crawlerBudget?: "within" | "over";
  /** An observing publisher received a payment it did not settle. */
  paymentPresented?: true;
  /**
   * On a `paid` row: the id of the ledger row the payment settled as, which is also the licence
   * `jti`. It joins the read to its payment, payees and terms, and to the public record at
   * `/licenses/:jti/record`. Absent on every other verdict and on rows written before the field.
   */
  licenseJti?: string;
  /** The quoted price (paid → settled; denied/payment-failed → what they'd have paid = "earnings missed"). */
  price?: Usdc;
  /**
   * WHY a `payment-failed` failed — set only on that verdict, absent on every other. A closed set
   * ({@link PaymentFailureReason}), never the raw settle error, because this is shown to the
   * publisher and the raw string carries a counterparty address and leg amounts.
   *
   * Without it the audit plane counts failures it cannot explain: prod 2026-08-03 showed four
   * `payment-failed` rows that were indistinguishable from four broke buyers, when the real cause
   * was the publisher's own `settlement_network` pointing at a chain no buyer was funded on.
   */
  failureReason?: PaymentFailureReason;
  /**
   * How the body of a `paid` or `agent-reread` serve was produced: `gate` (extracted to markdown
   * here), `passthrough` (the origin served markdown) or `raw` (markdown was asked for, and no
   * article could be extracted). Absent when the agent asked for the page as served.
   */
  extraction?: "gate" | "passthrough" | "raw";
  /** Bytes sent to the agent, on `paid` and `agent-reread`. */
  servedBytes?: number;
  /** Bytes the origin returned for that same serve. */
  sourceBytes?: number;
  /** epoch ms — passed in by the caller (no ambient clock in shared code). */
  at: number;
}

/**
 * Where gated-request observations are written. A deliberate sibling of
 * `EventSink` — same backend story (jsonl / supabase), same one-way seam — but
 * write-only from the gate's side; the downstream audit BFF owns reads. Defaults
 * to a no-op so the open core records nothing unless a deploy opts in.
 */
export interface ObservationSink {
  record(observation: ObservationEvent): Promise<void>;
}
