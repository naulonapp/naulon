/**
 * `naulonMiddleware` — the framework-agnostic core of in-app toll enforcement.
 *
 * A tolled site on a per-IP rate-limiting edge (Vercel Free's 429) can't route
 * through the fleet's single egress IP without tripping the limit. This runs the
 * SAME `decide()` the gate runs, IN the publisher's own runtime, so the agent's
 * own IP reaches the origin — no fleet hop, no shared-IP 429. The control plane
 * still owns the money (hosted `/verify`) and the catalog (hosted `/quote`).
 *
 * The core takes a web `Request` and returns `{ response, setHeaders }`:
 *   - `response: Response` → SEND it, short-circuit the app (402 / 403).
 *   - `response: null` → PASS: let the app render locally. `setHeaders` (if any)
 *     must be applied to the app's OUTGOING response — a paid-OK request renders
 *     normally but still carries its `PAYMENT-RESPONSE` + license headers.
 *
 * Custody-free: the payment leg POSTs the buyer's signature to the hosted
 * `/verify`, which settles buyer→author directly. This middleware never holds USDC.
 */
import {
  decide,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  LICENSE_HEADER,
  type LicenseVerification,
} from "../decide.ts";
import {
  CRAWLER_CHARGED_HEADER,
  CRAWLER_EXACT_PRICE_HEADER,
  CRAWLER_MAX_PRICE_HEADER,
  CRAWLER_PRICE_HEADER,
  crawlerBudgetVerdict,
  declaredCrawlerBudget,
  formatCrawlerPrice,
  askMicroOf,
  totalChargedMicro,
} from "../crawlerPrice.ts";
import { PAYMENT_BODY_CONTENT_TYPE, paymentRequiredBody } from "../paymentBody.ts";
import { manifestUrl, paymentLinkHeader, X402_MANIFEST_PATH } from "../discoverability.ts";
import { agentGuide, guideLinks } from "../agentGuide.ts";
import { paymentFailureDetail } from "../paymentRemedy.ts";
import { render402 } from "../render402.ts";
import { headerSafe } from "../headerSafe.ts";
import { chargesReads, claimsIn, classifyPaymentFailure, externalUrl, getConfig, referrerHost, rslResponseHeaders, type PaymentFailureReason, type TollMode, type JwkSet } from "@naulon/shared";
import { sdkClientIp, type ClientIpOption } from "./clientIp.ts";
import { publicRequest, siteOption } from "../publicRequest.ts";
import { decidingClaim } from "../identity.ts";
import { httpCrawlerRangesSource, type CrawlerRangesSource } from "./rangesSource.ts";
import { jwksCache, type JwksCache } from "./jwks-cache.ts";
import type { QuoteSource } from "./quote-source.ts";
import { introspectLicence } from "@naulon/sdk/rsl";
import type { PublisherConfigSource, PublisherEnforcementConfig } from "./config-source.ts";
import type { DecideObs } from "../decide.ts";
import type { ObservationReport, ObservationReporter, ReportableVerdict } from "./observation-sink.ts";
import { gateAnswer, type FreeReason } from "@naulon/shared";

/** The gate-wide caches several site engines can share (see `gateCaches`). */
export interface GateCaches {
  jwks?: JwksCache;
  /** `null` turns the ranges check off for every engine holding this. */
  ranges?: CrawlerRangesSource | null;
}

