/**
 * The settlement tail — the side-effecting half that runs AFTER `decide()` says a
 * machine presented a payment. Verifies + settles the buyer→author payment
 * (custody-free), builds the attributed event, mints the re-read license, and
 * best-effort persists + reports it.
 *
 * Extracted so BOTH consumers share one code path:
 *   - the gate's `createApp` reverse proxy (the fleet-proxied toll), and
 *   - the hosted `POST /_naulon/verify` the in-app SDK middleware calls (the
 *     self-host-enforcement toll — the agent's own IP hits the origin).
 *
 * Custody-free: `verifyAndSettle` moves money buyer→author directly; this never
 * pools or holds USDC. Idempotent on `event.id`; a ledger/emit hiccup never costs
 * the agent its receipt (money already moved), so both are best-effort.
 */
import { randomUUID } from "node:crypto";
import {
  activeNetwork,
  getConfig,
  mintLicense,
  networkByCaip2,
  usdc,
  walletAddress,
  type AttributedEvent,
  type EventMandate,
  type ForgoneLeg,
  type LicenceFacts,
  type LicenseTerm,
  type PaymentEvidence,
  type PublisherConfig,
  type Usdc,
} from "@naulon/shared";
import type { Quote, SettlementLegReq } from "@naulon/enforce";
import { licensing } from "./licensing.ts";
import { record } from "./eventLog.ts";
import { emitSettlementWebhook } from "./webhookSink.ts";
import { verifyAndSettle } from "./x402.ts";

const cfg = getConfig();
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/**
 * What a per-read toll sells, in RSL 1.0's vocabulary.
 *
 * `ai-input` is grounding: read it, quote it, reason over it, show it to the principal who paid.
 * It is deliberately NOT `ai-train` (never sold) and carries no republication right — a toll buys
 * one reader one read, not a licence to redistribute. Stated here so the buyer's agent can act on
 * it instead of inferring, which it did badly and expensively.
 */
export const DEFAULT_TOLL_TERMS: LicenseTerm[] = ["ai-input"];

export interface SettleResult {
  ok: boolean;
  /** Set on failure — the x402 verify/settle error (drop the caller to a 402). */
  error?: string;
  /** Set on failure — `verify` when nothing was broadcast, `settle` when the author leg's relay
   *  failed. Carried verbatim from `verifyAndSettle`; see `VerifyResult.stage`. */
  stage?: "verify" | "settle";
  /** The payment rail could not be asked; nothing was broadcast. See `VerifyResult.unavailable`. */
  unavailable?: true;
  settlementRef?: string;
  /** The resolved payer wallet (a real 0x… address, else undefined). */
  payer?: string;
  /** The x402 `PAYMENT-RESPONSE` header value to echo back to the buyer. */
  responseHeader?: string;
  /** The minted Citation License (re-read entitlement); absent for a zero-address payer. */
  licenseJws?: string;
  /**
   * The attributed event's id — which is also the minted licence's `jti`.
   *
   * Returned so a caller that has to key its OWN record by the licence — a control plane built on
   * this core keys a sale row by the jti, so a verifier resolves one from the other — does not
   * have to base64-decode the token it was just handed. Reading an id out of an unverified JWS is
   * a habit worth not starting, even on a token we minted a line earlier.
   *
   * Always set on a successful settle, including when licensing is off and no token was minted.
   */
  eventId?: string;
  /**
   * Legs this buyer was asked for and never authorized (the stock-payer path, naulon#73).
   * Booked onto the ledger row here; also returned so the CALLER can tell the buyer the truth —
   * `crawler-charged` is what money moved, and for a stock payer that is the ask minus this.
   * Absent on every normal settle.
   */
  forgoneLegs?: ForgoneLeg[];
}

