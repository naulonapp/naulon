/**
 * Where the in-app enforcer gets its ENFORCEMENT CONFIG — the five facts `decide()`
 * reads off a `PublisherConfig` *before* it knows whether a request pays: what is in
 * scope, who reads free, who is refused outright, who is charged despite reading
 * free by default, and which identity a licence must carry.
 *
 * It exists because the only alternative is a literal in the publisher's own source,
 * and a literal cannot track a dashboard. Measured on a live site on 2026-09-02: the
 * control plane held `crawlerPolicy.charge = ["oai-searchbot"]` and
 * `gateScope.mode = "site"`, while the site's own middleware held a hand-written
 * `{ articlePrefixes: ["articles"] }` and no policy at all. Consequences, both silent:
 * an indexer the publisher had explicitly set to CHARGE read every article for free,
 * and only `/articles/*` tolled while the dashboard said the whole site did. Neither
 * half was broken. They were two copies of one fact, and only one of them was editable.
 *
 * The fleet-proxied path never had this problem — it resolves the publisher per request
 * from the tenant record. This restores the same property to the in-app path, which is
 * the whole point of the seam: in-app enforcement must differ from proxied enforcement
 * in WHERE the decision runs, never in WHAT it decides.
 *
 * Not here, deliberately:
 *   - **The price.** That is the quote's, per slug, and it already travels with the
 *     settlement network it must be paid on. Two owners of one money fact is how a 402
 *     ends up advertising a chain the settle path does not use.
 *   - **Any secret.** The document is derived from the tenant record by the control
 *     plane and carries only what a 402 already tells the world anyway.
 */
import { externalUrl, getConfig, normalizePriceRules, rslResponseHeaders } from "@naulon/shared";
import type { CrawlerPolicy, PublisherConfig } from "@naulon/shared";
import type { X402Manifest } from "../discoverability.ts";
import { publicRequest, siteOption } from "../publicRequest.ts";
import { refusalAdvice } from "../refusalAdvice.ts";
import { licenceServerUrlOk } from "@naulon/sdk/rsl";

/**
 * Exactly the fields the in-app `decide()` reads off a publisher before pricing.
 *
 * Deliberately a `Pick`, not a hand-listed interface: `decide()` reading another field
 * one day must not silently leave this behind, and the compiler is the only reviewer
 * that will notice. Every field stays optional — the control plane omits what a tenant
 * has not set, and an absent key must not overwrite a local default with `undefined`.
 */
export type PublisherEnforcementConfig = Partial<
  Pick<
    PublisherConfig,
    | "articlePrefixes"
    | "gateScope"
    | "licenseIdentity"
    | "seoAllowlist"
    | "crawlerPolicy"
    | "identityMode"
    | "tollMode"
    | "termsPolicy"
    | "priceRules"
    | "licenceServer"
    | "fleetAgent"
    | "fleetPublisher"
  >
>;

/** What the control plane hands an in-app runtime so it can speak for this publisher. */
export interface PublisherConfigDocument {
  /** The decision inputs a runtime needs to speak for this publisher. */
  enforcement: PublisherEnforcementConfig;
  /**
   * The publisher's `/.well-known/x402` manifest, built by the control plane from the
   * same tenant record. Carried here because the 402's `Link: rel="payment"` header
   * advertises that path on every challenge, and an in-app runtime has no way to build
   * the manifest itself — it holds no price and no network. Serving a 404 there tells an
   * agent the toll is misconfigured at the exact moment it was trying to pay.
   */
  manifest?: X402Manifest;
  /**
   * Crawler operators this site is armed for: its control plane has seen enough of each one's
   * real crawler at verified addresses to trust the site's client-IP setup. Absent or empty: every
   * claim is checked and reported, and none changes a verdict.
   */
  identity?: { armed: string[] };
  /**
   * The publisher's RSL licence document (`/license.xml`), built by the control plane from the same
   * tenant record.
   *
   * Carried for exactly the reason `manifest` is, one document over. The portal tells every
   * publisher to add `License: https://<their host>/license.xml` to their robots.txt — RSL's primary
   * discovery mechanism — and a fleet-proxied host answers there. An IN-APP host did not: nothing in
   * the publisher's app knew the document existed, so the one pointer we told them to publish led to
   * a 404. Measured against a live in-app publisher on 2026-09-08: its `robots.txt` carried the
   * `License:` line and its `/license.xml` returned 404, while a WordPress site on the same fleet
   * served its licence correctly because the plugin registers the route for them.
   *
   * XML rather than a structure: this is a published document, and the control plane is the only
   * side that can render it (it holds the price, the chain and the fee). An in-app runtime that
   * assembled its own would be inventing terms.
   */
  license?: string;
}