export interface NaulonMiddlewareOptionsBase {
  /**
   * The site's toll config in `PublisherConfig` shape — `decide()` reads
   * `articlePrefixes` (or `gateScope`), `licenseIdentity`, `seoAllowlist`,
   * and `crawlerPolicy` from it.
   *
   * A LITERAL here is a second copy of state the control plane already owns, and it
   * cannot track a dashboard edit. Prefer `config` (below) and pass this only for a
   * self-hosted gate that has no control plane to ask. When both are given, the
   * control plane wins field by field and this is the cold-start floor.
   */
  publisher?: unknown;
  /**
   * Where the enforcement config comes from — `httpPublisherConfigSource(...)` for a
   * hosted tenant. Cached with stale-if-error, so this is not a per-request fetch.
   *
   * This is the difference between "the dashboard says charge OAI-SearchBot" and the
   * site actually charging it.
   */
  config?: PublisherConfigSource;
  /**
   * Answer `GET /license.xml` from the config this middleware already holds. Default **on**.
   *
   * The publisher is told to advertise that path in their robots.txt, and the middleware is already
   * in the request path for it — so making them mount a route (or hand-roll a rewrite to a
   * control-plane URL with their site id in it) was asking for wiring we can simply do. Measured on
   * a live site 2026-09-08: robots.txt carried the `License:` line and `/license.xml` returned 404,
   * because that wiring is easy to skip and nothing complains when you do.
   *
   * Set `false` if you serve your own document at that path and want yours to win. With no licence
   * in the config the request passes through untouched either way, so a publisher who already has a
   * rewrite keeps it.
   */
  serveLicense?: boolean;
  /**
   * Answer `GET /.well-known/x402` from the config this middleware already holds. Default **on**.
   *
   * Every 402 this middleware emits links there (`rel="payment"`), so an agent trying to pay follows
   * it at the one moment it matters, and a publisher should not have to mount a route for it. Same
   * shape as `serveLicense`: with no manifest in the config the request passes through untouched,
   * and `false` lets a publisher's own route win.
   */
  serveManifest?: boolean;
  /**
   * The site's own public address, e.g. `https://blog.example.com`. A server behind a proxy that
   * passes `Host` on works without it. Set it when TLS ends at the proxy, so a 402 names the
   * `https://` address, or when the proxy replaces `Host` (nginx does by default), or this server
   * only ever sees an internal name and the gate refuses to price it. See `publicRequest`.
   */
  site?: string;
  /** Price + payees source: `localQuoteSource` (own data) or `httpQuoteSource` (cloud). */
  quote: QuoteSource;
  /** The hosted `POST /verify` URL (settles the presented payment, custody-free). */
  verifyUrl: string;
  /** The publisher's `nln_live_` key — bearer-auth to `/verify` (and the cloud quote). */
  apiKey: string;
  /** Injectable fetch (tests); defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Injectable clock (tests); defaults to `Date.now`. */
  now?: () => number;
  /**
   * Enable API-mode license re-read verification. REQUIRED for a free re-read
   * (`naulon_read_held`) to work in API mode: the license is minted+signed by the
   * hosted gate, so this in-app enforcer must verify it against the GATE's published
   * JWKS — not its own (absent) signing key. Without this, `decide()` cannot verify a
   * gate-minted license and every licensed re-read 402s (re-charging a paid reader).
   * Always on, and these only tune it (JWKS URL derived from `verifyUrl`, issuer from
   * `publisher.licenseIdentity`): an in-app site holds no signing key, so the minting gate's
   * published keys are the only thing a licence can be checked against.
   */
  licenseVerification?: {
    /** The gate's JWKS URL. Default: `${new URL(verifyUrl).origin}/.well-known/naulon-jwks.json`. */
    jwksUrl?: string;
    /** The `iss`/`aud` the gate stamps for this publisher. Default: `publisher.licenseIdentity`. */
    issuer?: string;
    /** Cache TTL for the fetched JWKS (ms). Default 10 min. The gate rotates rarely; a
     *  stale JWKS is served if a refetch fails (stale-if-error), so a gate hiccup never
     *  turns a paid re-read into a 402. */
    cacheTtlMs?: number;
  };
  /**
   * Audit plane: report each decision this runtime witnessed (`httpObservationSink`, or
   * your own function). Optional — omit it and the middleware behaves exactly as before.
   *
   * Only the four verdicts nobody else can see are reported: served-free, agent-reread,
   * denied, blocked. The money verdicts belong to the hosted `/verify`, which writes them
   * from the settle outcome — so a paid read shows up on the Audit page whether or not
   * this is wired, and no integration can report earnings it did not settle.
   *
   * Fire-and-forget: never awaited, so it cannot delay or fail a reader's response.
   */
  observe?: ObservationReporter;
  /**
   * Where the caller's address comes from, for the crawler identity check. Default: detected from
   * the platform (Vercel, Netlify, Cloudflare Workers). Use `"cloudflare"` when Cloudflare sits in
   * front of another platform. `"none"` turns the check's address input off.
   */
  clientIp?: ClientIpOption;
  /**
   * The gate's crawler-ranges document. Default: `${new URL(verifyUrl).origin}/.well-known/naulon/crawler-ranges.json`,
   * cached for an hour. `false`: no ranges, so every claim reads `unverified`.
   */
  crawlerRanges?: false | { url?: string; ttlMs?: number };
  /**
   * Caches that belong to the gate rather than to a site: its published keys and its crawler
   * ranges. `naulonSites` passes one set to every site's engine so a platform with a thousand sites
   * fetches them once. A single site leaves this unset and gets its own.
   */
  gateCaches?: GateCaches;
}

/**
 * At least one source of publisher config is required, and the compiler enforces it:
 * a mount with neither can only ever pass every request through untolled, which is a
 * silently-disabled toll and exactly the class of failure this module exists to end.
 */
export type NaulonMiddlewareOptions = NaulonMiddlewareOptionsBase &
  ({ config: PublisherConfigSource } | { publisher: unknown });

/** Is this the licence document being fetched? GET/HEAD only — a POST to that path is the
 *  publisher's own business, and a licence is never written. */
function isLicenseRequest(req: Request, url: URL): boolean {
  return (req.method === "GET" || req.method === "HEAD") && url.pathname === RSL_DOCUMENT_PATH;
}

/** The path RSL examples use and every naulon pointer names. */
const RSL_DOCUMENT_PATH = "/license.xml";

function isManifestRequest(req: Request, url: URL): boolean {
  return (req.method === "GET" || req.method === "HEAD") && url.pathname === X402_MANIFEST_PATH;
}

export interface MiddlewareResult {
  /** A Response to send (short-circuit), or `null` to pass to the app. */
  response: Response | null;
  /** Headers to attach to the app's outgoing response on a pass (paid-OK receipt). */
  setHeaders?: Record<string, string>;
}

/** The hosted `/verify` success/refusal envelope. */
interface VerifyResponse {
  ok?: boolean;
  error?: string;
  settlementRef?: string;
  payer?: string;
  responseHeader?: string;
  licenseJws?: string;
  /** What the buyer was ACTUALLY charged, in integer micro-USDC, summed across the legs
   *  that settled. Not the ask: a stock x402 payer signs `accepts[0]` alone, so the
   *  operator fee and any co-author cut never left their wallet. Only the settling side
   *  knows which legs were forgone, so only it can report this — the in-app path cannot
   *  compute it and must not guess, because `crawler-charged` is a claim about money.
   *  Absent from an older control plane, in which case no `crawler-charged` is emitted. */
  chargedMicro?: string;
}

