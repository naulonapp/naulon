/**
 * `naulonSites`: one integration for a platform that hosts many sites.
 *
 * Each site's owner connects their own site (see `naulonConnect`) and the platform stores the
 * credential that comes back. `credentialFor(host)` returns it, or null for a site that has not
 * turned naulon on. A site without a credential is never touched: there is no platform-wide
 * credential to fall back to, so nobody is tolled who did not opt in. A credential acts only for the
 * site its owner approved; the gate refuses it anywhere else.
 *
 * A credential may name its own gate: a writer who runs their own gate connects to it, and their
 * site is tolled there. That URL came from a writer, so every request to a gate other than the one
 * this platform configured goes through the guarded fetch (https only, no private addresses, no
 * redirects followed).
 *
 * Every site gets its own engine: its policy, its quotes, its reports, all under its credential. A
 * gate's keys and crawler ranges belong to that gate, so every engine on one gate shares one copy.
 * Engines are kept for the `maxSites` most recently active sites; a site pushed out is rebuilt on
 * its next request, and its policy is fetched again.
 */
import { CHALLENGE_PATH, connectProof, DEFAULT_GATE, isSiteCredential, originOf, siteOriginOf } from "@naulon/shared";
import { guardedFetch } from "@naulon/sdk/net";
import { naulonConnect, type NaulonConnect } from "../connect/connect.ts";
import { fileConnectStore, naulonDir, type LocalConnectStore } from "../connect/local.ts";
import { naulonMiddleware, type GateCaches, type MiddlewareResult, type NaulonMiddlewareOptionsBase } from "./middleware.ts";
import { httpPublisherConfigSource } from "./config-source.ts";
import { httpQuoteSource } from "./quote-source.ts";
import { httpObservationSink } from "./observation-sink.ts";
import { httpCrawlerRangesSource } from "./rangesSource.ts";
import { jwksCache } from "./jwks-cache.ts";
import { publicRequest, siteOption } from "../publicRequest.ts";

/** A stored credential, on the platform's gate, or on a gate its owner chose. */
export type SiteCredential = string | { credential: string; gate?: string };

/** What a platform answers for a host: what its owner connected, or nothing. May be async. */
export type CredentialFor = (host: string) => SiteCredential | null | undefined | Promise<SiteCredential | null | undefined>;

export interface NaulonSitesOptions
  extends Omit<NaulonMiddlewareOptionsBase, "quote" | "verifyUrl" | "apiKey" | "config" | "publisher" | "observe" | "gateCaches" | "site"> {
  /** The gate a credential with no gate of its own uses. Default: the hosted naulon gate. */
  gate?: string;
  credentialFor: CredentialFor;
  /** Answers the connect paths (`/.well-known/naulon-*`) before the toll runs. */
  connect?: NaulonConnect;
  /** How long an answer from `credentialFor` is reused for a host. Default 30 s: a changed or
   *  revoked credential lands within it, and the lookup runs about once per host per interval. */
  credentialTtlMs?: number;
  /** Engines kept for this many recently active sites. Default 1,000. */
  maxSites?: number;
  /** Report the verdicts only this process sees to each site's dashboard. Default on. */
  observe?: boolean;
}

const HOST_CACHE_MAX = 10_000;
const PASS: MiddlewareResult = { response: null };

interface Resolved {
  gate: string;
  credential: string;
}