/** Extra request context the source needs — the same shape `QuoteSource` takes. */
export interface ConfigContext {
  /** The full resource URL being decided; its host selects the publisher. */
  resource: string;
}

export interface PublisherConfigSource {
  load(ctx: ConfigContext): Promise<PublisherConfigDocument | null>;
}

/** What a failed config lookup reports. `status` is 0 when the request never got a response. */
export interface ConfigLookupFailure {
  status: number;
  host: string;
  reason: string;
  /** True when a previously-loaded document is still being served in its place. */
  servingStale: boolean;
}

/**
 * The default reporter: one line per distinct status, at most once every 5 minutes.
 *
 * A stale-serving failure and a cold one are different emergencies and say so. Cold is the
 * loud one: with no document, nothing is in scope, so the site tolls NOTHING — every agent
 * reads free while both runtimes answer 200. That is the same invisible-by-construction
 * failure `httpQuoteSource` was hardened against, and it is reported the same way.
 */
function defaultOnFailure(): (f: ConfigLookupFailure) => void {
  const lastAt = new Map<number, number>();
  return (f) => {
    const now = Date.now();
    const prev = lastAt.get(f.status) ?? 0;
    if (now - prev < 300_000) return;
    lastAt.set(f.status, now);
    console.warn(
      f.servingStale
        ? `[naulon] enforcement config refresh FAILED (${f.reason}) for ${f.host} — serving the last`
          + " known-good config. Policy edits made in the dashboard are NOT in effect yet."
        : `[naulon] enforcement config lookup FAILED (${f.reason}) for ${f.host} — the toll is failing`
          + " OPEN: nothing is in scope, so every agent reads free until this is fixed."
          + ` ${refusalAdvice(f.status, f.host)}`,
    );
  };
}

export interface HttpConfigSourceOptions {
  /** How long a loaded document is served before a refresh is attempted. Default 5 min. */
  ttlMs?: number;
  /**
   * How long a FAILED lookup is remembered before another is attempted. Default 30s.
   *
   * Without it a control plane returning 401 is re-asked on every single request — a
   * broken key turns into a request-rate outbound flood from the publisher's runtime,
   * which is a worse failure than the one it is reporting.
   */
  retryAfterMs?: number;
  /** Injectable fetch (tests); defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Injectable clock (tests); defaults to `Date.now`. */
  now?: () => number;
  /** Where a failure is reported. Default: a throttled `console.warn`. */
  onFailure?: (failure: ConfigLookupFailure) => void;
}

interface CacheEntry {
  doc: PublisherConfigDocument | null;
  /** When the held value stops being authoritative. */
  freshUntil: number;
  /** In-flight refresh, so N concurrent requests make ONE fetch. */
  inFlight?: Promise<void>;
}

/**
 * What this runtime can do that the control plane must know before offering a setup that relies on
 * it. `fleet-pull`: the gate's own signed origin pull is served without charging (`decide`), so this
 * runtime can run behind a crawler route without billing a read the gate already charged.
 */
export const CAPABILITIES_HEADER = "x-naulon-capabilities";
export const RUNTIME_CAPABILITIES = "fleet-pull";

/** A crawler operator id as CRAWLER_PROOF spells one. */
const OPERATOR_ID = /^[a-z0-9-]{1,64}$/;