export interface SettleArgs {
  payment: string;
  legs: SettlementLegReq[];
  quote: Quote;
  publisher: PublisherConfig;
  /**
   * The Host this toll was collected on — stamped onto the `AttributedEvent`.
   *
   * REQUIRED, unlike the event field it feeds. The field is optional so historical rows stay
   * valid; the argument is required because a caller cannot settle without knowing which host it
   * just tolled, and an optional one would let a caller silently write host-less rows that no
   * downstream reader can repair. Both call sites (the gate's proxy handler and the hosted
   * `/verify`) have it in scope already.
   */
  host: string;
  /** Set only for a crawler-route request; stamped onto the event as `servedVia`. */
  servedVia?: "ingress";
  /** Single timestamp shared with the advertised 402 (build402) — pass decide()'s `now`. */
  now: number;
  /**
   * A licence SALE rather than a toll.
   *
   * A toll is one payment for one slug, made AFTER a read, and mints the short-window access
   * licence this gate has always minted — that is what `licence` being absent means, and the
   * minted token is then byte-identical to before this field existed.
   *
   * A sale is one payment for a SCOPE and a PERIOD, made BEFORE any read. The money path is
   * identical (the same verify, the same buyer→author legs, the same custody-free rule), so it
   * settles through here rather than through a second implementation; the only difference is
   * what the minted claim says. These four fields are the difference, and they are handed to
   * `mintLicense` unchanged — this layer decides nothing about them, because pricing a scope and
   * deciding who may buy one are the control plane's business, not the gate's.
   *
   * `period` is the PURCHASED term and is independent of `LICENSE_TTL_SECONDS`, which stays the
   * re-read window and stays capped. A licence that entitles a read still expires.
   */
  licence?: LicenceFacts;
  /**
   * The canonical URL being bought, `https://<host><path>` with no query string. Optional because
   * a caller settling on behalf of a publisher's own site may know only the slug.
   */
  resource?: string;
  /**
   * sha256 (hex) of the body about to be served. Only a caller holding the bytes BEFORE the money
   * moves can state it, which on the gate is the safe-method prefetch path.
   */
  contentSha256?: string;
  /**
   * The standing authorization this read was charged under, when a licence authority returned the
   * payment rather than the buyer signing it at request time. Stamped on the row so the permanent
   * record can say so.
   */
  mandate?: EventMandate;
}

export async function settleAndAttribute(args: SettleArgs): Promise<SettleResult> {
  const { payment, legs, quote: q, publisher, host, servedVia, now, licence, resource, contentSha256 } = args;

  // A SALE IS ALL OR NOTHING; A TOLL IS NOT. Derived from `licence` rather than taken as its own
  // argument, because they are the same fact: a sale is exactly the payment that buys one
  // indivisible thing from many payees, and a caller able to pass one without the other could ship
  // a sale that pays some of its authors and issues nothing. See `VerifyOptions.requireEveryLeg`.
  const result = await verifyAndSettle(payment, legs, now, publisher.id, { requireEveryLeg: licence !== undefined });
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      ...(result.stage ? { stage: result.stage } : {}),
      ...(result.unavailable ? { unavailable: true as const } : {}),
    };
  }

  // Paid: money has moved, so nothing below may turn this into a refusal. A refusal would send the
  // buyer a fresh offer for a read they already paid for. A throw here keeps the payment and the
  // receipt and drops only what failed to build (the licence and the ledger row), loudly.
  try {
    // What this buyer was asked for and never authorized, carried through PER LEG. Summing it here
    // is what made a co-author's unpaid cut report as naulon's own uncollected fee: the settle layer
    // knows the roles and the payees, and a total throws both away. The layer that owns the ledger
    // row records what happened; deciding what each leg MEANS belongs to whoever reads it.
    const forgoneLegs = result.forgoneLegs ?? [];
    const payerResolved = /^0x[0-9a-fA-F]{40}$/.test(result.payer ?? "") ? result.payer! : ZERO_ADDRESS;
    const { event, licenseJws } = attribute(args, {
      amount: usdc(q.price),
      payerResolved,
      settlementRef: result.settlementRef ?? "unknown",
      settled: true,
      forgoneLegs,
      ...(result.evidence ? { evidence: result.evidence } : {}),
    });

    // Persist best-effort. A failure here is logged, never surfaced to the agent
    // (it already paid and holds a valid receipt).
    await record(event).catch((err: unknown) => {
      console.error("[tollgate] ledger write failed (payment already settled on-chain):", err);
    });

    // Wire #4, self-host webhooks — the ONLY settlement report now. The origin-mirror that used to
    // run beside it (`emitSettlement` → POST ${originUrl}/api/credits/settlement, HMAC-signed) is
    // gone: it was a second delivery mechanism for the same fact, with its own retry engine, its own
    // delivery-state store and its own secret, and a publisher had to implement a receiver endpoint
    // to get what a webhook subscription now gives them. Host is derived from the publisher origin so
    // a hostFilter can match; dark-safe + never throws.
    const webhookHost = (() => {
      try {
        return new URL(publisher.originUrl).host;
      } catch {
        return null;
      }
    })();
    void emitSettlementWebhook(event, webhookHost).catch((err: unknown) => {
      console.error("[tollgate] webhook emit threw (payment already settled):", err);
    });

    return {
      ok: true,
      eventId: event.id,
      settlementRef: result.settlementRef,
      payer: payerResolved === ZERO_ADDRESS ? result.payer : payerResolved,
      responseHeader: result.responseHeader,
      licenseJws,
      // Spread so the key is ABSENT on every normal settle, exactly as it is on the ledger row —
      // a caller checking `forgoneLegs` gets undefined, never an empty array meaning the same thing.
      ...(forgoneLegs.length > 0 ? { forgoneLegs } : {}),
    };
  } catch (err) {
    console.error("[tollgate] attribution threw AFTER the payment settled; serving with the receipt and no licence:", err);
    return {
      ok: true,
      settlementRef: result.settlementRef,
      payer: result.payer,
      responseHeader: result.responseHeader,
      ...(result.forgoneLegs && result.forgoneLegs.length > 0 ? { forgoneLegs: result.forgoneLegs } : {}),
    };
  }
}