/**
 * The classifier's read of the caller, in the shape both audit hand-offs use — the
 * `/observe` report and the `agent` block on the `/verify` body. One builder, because
 * two copies of "how identity is spelled on the wire" is how they drift apart.
 * Absent fields are omitted rather than sent as `null`: the receiver treats absence as
 * "not observed", which is true, while `null` reads as "observed to be nothing".
 */
/**
 * The control plane's settled figure, or null. Strict on purpose: this number becomes
 * `crawler-charged`, a public claim about money that left a buyer's wallet, and it arrives
 * over the network from a service this runtime does not control. Anything that is not a
 * plain non-negative integer of micro-USDC — a float, a sign, an empty string, a value big
 * enough to lose precision — is treated as "not reported" rather than coerced, so the
 * header is absent instead of wrong. A magnitude cap keeps the value exactly representable.
 */
const MAX_REPORTED_MICRO_DIGITS = 15;
/**
 * The crawler's Web Bot Auth signature on this request, forwarded to the licence server verbatim.
 * All three headers or none: a partial set cannot verify and would only be noise.
 */
function signatureOf(req: Request): { signature?: { input: string; signature: string; agent?: string } } {
  const input = req.headers.get("signature-input");
  const signature = req.headers.get("signature");
  if (!input || !signature) return {};
  const agent = req.headers.get("signature-agent");
  return { signature: { input, signature, ...(agent ? { agent } : {}) } };
}

function chargedMicroOf(raw: string | undefined): bigint | null {
  if (raw === undefined) return null;
  if (!/^\d+$/.test(raw) || raw.length > MAX_REPORTED_MICRO_DIGITS) return null;
  return BigInt(raw);
}

function agentOf(obs: DecideObs): NonNullable<ObservationReport["agent"]> {
  return {
    ...(obs.agentUa !== undefined ? { ua: obs.agentUa } : {}),
    classifyReason: obs.classifyReason,
    ...(obs.verified !== undefined ? { verified: obs.verified } : {}),
    ...(obs.verifiedAgent !== undefined ? { verifiedAgent: obs.verifiedAgent } : {}),
    ...(obs.sigInvalid !== undefined ? { sigInvalid: obs.sigInvalid } : {}),
  };
}

/**
 * The config actually in force: the control plane's document over the local floor,
 * field by field.
 *
 * Remote wins because it is the copy a human can edit — the local object is a literal
 * in a deployed bundle, and a bundle is not a control plane. The merge is per FIELD
 * rather than all-or-nothing so a tenant that has set no `crawlerPolicy` still gets the
 * local one, instead of a partial document silently blanking it. `undefined` values are
 * stripped by the source for the same reason.
 *
 * Returns `undefined` when neither side supplied anything — the caller passes through.
 */
export function resolvePublisher(
  local: unknown,
  remote: PublisherEnforcementConfig | undefined,
): unknown {
  const hasLocal = typeof local === "object" && local !== null;
  const hasRemote = remote !== undefined && Object.keys(remote).length > 0;
  if (!hasLocal && !hasRemote) return undefined;
  if (!hasRemote) return local;
  return { ...(hasLocal ? (local as object) : {}), ...remote };
}

/**
 * How long the hosted /verify may take. It verifies every leg (up to 8 s each) and then settles on
 * chain, so it gets far longer than a lookup: this is a guard against a hung connection, not a
 * judgement on a slow settle. A read served on this timeout is not reported, because the gate may
 * still settle and record it.
 */
const VERIFY_TIMEOUT_MS = 60_000;

class VerifyTimeout extends Error {}