/** A fleet tenant id: a slug or a uuid. */
const FLEET_PUBLISHER_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/** A lowercase DNS host with at least one dot: what `VerifiedAgent.agent` reports. */
const FLEET_AGENT_HOST = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Drop `undefined` values so a spread of this document can never blank a local default. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Narrow the wire document to the fields this version knows, discarding anything else.
 *
 * The control plane is deployed independently of the publisher's app, so it WILL at some
 * point serve a field this SDK has never heard of. Spreading an unknown key straight onto
 * a `PublisherConfig` is how a future `originAuthSecret` — or anything else that must never
 * leave the fleet — would end up inside a publisher's request handler by accident.
 */
function priceRulesOf(raw: unknown): PublisherEnforcementConfig["priceRules"] {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  try {
    return normalizePriceRules(raw);
  } catch {
    return undefined;
  }
}

function narrow(body: unknown): PublisherConfigDocument | null {
  if (typeof body !== "object" || body === null) return null;
  const raw = (body as { enforcement?: unknown }).enforcement;
  const e = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const manifest = (body as { manifest?: unknown }).manifest;
  const license = (body as { license?: unknown }).license;
  const identity = (body as { identity?: unknown }).identity;
  const armedRaw = typeof identity === "object" && identity !== null ? (identity as { armed?: unknown }).armed : undefined;
  return {
    enforcement: defined({
      articlePrefixes: Array.isArray(e["articlePrefixes"]) ? (e["articlePrefixes"] as string[]) : undefined,
      gateScope: (typeof e["gateScope"] === "object" && e["gateScope"] !== null
        ? e["gateScope"]
        : undefined) as PublisherEnforcementConfig["gateScope"],
      licenseIdentity: typeof e["licenseIdentity"] === "string" ? e["licenseIdentity"] : undefined,
      seoAllowlist: Array.isArray(e["seoAllowlist"]) ? (e["seoAllowlist"] as string[]) : undefined,
      crawlerPolicy: (typeof e["crawlerPolicy"] === "object" && e["crawlerPolicy"] !== null
        ? e["crawlerPolicy"]
        : undefined) as CrawlerPolicy | undefined,
      // The publisher's stated terms travel with the crawler policy, because `decide` refuses on
      // both and a runtime that received one without the other would enforce half a position.
      termsPolicy: (typeof e["termsPolicy"] === "object" && e["termsPolicy"] !== null
        ? e["termsPolicy"]
        : undefined) as PublisherEnforcementConfig["termsPolicy"],
      // Read only to name why a read was free; the hosted quote still sets every price. A list that
      // does not normalise is dropped whole, so a runtime never guesses at a rule.
      priceRules: priceRulesOf(e["priceRules"]),
      // Where a presented licence is checked. Only a URL a licence token may be sent to survives:
      // a plain-http licence server on a real host would leak every token on the wire.
      licenceServer:
        typeof e["licenceServer"] === "string" && licenceServerUrlOk(e["licenceServer"]) ? e["licenceServer"] : undefined,
      // A bare host only. Anything that is not one would point the verifier at a key directory
      // somewhere else, and whoever holds that key could read every page free.
      fleetAgent: typeof e["fleetAgent"] === "string" && FLEET_AGENT_HOST.test(e["fleetAgent"]) ? e["fleetAgent"] : undefined,
      fleetPublisher:
        typeof e["fleetPublisher"] === "string" && FLEET_PUBLISHER_ID.test(e["fleetPublisher"]) ? e["fleetPublisher"] : undefined,
      // `off` is the publisher opting out of the crawler identity check; anything else unknown is dropped.
      identityMode: e["identityMode"] === "off" || e["identityMode"] === "auto" ? e["identityMode"] : undefined,
      // Only the two known modes survive; anything else is dropped so the site keeps charging.
      tollMode:
        e["tollMode"] === "observe" || e["tollMode"] === "charge" ? e["tollMode"] : undefined,
    }),
    // The operators this site is armed for. Named here or a real SDK site never arms: a field this
    // function does not list is dropped, and the static source used in tests skips this function.
    ...(Array.isArray(armedRaw)
      ? { identity: { armed: armedRaw.filter((a): a is string => typeof a === "string" && OPERATOR_ID.test(a)) } }
      : {}),
    ...(typeof manifest === "object" && manifest !== null ? { manifest: manifest as X402Manifest } : {}),
    // The licence is listed here or it does not exist for anything downstream: both the
    // middleware's `/license.xml` answer and `serveRslDocument` read `doc.license`, and a field
    // this function does not name is dropped. An empty string is dropped too, so "no licence"
    // has one spelling and the request passes through to the publisher's own route.
    ...(typeof license === "string" && license.length > 0 ? { license } : {}),
  };
}