const proofResponse = (proof: string) =>
  new Response(`${proof}\n`, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export function naulonSites(opts: NaulonSitesOptions): (req: Request) => Promise<MiddlewareResult> {
  const home = originOf(opts.gate ?? DEFAULT_GATE);
  if (!home) throw new Error(`naulonSites: gate must be an https URL, got ${JSON.stringify(opts.gate)}`);
  const clock = opts.now ?? Date.now;
  const credentialTtl = opts.credentialTtlMs ?? 30_000;
  const maxSites = opts.maxSites ?? 1_000;
  const { gate: _gate, credentialFor, credentialTtlMs: _ttl, maxSites: _max, observe, connect, ...shared } = opts;
  // A test injects its own fetch for every gate. Otherwise the platform's own gate gets the plain
  // fetch, and a gate a writer named gets the guarded one.
  const guarded = guardedFetch();
  const fetchFor = (gate: string): typeof fetch => opts.fetchImpl ?? (gate === home ? fetch : guarded);

  const gateCaches = new Map<string, GateCaches>();
  const cachesFor = (gate: string): GateCaches => {
    const held = gateCaches.get(gate);
    if (held) return held;
    const doFetch = fetchFor(gate);
    const made: GateCaches = {
      jwks: jwksCache(gate === home && opts.licenseVerification?.jwksUrl ? opts.licenseVerification.jwksUrl : `${gate}/.well-known/naulon-jwks.json`, {
        ...(opts.licenseVerification?.cacheTtlMs ? { ttlMs: opts.licenseVerification.cacheTtlMs } : {}),
        fetchImpl: doFetch,
        now: clock,
      }),
      ranges:
        opts.crawlerRanges === false
          ? null
          : httpCrawlerRangesSource(gate === home && opts.crawlerRanges?.url ? opts.crawlerRanges.url : `${gate}/.well-known/naulon/crawler-ranges.json`, {
              fetchImpl: doFetch,
              now: clock,
              ...(opts.crawlerRanges?.ttlMs ? { ttlMs: opts.crawlerRanges.ttlMs } : {}),
            }),
    };
    gateCaches.set(gate, made);
    return made;
  };

  // Host answers and engines are both insertion-ordered maps used as LRUs: a hit is re-inserted.
  const hosts = new Map<string, { at: number; site: Resolved | null }>();
  const engines = new Map<string, (req: Request) => Promise<MiddlewareResult>>();
  const warned = new Set<string>();
  const warnOnce = (kind: string, message: string) => {
    if (warned.has(kind)) return;
    warned.add(kind);
    console.error(`[naulon] ${message}`);
  };

  const resolve = (raw: SiteCredential | null | undefined, host: string): Resolved | null => {
    if (raw === null || raw === undefined) return null;
    const credential = (typeof raw === "string" ? raw : raw.credential)?.trim();
    if (!credential) return null;
    const named = typeof raw === "string" ? undefined : raw.gate;
    const gate = named ? originOf(named) : home;
    if (!gate) {
      warnOnce(`gate:${host}`, `the gate saved for ${host} is not an https URL; that site is served untouched`);
      return null;
    }
    return { gate, credential };
  };

  const siteOf = async (host: string): Promise<Resolved | null> => {
    const hit = hosts.get(host);
    if (hit && clock() - hit.at < credentialTtl) {
      hosts.delete(host);
      hosts.set(host, hit);
      return hit.site;
    }
    // A lookup that throws (a database restarting) keeps the last answer: the site did not
    // disconnect, and one blip must not read every page out free.
    let site: Resolved | null = hit?.site ?? null;
    try {
      site = resolve(await credentialFor(host), host);
    } catch (err) {
      warnOnce("credentialFor", `credentialFor threw; ${site ? "the last credential is still used" : "the site is served untouched"}: ${err instanceof Error ? err.message : String(err)}`);
    }
    hosts.delete(host);
    hosts.set(host, { at: clock(), site });
    while (hosts.size > HOST_CACHE_MAX) hosts.delete(hosts.keys().next().value as string);
    return site;
  };

  const engineFor = ({ gate, credential }: Resolved): ((req: Request) => Promise<MiddlewareResult>) => {
    const id = `${gate} ${credential}`;
    const held = engines.get(id);
    if (held) {
      engines.delete(id);
      engines.set(id, held);
      return held;
    }
    const doFetch = fetchFor(gate);
    const engine = naulonMiddleware({
      ...shared,
      fetchImpl: doFetch,
      config: httpPublisherConfigSource(`${gate}/_naulon/enforce-config`, credential, { fetchImpl: doFetch, now: clock }),
      quote: httpQuoteSource(`${gate}/_naulon/quote`, credential, doFetch),
      verifyUrl: `${gate}/_naulon/verify`,
      apiKey: credential,
      // A JWKS URL or issuer the platform set describes its own gate, never a gate a writer chose.
      licenseVerification: gate === home ? { ...(opts.licenseVerification ?? {}) } : { ...(opts.licenseVerification?.cacheTtlMs ? { cacheTtlMs: opts.licenseVerification.cacheTtlMs } : {}) },
      gateCaches: cachesFor(gate),
      ...(observe === false ? {} : { observe: httpObservationSink(`${gate}/_naulon/observe`, credential, doFetch) }),
    });
    engines.set(id, engine);
    while (engines.size > maxSites) engines.delete(engines.keys().next().value as string);
    return engine;
  };

  return async (incoming: Request): Promise<MiddlewareResult> => {
    // Before anything is looked up by host: behind a proxy the URL can name this server instead.
    const req = publicRequest(incoming);
    let url: URL;
    try {
      url = new URL(req.url);
    } catch {
      return PASS;
    }
    const host = url.host.toLowerCase();
    // A gate that proved this host by connect keeps asking for the credential's proof. Asked before
    // connect's own challenge, which answers 404 for any state it never started.
    if ((req.method === "GET" || req.method === "HEAD") && url.pathname.startsWith(CHALLENGE_PATH)) {
      const held = await siteOf(host);
      if (held && isSiteCredential(held.credential) && url.pathname.slice(CHALLENGE_PATH.length) === connectProof(held.credential)) {
        return { response: proofResponse(connectProof(held.credential)) };
      }
    }
    if (connect) {
      const answered = await connect.handle(req);
      if (answered) return { response: answered };
    }
    const site = await siteOf(host);
    if (site === null) return PASS; // this site has not turned naulon on
    return engineFor(site)(req);
  };
}

/** The environment a single site reads, by the same names the Python package reads. */
export interface SiteEnv {
  NAULON_GATE?: string;
  NAULON_KEY?: string;
  /** What installs from before `naulonSite` call the key. Read when `NAULON_KEY` is unset. */
  NAULON_API_KEY?: string;
  NAULON_SITE?: string;
  NAULON_ENABLED?: string;
  NAULON_DIR?: string;
}

/** Connect from a terminal beside the app (`naulon connect`): the app answers the gate and finishes
 *  the return itself, keeping the credential in `dir` (default `NAULON_DIR`, else `.naulon`). */
export interface LocalConnectOptions {
  clientName: string;
  dir?: string;
}

export interface NaulonSiteOptions extends Omit<NaulonSitesOptions, "credentialFor" | "gate" | "connect"> {
  /** A connect client you built, or `{ clientName }` for one that `naulon connect` can drive. */
  connect?: NaulonConnect | LocalConnectOptions;
  /** The gate this site connected to. Default `NAULON_GATE`, then the hosted naulon gate. */
  gate?: string;
  /**
   * The site's own public address, e.g. `https://blog.example.com`. Default `NAULON_SITE`. A server
   * behind a proxy that passes `Host` on works without it; see `publicRequest` for when it does not.
   */
  site?: string;
  /**
   * The credential connect returned, or a key made on the gate. Default `NAULON_KEY`, then
   * `NAULON_API_KEY`. None means nothing is tolled. A function is asked about once every
   * `credentialTtlMs`: pass one to read it from your database, so connecting, replacing or removing
   * it needs no restart and a new server finds it where the old one left it.
   */
  credential?: string | null | (() => SiteCredential | null | undefined | Promise<SiteCredential | null | undefined>);
  /** Default `NAULON_ENABLED`; unset is on, and `0`, `false`, `no`, `off` turn it off. */
  enabled?: boolean;
  /** Where the defaults above are read. Default `process.env` where there is one. */
  env?: SiteEnv;
}

const offWords = new Set(["0", "false", "no", "off", ""]);

/**
 * `naulonSite`: the toll for one site, configured like the Python package: by `NAULON_KEY` (the
 * credential connect returned) and, for a self-hosted gate, `NAULON_GATE`. Everything else comes
 * from the gate, so a price or scope change needs no deploy.
 *
 *   app.use(naulonNode(naulonSite()));
 *
 * It is `naulonSites` with one credential for every host the process serves. The gate answers only
 * for the host that credential was approved for: a request on any other hostname (a preview URL,
 * `www.`) gets no quote, so its reader reads free, and the refusal is reported once.
 */
export function naulonSite(opts: NaulonSiteOptions = {}): (req: Request) => Promise<MiddlewareResult> {
  const env: SiteEnv = opts.env ?? ((globalThis as { process?: { env?: SiteEnv } }).process?.env ?? {});
  const { credential: given, enabled: givenEnabled, env: _env, gate: givenGate, site: givenSite, connect: connectOpt, ...rest } = opts;
  const enabled = givenEnabled ?? !offWords.has((env.NAULON_ENABLED ?? "on").trim().toLowerCase());
  const ask = typeof given === "function" ? given : null;
  const pinned = (typeof given === "function" ? null : given === undefined ? env.NAULON_KEY?.trim() || env.NAULON_API_KEY : given)?.trim() || null;
  const fromEnv = givenGate === undefined && !!env.NAULON_GATE?.trim();
  const gate = givenGate ?? (env.NAULON_GATE?.trim() || DEFAULT_GATE);

  // A value typed into a deploy's environment must not take the site down at boot, so a bad one is
  // reported and ignored. One passed in code is the developer's own and is refused loudly.
  let site = siteOption(givenSite, "naulonSite");
  if (!site && env.NAULON_SITE?.trim()) {
    site = siteOriginOf(env.NAULON_SITE.trim()) ?? undefined;
    if (!site) console.error("[naulon] NAULON_SITE must be the site's own https address, e.g. https://blog.example.com. It is ignored.");
  }

  // `{ clientName }` builds the connect `naulon connect` drives: pending connects and the credential
  // live in a directory the command shares, and this app finishes the return itself.
  let local: LocalConnectStore | null = null;
  let connect: NaulonConnect | undefined;
  if (connectOpt && "handle" in connectOpt) connect = connectOpt;
  else if (connectOpt) {
    const dir = connectOpt.dir ?? naulonDir(env);
    try {
      local = fileConnectStore(dir);
    } catch (err) {
      // A container whose app directory is read-only, or a serverless host. The site must still boot.
      console.error(
        `[naulon] ${dir} cannot be written (${err instanceof Error ? err.message : String(err)}), so \`naulon connect\` cannot run here.`
          + " Point NAULON_DIR at a directory this process can write and that survives a deploy, or set NAULON_KEY.",
      );
    }
    if (local) {
      const store = local;
      connect = naulonConnect({
        clientName: connectOpt.clientName,
        gate,
        store,
        ...(site ? { site } : {}),
        onFinish: async (state, r) => {
          if (r.ok) store.writeCredential(r.credential);
          await store.putResult(state, r.ok ? { ok: true, site: r.site, gate: r.gate } : { ok: false, error: r.error, message: r.message });
        },
      });
    }
  }

  // Connect is how a site gets its credential, so its paths are answered whether or not the toll is
  // on: a site with no key yet must still prove itself to its gate.
  const connectOnly = async (incoming: Request): Promise<MiddlewareResult> => {
    const answered = connect ? await connect.handle(publicRequest(incoming, site)) : null;
    return answered ? { response: answered } : PASS;
  };
  if (!enabled) return connectOnly;
  if (fromEnv && !originOf(gate)) {
    console.error("[naulon] NAULON_GATE must be an https URL, so nothing is tolled.");
    return connectOnly;
  }
  if (!pinned && !local && !ask) {
    console.error("[naulon] no key is set, so nothing is tolled and AI reads this site free. Connect this site, or set NAULON_KEY.");
    return connectOnly;
  }
  // Said once per change, because "no key" and "tolling" look the same from outside: both serve the page.
  let wasOff = false;
  const credentialFor = async (): Promise<SiteCredential | null> => {
    const held = pinned ?? (ask ? await ask() : local?.readCredential()) ?? null;
    const off = held === null || (typeof held === "string" ? held : held.credential).trim() === "";
    if (off && !wasOff) console.error("[naulon] this site is not connected yet, so nothing is tolled and AI reads it free.");
    wasOff = off;
    return held;
  };
  // A pinned key wins. Otherwise the stored one is read on the usual per-host interval, so a site
  // connected while running starts tolling without a restart.
  const toll = naulonSites({ ...rest, gate, ...(connect ? { connect } : {}), credentialFor });
  return (incoming) => toll(publicRequest(incoming, site));
}