/** Same scheme, host and port. A URL that does not parse is never the same origin. */
function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export function naulonMiddleware(
  opts: NaulonMiddlewareOptions,
): (req: Request) => Promise<MiddlewareResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const clock = opts.now ?? Date.now;
  const cfg = getConfig();
  const rangesSource =
    opts.gateCaches?.ranges !== undefined
      ? opts.gateCaches.ranges
      : opts.crawlerRanges === false
      ? null
      : httpCrawlerRangesSource(opts.crawlerRanges?.url ?? `${new URL(opts.verifyUrl).origin}/.well-known/naulon/crawler-ranges.json`, {
          fetchImpl: doFetch,
          now: clock,
          ...(opts.crawlerRanges?.ttlMs ? { ttlMs: opts.crawlerRanges.ttlMs } : {}),
        });

  // API-mode license verification: a cached fetcher for the minting gate's JWKS. Built
  // once; each request reuses the cached keys until the TTL lapses, then refetches. On a
  // refetch failure the last-good JWKS is kept (stale-if-error) so a gate hiccup never
  // turns a paid re-read into a 402.
  const resolveVerification = (() => {
    const lv = opts.licenseVerification ?? {};
    const keys =
      opts.gateCaches?.jwks ??
      jwksCache(lv.jwksUrl ?? `${new URL(opts.verifyUrl).origin}/.well-known/naulon-jwks.json`, {
        ttlMs: lv.cacheTtlMs ?? 600_000,
        fetchImpl: doFetch,
        now: clock,
      });
    const jwksUrl = keys.url;
    // `issuer` is resolved PER REQUEST from the config actually in force, not read once
    // from a literal at mount time. Pinning iss/aud to a hand-written constant is how a
    // licence stops verifying the day the control plane restyles what it stamps — and the
    // symptom is a paid reader being charged twice, which nobody reports as a bug.

    const refresh = (): Promise<{ reason: string; transient: boolean } | null> => keys.refresh();

    // Preflight. If the keys this site needs are unreachable, every paid re-read 402s and the
    // publisher's buyers are silently charged twice; one fetch turns that from an invoice-time
    // discovery into a log line. It runs on the first request that could carry a re-read (a crawler,
    // or anything presenting a licence), so a person still costs nothing, and never at construction: an edge
    // runtime (Cloudflare Workers) refuses I/O outside a request handler, and a probe that failed
    // for that reason would report a healthy JWKS as unreachable on every cold start. Never
    // throws: a JWKS blip must not take down a publisher's site (the lookup is stale-if-error).
    let probed = false;
    const preflight = (): void => {
      if (probed) return;
      probed = true;
      // Keys shared with other engines (`gateCaches`) may already be in hand: nothing to probe.
      if (keys.fresh()) return;
      void refresh().then((failure) => {
        if (failure) {
          const cost = failure.transient ? "Until the keys arrive, a presented licence is served free." : "Paid re-reads will be refused.";
          console.error(`[naulon] license verification preflight FAILED: ${jwksUrl} ${failure.reason}. ${cost}`);
        }
      });
    };

    let warnedMissingIdentity = false;
    // Three answers: keys to verify with; `{ outage }` when the keys were never fetched because the
    // minting gate could not be reached (a gate failure, which serves the read); or undefined when
    // this deployment has no identity to pin, a configuration fault that must keep refusing.
    const resolve = async (issuer: string | undefined): Promise<LicenseVerification | { outage: string } | undefined> => {
      // Without an issuer we cannot pin iss/aud, so verification would be unsafe — skip
      // (the re-read falls through to the normal 402 path, same as an unconfigured mount).
      //
      // Skipping is correct; skipping QUIETLY is not. With no local signing key this is the
      // difference between "honours paid re-reads" and "charges every agent twice", and it is
      // decided by whether one field arrived in a config document. Say so, once.
      if (!issuer) {
        if (!warnedMissingIdentity) {
          warnedMissingIdentity = true;
          console.error(
            "[naulon] license verification is configured but the publisher config carries no " +
              "`licenseIdentity` — licences cannot be pinned, so every paid re-read will be refused.",
          );
        }
        return undefined;
      }
      // A failed refresh keeps `cached` (stale-if-error); with no good fetch ever, it stays undefined.
      if (!keys.fresh()) {
        const failure = await refresh();
        if (!keys.last() && failure?.transient) return { outage: `${jwksUrl} ${failure.reason}` };
      }
      const held = keys.last();
      return held ? { jwks: held, issuer } : undefined;
    };
    return { preflight, resolve };
  })();

  // Build one report from the facts `decide()` already carried back. `DecideObs` exists
  // for exactly this (the gate builds its observation from the same fields) — the in-app
  // path simply never used it, which is why an in-app site's audit page was empty.
  const report = (
    obs: DecideObs,
    verdict: ReportableVerdict,
    resource: string,
    extra?: {
      kind?: "read" | "citation";
      priceUsdc?: number;
      referrerHost?: string;
      observeOnly?: true;
      crawlerBudget?: "within" | "over" | null;
      paymentPresented?: true;
      freeReason?: FreeReason;
    },
  ): void => {
    if (!opts.observe) return;
    const r: ObservationReport = {
      resource,
      slug: obs.slug,
      verdict,
      classifiedAs: obs.classifiedAs,
      at: clock(),
      agent: agentOf(obs),
    };
    if (extra?.kind !== undefined) r.kind = extra.kind;
    if (extra?.freeReason !== undefined && obs.classifiedAs === "agent") r.freeReason = extra.freeReason;
    if (extra?.referrerHost !== undefined && obs.classifiedAs === "human") r.referrerHost = extra.referrerHost;
    // Whole USDC → integer micro-USDC on the wire. Rounded, never floored: the figure is
    // "what this request would have paid", and a sub-micro price is a real toll.
    if (extra?.priceUsdc !== undefined) r.priceMicro = Math.round(extra.priceUsdc * 1_000_000);
    // A licence was presented and refused. Carried so a double-charged reader is visible as
    // itself rather than as an ordinary unpaid agent.
    if (obs.licenceRefusal !== undefined) r.licenceRefusal = obs.licenceRefusal;
    if (obs.identity) {
      r.identityCheck = obs.identity.check;
      const decided = decidingClaim(obs.identity)?.operatorId;
      if (decided) r.claimedOperator = decided;
    }
    if (obs.forgedFrom) r.forgedFrom = obs.forgedFrom;
    if (extra?.observeOnly) r.observeOnly = true;
    if (extra?.crawlerBudget) r.crawlerBudget = extra.crawlerBudget;
    if (extra?.paymentPresented) r.paymentPresented = true;
    opts.observe(r);
  };

  const site = siteOption(opts.site, "naulonMiddleware");
  return async (incoming: Request): Promise<MiddlewareResult> => {
    // Everything below reads this request, so the price, the 402, the settle and the report all name
    // the address the reader used and never the one this server listens on.
    const req = publicRequest(incoming, site);
    const url = new URL(req.url);
    // `/license.xml`, answered here rather than asked of the publisher.
    //
    // This runs BEFORE any toll decision because a licence is not a tolled read — it is the document
    // that says what a tolled read costs, and gating it behind a payment would be circular. It is
    // also why this is worth doing at all: we tell every publisher to put
    // `License: https://<host>/license.xml` in robots.txt, RSL's primary discovery mechanism, and an
    // in-app host had nothing to answer with unless they wired a route by hand.
    //
    // Passes through when the config carries no licence, so a publisher who already serves their own
    // (a rewrite, or the WordPress plugin's route) is never shadowed by a 404 of ours.
    if (opts.serveLicense !== false && isLicenseRequest(req, url)) {
      const doc = await opts.config?.load({
        resource: externalUrl(req, { trustProxy: cfg.TRUST_PROXY, hops: cfg.TRUST_PROXY_HOPS }),
      });
      if (doc?.license) {
        return {
          response: new Response(req.method === "HEAD" ? null : doc.license, {
            status: 200,
            headers: {
              // The RSL type for a crawler, plain XML for a browser, varying on Accept.
              ...rslResponseHeaders(req.headers.get("accept")),
              // Matches the document's own `max-age="1"` (days), so a crawler caching by HTTP and one
              // honouring the RSL attribute do not end up with different ideas of freshness.
              "cache-control": "public, max-age=86400",
              // A licence is a public statement; a crawler may read it from any origin.
              "access-control-allow-origin": "*",
            },
          }),
        };
      }
    }
    // `/.well-known/x402`, for the reason the licence is answered above: every 402 below links to it.
    if (opts.serveManifest !== false && isManifestRequest(req, url)) {
      const doc = await opts.config?.load({
        resource: externalUrl(req, { trustProxy: cfg.TRUST_PROXY, hops: cfg.TRUST_PROXY_HOPS }),
      });
      if (doc?.manifest) {
        return {
          response: new Response(req.method === "HEAD" ? null : JSON.stringify(doc.manifest), {
            status: 200,
            headers: {
              "content-type": "application/json",
              "cache-control": "public, max-age=60, s-maxage=300",
              "access-control-allow-origin": "*",
            },
          }),
        };
      }
    }
    // ONE resource identifier per request, computed once. It reaches four different
    // consumers — the price lookup, every observation, the settle call to the cloud,
    // and (via decide → build402) the signed 402 — and they must agree byte for byte:
    // the cloud joins the settle's `resource` to the observation it already wrote.
    // `req.url` was used at each site independently, which meant a TLS-terminating
    // proxy in front made all four say `http://` for an `https://` read.
    const resource = externalUrl(req, {
      trustProxy: cfg.TRUST_PROXY,
      hops: cfg.TRUST_PROXY_HOPS,
    });
    // Only resolve the gate JWKS when this request actually presents a license — a
    // human read or a first-time agent 402 carries none, so the hot path never fetches.
    // The enforcement config in force for THIS request. Cached per host with
    // stale-if-error inside the source, so a warm hit costs a map lookup.
    const remoteDoc = opts.config ? await opts.config.load({ resource }) : null;
    const remote = remoteDoc?.enforcement;
    const armed = new Set(remoteDoc?.identity?.armed ?? []);
    // Only a UA that names a crawler reaches the ranges or the address, so a person costs nothing.
    const claimsCrawler = claimsIn(req.headers.get("user-agent") ?? "").length > 0;
    if (claimsCrawler || req.headers.get(LICENSE_HEADER)) resolveVerification.preflight();
    const publisher = resolvePublisher(opts.publisher, remote);
    if (!publisher) {
      // Neither a control-plane document nor a local floor: nothing is in scope, so there
      // is nothing to decide. Pass rather than throw — a lookup failure on our side must
      // never 500 the publisher's site. The source has already reported it, loudly.
      return { response: null };
    }
    // Observing: every decision runs and is reported, but no read is charged.
    const observing = !chargesReads(publisher as { tollMode?: TollMode });
    const verifier = req.headers.get(LICENSE_HEADER)
      ? await resolveVerification.resolve((publisher as { licenseIdentity?: string }).licenseIdentity)
      : undefined;
    const keysOutage = verifier && "outage" in verifier ? verifier.outage : undefined;
    const licenseVerification = verifier && "jwks" in verifier ? verifier : undefined;
    const d = await decide({
      raw: req,
      host: url.host,
      path: url.pathname + url.search,
      publisher: publisher as never,
      now: clock(),
      quote: (publisher, slug, kind, path, verifiedAgent) =>
        opts.quote.quote(publisher, slug, kind, { resource, path, ...(verifiedAgent ? { verifiedAgent } : {}) }),
      ...(licenseVerification ? { licenseVerification } : {}),
      ...(claimsCrawler
        ? {
            identity: {
              ranges: rangesSource?.current() ?? null,
              clientIp: sdkClientIp(req, opts.clientIp),
              now: clock(),
              isArmed: (op: string) => armed.has(op),
            },
          }
        : {}),
    });

    // The agent-readable 402, the same one the hosted gate answers with: the guide built from this
    // 402's legs, the body, and the rendering the caller's Accept asked for. A refused or
    // unconfirmed payment carries `failure`, so the payer can retry from this response alone.
    const freeUrl = (() => {
      const r = new URL(resource);
      return `${r.origin}${r.pathname}`;
    })();
    type Priced = Extract<typeof d, { kind: "payment-required" | "licence-presented" | "payment-presented" }>;
    const refusal = (
      p: Priced,
      extras: { licence?: { error: string; description?: string }; failure?: { reason: PaymentFailureReason; detail: string } },
      headers: Record<string, string> = {},
    ): Response => {
      const askMicro = askMicroOf(p.legs, p.quote);
      const guide = agentGuide({
        // The same external URL the signed 402 names (`resource`, proxy-aware), never raw `req.url`:
        // behind a TLS-terminating proxy that would say http:// beside a signed https://.
        resource: { url: freeUrl, title: p.quote.title },
        tollKind: p.tollKind,
        legs: p.legs,
        links: guideLinks(manifestUrl(), undefined, p.quote.buyerLinks),
      });
      const body = paymentRequiredBody({
        askMicro,
        publisher: url.host,
        endpoint: url.pathname,
        tollKind: p.tollKind,
        guide,
        ...(extras.licence ? { licence: extras.licence } : {}),
        ...(extras.failure ? { failure: paymentFailureDetail(extras.failure.reason, extras.failure.detail, guide) } : {}),
      });
      const out = render402(req.headers.get("accept"), body);
      return new Response(out.text, {
        status: 402,
        headers: {
          [PAYMENT_REQUIRED_HEADER]: p.header,
          [CRAWLER_PRICE_HEADER]: formatCrawlerPrice(askMicro),
          "content-type": out.contentType,
          // Never stored, and keyed on both inputs that shape it: who asked (a human reads free)
          // and how they asked (the body is negotiated). The hosted gate stamps the same pair.
          "cache-control": "no-store",
          Vary: "Accept, User-Agent",
          Link: paymentLinkHeader(undefined, guide.links.guide),
          ...headers,
        },
      });
    };

    // The 402 advertisement, shared by a read with no payment and a licence that did not permit it.
    type Unpaid = Extract<typeof d, { kind: "payment-required" | "licence-presented" }>;
    const paymentRequired = (unpaid: Unpaid, verdict?: string, licence?: { error: string; description?: string }): MiddlewareResult => {
      const askMicro = askMicroOf(unpaid.legs, unpaid.quote);
      // The SAME advertisement the hosted gate emits (`tollgate/app.ts`, the
      // payment-required branch): the Cloudflare pay-per-crawl price vocabulary a
      // crawler already speaks, and a body for every buyer that does not decode
      // PAYMENT-REQUIRED. Until now this path emitted neither, so a publisher who
      // installed the SDK instead of routing through the fleet was silent to exactly
      // the crawlers the fleet talks to — the same toll, two different wires.
      const budget = crawlerBudgetVerdict(
        declaredCrawlerBudget({
          maxPrice: req.headers.get(CRAWLER_MAX_PRICE_HEADER),
          exactPrice: req.headers.get(CRAWLER_EXACT_PRICE_HEADER),
        }),
        askMicro,
      );
      report(unpaid.obs, "denied", resource, {
        kind: unpaid.tollKind,
        priceUsdc: unpaid.quote.price,
        crawlerBudget: budget,
        ...(observing ? { observeOnly: true as const } : {}),
      });
      // Observing: the decision is recorded and the read is served. No 402, no offer, and never
      // stored: a cached copy would be replayed to agents after the site starts charging.
      if (observing) return { response: null, setHeaders: { "cache-control": "no-store" } };
      return {
        response: refusal(unpaid, licence ? { licence } : {}, {
          "X-Naulon-Verdict": headerSafe(
            verdict ?? `agent (${unpaid.obs.classifyReason})${budget ? `; ${budget} crawler budget` : ""}`,
          ),
        }),
      };
    };

    // A charge for this read is already running, or its outcome is not yet known: 503 and retry,
    // never an x402 offer, which would invite a second payment for the same read.
    const retryLater = (verdict: string, body: Record<string, string> = { error: "pending" }): Response =>
      new Response(JSON.stringify(body), {
        status: 503,
        headers: {
          "content-type": PAYMENT_BODY_CONTENT_TYPE,
          "retry-after": "2",
          "cache-control": "no-store",
          "X-Naulon-Verdict": headerSafe(verdict),
        },
      });

    // Any gate failure serves the read, at every step: a control plane that cannot answer must
    // never cost a reader the page or a publisher their site. Only a failure qualifies. An answer,
    // a refusal included, is honoured, so a header that provokes a 4xx never becomes a free pass.
    // Reported as a free read for `unavailable`, so the publisher's audit page shows what an outage
    // cost, and logged so the site's own logs say it first. `reported: false` when the gate already
    // recorded it (its /verify answered that the payment rail was unavailable). A report sent while
    // the gate is down is lost with it; the enforcement-status plane covers that case.
    const servedOnGateFailure = (
      p: { obs: DecideObs; tollKind: "read" | "citation" },
      step: string,
      detail: string,
      reported = true,
    ): MiddlewareResult => {
      console.error(`[naulon] ${step} could not complete (${detail}); the read was served free.`);
      if (reported) report(p.obs, "served-free", resource, { kind: p.tollKind, freeReason: "unavailable" });
      return {
        response: null,
        setHeaders: { "cache-control": "no-store", "X-Naulon-Verdict": headerSafe(`served free (${step} unavailable)`) },
      };
    };

    // A licence nobody could verify because the minting gate's keys never arrived. Only that cause:
    // a deployment with no identity to pin is a configuration fault and keeps refusing.
    if (
      keysOutage !== undefined &&
      !observing &&
      (d.kind === "payment-required" || d.kind === "payment-presented") &&
      d.obs.licenceRefusal === "no_verifier"
    ) {
      return servedOnGateFailure(d, "licence keys", keysOutage);
    }

    switch (d.kind) {
      // Not a gated route at all (non-article / unknown article) — the gate emits no
      // observation here either, and inventing one would put every asset request into
      // the publisher's traffic figures. The one exception is an untolled article read by a
      // request naming a crawler: decide() carries its obs so a forged claim stays visible.
      case "passthrough":
        if (d.verdict === "unknown-article" && d.obs) report(d.obs, "served-free", resource, { freeReason: "unpriced" });
        return { response: null };

      // Human, or a free re-read on a license already paid for: the app renders locally.
      case "free":
        // A fleet pull is a read the gate already charged and recorded. Reporting it again would
        // count one read twice and keep this runtime's heartbeat fresh on traffic it never decided.
        if (d.verdict !== "fleet-pull") {
          report(d.obs, "served-free", resource, {
            ...(d.because ? { freeReason: d.because } : {}),
            // The site's own host as the reader saw it, the same one `resource` names.
            referrerHost: referrerHost(req.headers.get("referer"), new URL(resource).host),
          });
        }
        return { response: null };

      case "reread":
        report(d.obs, "agent-reread", resource, { kind: d.tollKind });
        return { response: null };

      case "blocked":
        report(d.obs, "blocked", resource);
        return { response: new Response("This crawler is refused by the publisher.", { status: 403 }) };

      // A use this site's published terms prohibit. Same verdict as a blocked crawler, because it
      // is the same fact: refused outright, payment or not. The reason names the term, so a
      // publisher reading their own log can see which stated position did the refusing.
      case "prohibited":
        report(d.obs, "blocked", resource);
        return { response: new Response(`${d.reason}.`, { status: 403 }) };

      // A presented RSL licence. This origin cannot witness a charge on its own word, so it asks
      // the licence server, which charges only on the crawler's own signature by the key the licence
      // is bound to (`witness: crawler-signed`). A server that answers anything short of `permitted`
      // leaves the read for sale over x402; one that cannot answer at all serves it. GET only: a HEAD
      // has no body to sell.
      case "licence-presented": {
        const server = (publisher as { licenceServer?: string }).licenceServer;
        // Observing never asks the licence server: a permitted licence is a charge.
        if (observing || !server || req.method !== "GET") return paymentRequired(d);
        // The check carries this site's API key, so it goes only to the control plane this runtime
        // already settles through. A licence server anywhere else is not one this key may be sent to.
        if (!sameOrigin(server, opts.verifyUrl)) {
          return paymentRequired(d, "licence refused (untrusted_licence_server)", {
            error: "untrusted_licence_server",
            description: "this site's licence server is not its naulon control plane",
          });
        }
        const checked = await introspectLicence({
          server,
          token: d.token,
          resource,
          slug: d.obs.slug,
          kind: d.tollKind,
          apiKey: opts.apiKey,
          ...(d.obs.agentUa ? { userAgent: d.obs.agentUa } : {}),
          ...signatureOf(req),
          fetcher: (u, init) => doFetch(u, init as RequestInit),
        });
        if (checked.ok && checked.permitted) {
          // A charged read: the cloud wrote the `paid` observation from the settle it owns, exactly
          // as on /verify. An uncharged one is a re-read on a licence already paid for, reported here
          // as the gate reports its own, so both planes show the same row for the same read.
          const charged = chargedMicroOf(checked.chargedMicro);
          if (charged === null) report(d.obs, "agent-reread", resource, { kind: d.tollKind });
          const setHeaders: Record<string, string> = {
            // No figure from the server means nothing moved: a licence already paid for re-read free.
            "X-Naulon-Verdict": charged !== null ? "agent paid (licence)" : "agent reread (licence)",
          };
          if (checked.licenseJws) setHeaders[LICENSE_HEADER] = checked.licenseJws;
          if (charged !== null) setHeaders[CRAWLER_CHARGED_HEADER] = formatCrawlerPrice(charged);
          return { response: null, setHeaders };
        }
        // No verdict: no answer, a 5xx, or a 2xx that is not one. A gate failure, so the read is
        // served. A 4xx is the server's answer about this request, so that read stays for sale.
        // `in_flight` and `server_error` are answers whatever status carries them (a licence server
        // may send either as a 503), so they reach the no-offer 503 below rather than a free read.
        const explicit = !checked.ok && (checked.description === "in_flight" || checked.description === "server_error");
        if (!checked.ok && !explicit && (checked.status === 0 || checked.status >= 500 || (checked.status >= 200 && checked.status < 300))) {
          return servedOnGateFailure(d, "licence check", checked.description);
        }
        const why = checked.ok
          ? (checked.error ?? (checked.active ? "not_permitted" : "invalid_token"))
          : explicit ? checked.description : "licence_check_failed";
        const description = checked.ok ? checked.reason : explicit ? undefined : checked.description;
        // A charge already running for this URL (`in_flight`), or one whose outcome nobody could
        // confirm (`server_error`): retry, and never an x402 offer, which would invite a second
        // payment for the same read. The hosted gate answers these the same way.
        if (why === "in_flight" || why === "server_error") {
          report(d.obs, "denied", resource, { kind: d.tollKind, priceUsdc: d.quote.price });
          return { response: retryLater(`licence refused (${why})`, { error: why, ...(description ? { error_description: description } : {}) }) };
        }
        // Anything else leaves the read for sale: the ordinary 402, carrying why the licence did not pay.
        return paymentRequired(d, `licence refused (${why})`, { error: why, ...(description ? { description } : {}) });
      }

      case "payment-required":
        return paymentRequired(d);

      case "payment-presented": {
        if (observing) {
          // Observing never settles: the signature is not forwarded and no money moves.
          report(d.obs, "denied", resource, {
            kind: d.tollKind,
            priceUsdc: d.quote.price,
            observeOnly: true,
            paymentPresented: true,
            crawlerBudget: crawlerBudgetVerdict(
              declaredCrawlerBudget({
                maxPrice: req.headers.get(CRAWLER_MAX_PRICE_HEADER),
                exactPrice: req.headers.get(CRAWLER_EXACT_PRICE_HEADER),
              }),
              askMicroOf(d.legs, d.quote),
            ),
          });
          return { response: null, setHeaders: { "cache-control": "no-store" } };
        }
        // No `report(...)` on this branch, deliberately: the hosted /verify writes the
        // `paid` / `payment-failed` observation itself, from the settle outcome it owns.
        // Reporting it here too would double-count, and a client that can assert "paid"
        // is a client that can inflate its own earnings.
        //
        // The one uncovered case is a /verify that gives no verdict below: the read is served
        // free and this runtime has no verdict it is allowed to report. That request is missing
        // from the audit page by design: it is an outage symptom, which the
        // enforcement-status plane is where you read.
        //
        // Custody-free settlement: the buyer's signature goes to the hosted
        // /verify, which settles buyer→author and mints the receipt.
        let body: VerifyResponse;
        let status: number;
        try {
          // Raced, not aborted (`fetchImpl` carries no signal): a /verify that hangs must become a
          // served read, not a request held open until the platform kills it.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const res = await Promise.race([doFetch(opts.verifyUrl, {
            method: "POST",
            headers: {
              authorization: `Bearer ${opts.apiKey}`,
              "content-type": "application/json",
            },
            // `agent` is telemetry, not authorization: it lets the cloud attribute the
            // `paid` observation it writes from this settle to the agent that actually
            // paid, instead of "(unknown agent)". An older control plane ignores it.
            body: JSON.stringify({
              payment: d.payment,
              legs: d.legs,
              quote: d.quote,
              resource,
              agent: agentOf(d.obs),
            }),
          }), new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new VerifyTimeout(`no answer within ${VERIFY_TIMEOUT_MS} ms`)), VERIFY_TIMEOUT_MS);
          })]).finally(() => clearTimeout(timer));
          status = res.status;
          const parsed: unknown = await res.json().catch(() => null);
          body = (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}) as VerifyResponse;
        } catch (err) {
          return servedOnGateFailure(d, "settlement", `verify unreachable: ${err instanceof Error ? err.message : String(err)}`, !(err instanceof VerifyTimeout));
        }

        // The gate's verdict (docs/protocol/in-app.md, `gateAnswer`). No verdict serves the read,
        // whether or not the payment moved, because a second charge for this read is the outcome a
        // buyer cannot undo. A 4xx without one is refused: the buyer can provoke it.
        switch (gateAnswer(status, body)) {
          case "paid": {
            const setHeaders: Record<string, string> = {};
            if (body.responseHeader) setHeaders[PAYMENT_RESPONSE_HEADER] = body.responseHeader;
            if (body.licenseJws) setHeaders[LICENSE_HEADER] = body.licenseJws;
            // `crawler-charged` is a claim that money moved, so it is emitted only from the
            // settling side's own figure. A control plane that does not report one gets no
            // header rather than the ask: overstating what left a buyer's wallet is the one
            // failure this header cannot have.
            const charged = chargedMicroOf(body.chargedMicro);
            if (charged !== null) setHeaders[CRAWLER_CHARGED_HEADER] = formatCrawlerPrice(charged);
            return { response: null, setHeaders };
          }
          case "refused":
            break;
          // A charge for this read is already running: retry, never a second offer.
          case "pending":
            return { response: retryLater("settlement pending") };
          // The gate could not decide and has already recorded the read; do not count it twice.
          case "unavailable":
            return servedOnGateFailure(d, "settlement", "verify answered unavailable", false);
          case null:
            return servedOnGateFailure(d, "settlement", "verify gave no verdict");
        }
        const reason = typeof body.error === "string" && body.error ? body.error : "payment rejected";
        return { response: refusal(d, { failure: { reason: classifyPaymentFailure(reason), detail: reason } }) };
      }
    }
  };
}