/**
 * Load the enforcement config from the hosted `GET /_naulon/enforce-config?resource=…`
 * (`nln_live_` authed), cached per host with stale-if-error.
 *
 * Three properties this must hold at once, and they pull against each other:
 *
 *   - **Never block a reader.** Every failure resolves to `null` or to the last known-good
 *     document. A throw here would escape through `decide()` and out of the publisher's
 *     middleware as a 500 on THEIR site, for humans included — a far worse outcome than
 *     serving a read for free.
 *   - **Never be silent about it.** See `defaultOnFailure`.
 *   - **Never be a per-request fetch.** The document changes when a human edits a dashboard,
 *     so a 5-minute TTL is generous; the cost of getting this wrong is a network round trip
 *     added to every page view of a live site.
 */
export function httpPublisherConfigSource(
  configUrl: string,
  apiKey: string,
  opts: HttpConfigSourceOptions = {},
): PublisherConfigSource {
  const doFetch = opts.fetchImpl ?? fetch;
  const clock = opts.now ?? Date.now;
  const ttlMs = opts.ttlMs ?? 300_000;
  const retryAfterMs = opts.retryAfterMs ?? 30_000;
  const onFailure = opts.onFailure ?? defaultOnFailure();
  // Per host: one publisher's runtime may serve several (apex + www, or a staging alias),
  // and they are separate tenants' configs as far as the control plane is concerned.
  const cache = new Map<string, CacheEntry>();

  async function refresh(host: string, resource: string, entry: CacheEntry): Promise<void> {
    const hadDoc = entry.doc !== null;
    const fail = (status: number, reason: string): void => {
      // Hold the stale document rather than dropping it: a control plane blip must not
      // silently switch a publisher's toll off. `retryAfterMs`, not `ttlMs`, so a failing
      // lookup is retried sooner than a healthy one is refreshed.
      entry.freshUntil = clock() + retryAfterMs;
      onFailure({ status, host, reason, servingStale: hadDoc });
    };
    let res: Response;
    try {
      res = await doFetch(`${configUrl}?resource=${encodeURIComponent(resource)}`, {
        headers: { authorization: `Bearer ${apiKey}`, [CAPABILITIES_HEADER]: RUNTIME_CAPABILITIES },
      });
    } catch (err) {
      fail(0, err instanceof Error ? err.message : "unreachable");
      return;
    }
    if (!res.ok) {
      fail(res.status, `HTTP ${res.status}`);
      return;
    }
    let doc: PublisherConfigDocument | null;
    try {
      doc = narrow(await res.json());
    } catch (err) {
      fail(res.status, err instanceof Error ? err.message : "unparseable config");
      return;
    }
    if (doc === null) {
      fail(res.status, "config body was not an object");
      return;
    }
    entry.doc = doc;
    entry.freshUntil = clock() + ttlMs;
  }

  return {
    async load(ctx) {
      let host: string;
      try {
        host = new URL(ctx.resource).host;
      } catch {
        return null;
      }
      let entry = cache.get(host);
      if (!entry) {
        entry = { doc: null, freshUntil: 0 };
        cache.set(host, entry);
      }
      if (clock() < entry.freshUntil) return entry.doc;
      // Single-flight: concurrent requests on a cold or expired entry share one fetch.
      if (!entry.inFlight) {
        const e = entry;
        e.inFlight = refresh(host, ctx.resource, e).finally(() => {
          delete e.inFlight;
        });
      }
      await entry.inFlight;
      return entry.doc;
    },
  };
}

