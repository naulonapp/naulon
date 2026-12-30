/**
 * The address a reader used, worked out once before anything reads it.
 *
 * A server behind a proxy often sees its own address instead of the site's. `next start` builds
 * every request URL from the address it listens on (`http://localhost:3000/essays/x`), and a proxy
 * that does not pass `Host` on does the same to any server. The gate prices, settles and proves a
 * site by its host, so an internal one is refused and the page is served free.
 *
 * The host is the first public name among the request's URL and its `Host` header. A server on
 * localhost behind a proxy is therefore right with no setting. `X-Forwarded-Host` is never read: a
 * caller can send it, and most proxies pass it through.
 *
 * `site` is the site's own address. It supplies what a request cannot: the scheme, when TLS ends at
 * the proxy, and the host, when neither the URL nor the header carries a public one. A request for
 * another public name (a preview, `www.`) keeps that name, because a credential acts only for the
 * host it was approved for and a Web Bot Auth signature covers the host the agent asked for.
 */
import { siteOriginOf } from "@naulon/shared";
import { SOCKET_ADDRESS } from "./enforce/clientIp.ts";

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** A name a reader could have typed: dotted, not an address, not reserved for a private network. */
function isPublicName(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || h.startsWith("[") || IPV4.test(h)) return false;
  return !/\.(?:localhost|local|internal)$/.test(h);
}

/** The `Host` header as a host, or null when it is absent or is anything more than one. */
function headerHost(req: Request): string | null {
  const raw = req.headers.get("host")?.trim();
  if (!raw || /[\s/\\@?#,]/.test(raw)) return null;
  try {
    const u = new URL(`http://${raw}`);
    return isPublicName(u.hostname) ? u.host : null;
  } catch {
    return null;
  }
}

/** The site's address as an origin, or a thrown error naming the option that carried it. */
export function siteOption(site: string | undefined, where: string): string | undefined {
  if (site === undefined) return undefined;
  const origin = siteOriginOf(site.trim());
  if (!origin) throw new Error(`${where}: site must be the site's own https address, e.g. https://blog.example.com, got ${JSON.stringify(site)}`);
  return origin;
}

/**
 * `req` as its reader addressed it. The same object comes back when nothing needs correcting, so the
 * common case costs one URL parse. A corrected request carries the method and headers and no body:
 * the toll reads neither the body nor anything else, and copying it would consume the app's.
 */
export function publicRequest(req: Request, site?: string): Request {
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return req;
  }
  const own = site ? new URL(site) : null;
  const host = isPublicName(url.hostname) ? url.host : (headerHost(req) ?? own?.host ?? url.host);
  // One site on one name: the port and scheme are the published ones, whatever this server listens on.
  const isOwn = own !== null && (host === own.host || new URL(`http://${host}`).hostname === own.hostname);
  const origin = isOwn ? own.origin : `${url.protocol}//${host}`;
  if (origin === url.origin) return req;
  let out: Request;
  try {
    out = new Request(`${origin}${url.pathname}${url.search}`, { method: req.method, headers: req.headers });
  } catch {
    return req; // a method no Request can carry (TRACE) is not a read
  }
  const from = req as { cf?: unknown; [SOCKET_ADDRESS]?: unknown };
  if (from.cf !== undefined) Object.defineProperty(out, "cf", { value: from.cf });
  if (from[SOCKET_ADDRESS] !== undefined) Object.defineProperty(out, SOCKET_ADDRESS, { value: from[SOCKET_ADDRESS] });
  return out;
}