/** What the row stands on: the settlement that paid it, or none for a read charged to an account. */
interface Basis {
  amount: Usdc;
  /** A real 0x… payer, or the zero address when none resolved (an account read has none). */
  payerResolved: string;
  settlementRef: string;
  /** True when money moved on chain: the row names the chain and the licence may bind the payer. */
  settled: boolean;
  forgoneLegs: ForgoneLeg[];
  evidence?: PaymentEvidence;
  /** The licence subject when it is not the payer wallet. */
  subject?: string;
  /** The event id (and so the licence jti) when the caller already holds one; otherwise a fresh UUID. */
  id?: string;
}

/**
 * Build the attributed event and mint its licence, the half both a settled read and an account read
 * share. Throws only on a programming error; callers keep what they already delivered.
 */
function attribute(args: Omit<SettleArgs, "payment">, basis: Basis): { event: AttributedEvent; licenseJws?: string } {
  const { legs, quote: q, publisher, host, servedVia, now, licence, resource, contentSha256 } = args;
  const { payerResolved, forgoneLegs } = basis;
  // Resolve the chain from the author leg the 402 advertised (per-tenant), falling back to the
  // fleet default, so the licence and the earnings settlement both name the chain the publisher is
  // paid on, not a global.
  const settleNet = networkByCaip2(legs[0]?.requirements.network ?? "") ?? activeNetwork();
  const licenseNetwork = {
    chainId: settleNet.chainId,
    usdc: settleNet.usdc,
    gateway: settleNet.gatewayWallet,
  };

  const event: AttributedEvent = {
    // Full UUID — this is also the license `jti`. A sliced/derived id risks a
    // collision that would make the supabase ignore-duplicates path silently drop
    // a second paid event and make /licenses/:jti return the wrong one.
    id: basis.id ?? randomUUID(),
    // Attribute the event to the resolved publisher (the default resolver's id is
    // "default"). A single optional tag; the single-tenant drain never reads it.
    publisherId: publisher.id,
    // The host that was tolled. A publisher can serve many; without this the ledger can only say
    // the PUBLISHER earned recently, never which of its domains did.
    host,
    ...(servedVia ? { servedVia } : {}),
    slug: q.slug,
    kind: q.kind,
    amount: basis.amount,
    payees: q.payees,
    payerAddress: walletAddress(payerResolved),
    settlementRef: basis.settlementRef,
    // Stamp the settle chain so a later drain re-sends on the same chain (survives
    // a multi-network fleet). Absent on pre-per-tenant events ⇒ activeNetwork(), and on a read
    // charged to an account, which settled on no chain.
    ...(basis.settled ? { chainId: settleNet.chainId } : {}),
    // Book what a stock x402 payer left uncollected. Spread so the key is ABSENT on every normal
    // settle — the overwhelmingly common case — keeping the ledger row byte-identical to what it
    // was, rather than adding an empty array to millions of rows to describe nothing happening.
    ...(forgoneLegs.length > 0 ? { forgoneLegs } : {}),
    // What a SALE bought. Spread so a toll's row is byte-identical to what it was before sales
    // existed. It has to be on the ROW, not only in the token minted below: the
    // permanent citation record is minted from the STORED event by `/licenses/:jti/record`, long
    // after this function's `licence` argument is gone, so anything absent here can never appear
    // in the object a stranger verifies.
    ...(licence ? { licence } : {}),
    // The facts a stranger checks the permanent record against. Each is spread so a row that
    // cannot state one leaves it absent rather than empty, and all of them have to be on the ROW
    // for the same reason `licence` does: the record is minted from the stored event.
    ...(q.title ? { title: q.title } : {}),
    ...(resource ? { resource } : {}),
    ...(contentSha256 ? { contentSha256 } : {}),
    ...(publisher.termsDocument ? { termsDocument: publisher.termsDocument } : {}),
    ...(basis.evidence ? { evidence: basis.evidence } : {}),
    ...(args.mandate ? { mandate: args.mandate } : {}),
    at: now,
  };

  // Mint the receipt from the IN-MEMORY event, before persisting — a ledger hiccup must never cost
  // the reader its licence. A settled read with no real payer gets none (a zero-address bearer token
  // would be unscoped); an account read is scoped by its subject instead. Under holder-of-key
  // licensing an account read gets none either: it has no wallet to bind, and the re-read check asks
  // for proof only from a licence that names one, so an unbound licence would re-read as a bearer token.
  const subject = basis.subject ?? licence?.subject;
  const scoped = payerResolved !== ZERO_ADDRESS || (!basis.settled && subject !== undefined && !cfg.LICENSE_POP);
  let licenseJws: string | undefined;
  if (licensing && scoped) {
    licenseJws = mintLicense(
      {
        event,
        issuer: publisher.licenseIdentity,
        audience: publisher.licenseIdentity,
        ttlSeconds: cfg.LICENSE_TTL_SECONDS,
        payeesMode: cfg.LICENSE_PAYEES_MODE,
        tieBreak: cfg.PRIMARY_PAYEE_TIEBREAK,
        title: q.title,
        network: licenseNetwork,
        // Holder-of-key: bind to the (already non-zero) payer wallet so re-reads
        // need a proof-of-possession. Off → a v1 bearer license, demo unchanged. An account read
        // has no wallet to bind.
        popBindAddress: cfg.LICENSE_POP && payerResolved !== ZERO_ADDRESS ? payerResolved : undefined,
        // `scope`, `period` and `subject` stay ABSENT on a toll — a toll is one payment for one
        // slug, and `mintLicense` reads absent as exactly that.
        ...(licence?.scope ? { scope: licence.scope } : {}),
        // `terms` does NOT stay absent any more, and that is a deliberate break with the
        // byte-parity the three below still keep.
        //
        // A toll was the one purchase that stated nothing about what it bought: the sale path
        // populated the W6 vocabulary and the toll path — the common case, the one the rail runs
        // on — carried none of it. A buyer therefore received bytes, a jti, and no machine-readable
        // statement of rights, so every agent holding a paid read had to guess, and guessed the
        // most restrictive thing available. `ai-input` is not a new grant; it is the name of what
        // a citation toll has always sold, finally written down where the buyer can read it.
        terms: licence?.terms ?? DEFAULT_TOLL_TERMS,
        ...(licence?.period ? { period: licence.period } : {}),
        ...(subject ? { subject } : {}),
      },
      licensing.key,
      now,
    );
  }
  return { event, ...(licenseJws ? { licenseJws } : {}) };
}

/**
 * Record a read the licence authority already charged to an account it keeps. `settleAndAttribute`
 * without the on-chain half: the same event and licence, no settlement reference, no chain, and no
 * settlement webhook, because nothing settled. The amount is the authority's, in integer micro-USDC.
 *
 * Never refuses: by the time this runs the bytes are in hand and the account is charged. A throw
 * while building drops the licence and the row, loudly, and the read is still served.
 */
export async function recordAccountRead(
  args: Omit<SettleArgs, "payment"> & { amountMicro: number; subject: string; eventId: string },
): Promise<SettleResult> {
  try {
    const { event, licenseJws } = attribute(args, {
      amount: usdc(args.amountMicro / 1_000_000),
      payerResolved: ZERO_ADDRESS,
      settlementRef: "",
      settled: false,
      forgoneLegs: [],
      subject: args.subject,
      id: args.eventId,
    });
    await record(event).catch((err: unknown) => {
      console.error("[tollgate] ledger write failed for a read charged on account:", err);
    });
    return { ok: true, eventId: event.id, ...(licenseJws ? { licenseJws } : {}) };
  } catch (err) {
    console.error("[tollgate] attribution threw for a read charged on account; serving with no licence:", err);
    return { ok: true };
  }
}