/**
 * A fixed enforcement config — for a self-hosted single-tenant gate, a test, or local
 * development against no control plane. Named `static` rather than `local` because that
 * is the property that matters: it cannot track anything, and choosing it is choosing
 * to maintain it by hand.
 */
export function staticPublisherConfigSource(doc: PublisherConfigDocument): PublisherConfigSource {
  return { load: async () => doc };
}

/**
 * A request handler for the publisher's `/.well-known/x402`, served from the same
 * cached document the toll decides on.
 *
 * Every 402 this middleware emits carries `Link: </.well-known/x402>; rel="payment"`.
 * A fleet-proxied host has always answered there; an in-app host answered 404, because
 * nothing in the publisher's app knew the manifest existed. An agent following the one
 * pointer we give it, at the one moment it is trying to pay us, found nothing there.
 *
 * `Cache-Control` is short and public: the manifest is the same for every caller and
 * changes when a human edits a dashboard, so an edge may hold it, briefly.
 */
/**
 * A request handler for the publisher's `/license.xml`, served from the same cached document the
 * toll decides on.
 *
 * The licence half of `serveX402Manifest`, and it exists for the identical reason: we tell the
 * publisher to advertise a URL, and until now only a fleet-proxied host could answer it. An in-app
 * publisher was asked to hand-roll a rewrite to a control-plane URL — the WordPress plugin does that
 * for its users, and the JS SDK left it as homework, so the reference publisher ended up advertising
 * a `License:` line that 404'd.
 *
 * `Cache-Control` is a day, matching the document's own `max-age="1"`: a crawler caching by HTTP and
 * one honouring the RSL attribute should not end up with different ideas of freshness.
 */
export function serveRslDocument(
  source: PublisherConfigSource,
  /** `site`: the site's own address, as in `naulonMiddleware`. */
  o: { site?: string } = {},
): (req: Request) => Promise<Response> {
  const site = siteOption(o.site, "serveRslDocument");
  return async (incoming) => {
    const req = publicRequest(incoming, site);
    const cfg = getConfig();
    const resource = externalUrl(req, { trustProxy: cfg.TRUST_PROXY, hops: cfg.TRUST_PROXY_HOPS });
    const doc = await source.load({ resource });
    if (!doc?.license) {
      // 404 rather than an empty `<rsl>`: an empty document is a licensing STATEMENT, and a wrong
      // one is worse than none. The same call the WordPress plugin makes.
      return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    }
    return new Response(doc.license, {
      status: 200,
      headers: {
        // The RSL type for a crawler, plain XML for a browser so a person sees the terms rather than
        // a download, and `Vary: Accept` so no cache mixes the two. See `rslResponseHeaders`.
        ...rslResponseHeaders(req.headers.get("accept")),
        "cache-control": "public, max-age=86400",
        // A licence is a public statement; a crawler may read it from any origin.
        "access-control-allow-origin": "*",
      },
    });
  };
}

export function serveX402Manifest(
  source: PublisherConfigSource,
  /** `site`: the site's own address, as in `naulonMiddleware`. */
  o: { site?: string } = {},
): (req: Request) => Promise<Response> {
  const site = siteOption(o.site, "serveX402Manifest");
  return async (incoming) => {
    // The same address the middleware uses, never this server's own: an internal host keys the
    // config cache under a name the control plane has never heard of, and 404s the manifest.
    const req = publicRequest(incoming, site);
    const cfg = getConfig();
    const resource = externalUrl(req, { trustProxy: cfg.TRUST_PROXY, hops: cfg.TRUST_PROXY_HOPS });
    const doc = await source.load({ resource });
    if (!doc?.manifest) {
      // No document, or a control plane that did not build one: 404 is the honest answer,
      // and it is what this path already returned. Never synthesise a manifest locally —
      // an in-app runtime holds no price and no network, so anything it invented would be
      // a guess advertised as terms.
      return new Response(JSON.stringify({ error: "no manifest" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify(doc.manifest), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=60, s-maxage=300",
      },
    });
  };
}
