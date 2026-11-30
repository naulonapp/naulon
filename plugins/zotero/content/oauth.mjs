/**
 * Signing in to naulon from Zotero: OAuth 2.1 authorization code with PKCE, as a public client whose
 * redirect is Zotero's own local server (RFC 8252 loopback). The plugin registers itself once per
 * authorization server (RFC 7591) and finds that server from the resource it wants a token for
 * (RFC 9728, then RFC 8414), so nothing here names a host but the resource.
 *
 * Pure: the plugin passes in `fetch`, a source of random bytes and a clock.
 */
import { sha256Bytes, utf8 } from "./pin.mjs";

export const CLIENT_NAME = "naulon for Zotero";
/** `research:spend` is not asked for: a person allows it for this app in naulon. */
export const SCOPES = "account:read account:write offline_access";

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Unpadded base64url (RFC 4648 §5), written out because the module's scope has no `btoa`. */
export function base64url(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let j = 0; j < chars; j++) out += B64URL[(n >> (18 - 6 * j)) & 63];
  }
  return out;
}

async function json(res, what) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw new Error(`${what} failed: ${res.status}${body?.error ? ` ${body.error}` : ""}`);
  if (!body || typeof body !== "object") throw new Error(`${what} failed: not JSON`);
  return body;
}

/** The authorization server's endpoints for a resource, with the resource itself. */
export async function discover(fetch, resource) {
  const r = new URL(resource);
  const prm = await json(await fetch(`${r.origin}/.well-known/oauth-protected-resource${r.pathname}`), "resource metadata");
  const as = Array.isArray(prm.authorization_servers) ? prm.authorization_servers[0] : null;
  if (typeof as !== "string") throw new Error("resource metadata names no authorization server");
  const base = as.replace(/\/+$/, "");
  const meta = await json(await fetch(`${base}/.well-known/oauth-authorization-server`), "authorization server metadata");
  if (meta.issuer !== base) throw new Error(`authorization server metadata names issuer ${meta.issuer}, expected ${base}`);
  // https everywhere but this computer: a naulon run locally for development serves plain http.
  const secure = (u) => {
    try {
      const url = new URL(u);
      return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    } catch {
      return false;
    }
  };
  for (const k of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) {
    if (typeof meta[k] !== "string" || !secure(meta[k])) throw new Error(`authorization server metadata has no https ${k}`);
  }
  return {
    resource,
    issuer: meta.issuer,
    authorization_endpoint: meta.authorization_endpoint,
    token_endpoint: meta.token_endpoint,
    registration_endpoint: meta.registration_endpoint,
  };
}

/** A PKCE verifier from 32 random bytes, and its S256 challenge. */
export function pkce(randomBytes) {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(sha256Bytes(utf8(verifier))) };
}

/** A fresh `state` value. */
export const newState = (randomBytes) => base64url(randomBytes(16));

/** This client's id at the authorization server, registered as a public client. */
export async function register(fetch, meta, redirectUri) {
  const res = await fetch(meta.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const body = await json(res, "client registration");
  if (typeof body.client_id !== "string") throw new Error("client registration returned no client_id");
  return body.client_id;
}

/** Where to send the person to sign in and allow this app. */
export function authorizeUrl(meta, { clientId, redirectUri, challenge, state }) {
  const u = new URL(meta.authorization_endpoint);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: meta.resource,
    scope: SCOPES,
  }).toString();
  return u.toString();
}

/** The code a redirect carries, or why it is refused: wrong state, wrong issuer (RFC 9207), or the server's error. */
export function readCallback(params, { state, issuer }) {
  if (params.get("state") !== state) return { error: "state_mismatch" };
  const iss = params.get("iss");
  if (iss !== null && iss !== issuer) return { error: "issuer_mismatch" };
  const error = params.get("error");
  if (error) return { error: /^[a-z_]{1,64}$/.test(error) ? error : "server_error" };
  const code = params.get("code");
  return code ? { code } : { error: "no_code" };
}

async function token(fetch, meta, form, now) {
  const res = await fetch(meta.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...form, resource: meta.resource }).toString(),
  });
  const body = await json(res, "token request");
  if (typeof body.access_token !== "string") throw new Error("token request returned no access_token");
  const ttl = Number.isFinite(body.expires_in) ? body.expires_in : 3600;
  return { access: body.access_token, refresh: typeof body.refresh_token === "string" ? body.refresh_token : null, expiresAt: now() + ttl * 1000 };
}

/** Tokens for a code, proved with its verifier. */
export const exchange = (fetch, meta, { clientId, code, verifier, redirectUri, now = Date.now }) =>
  token(fetch, meta, { grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri }, now);

/** New tokens from a refresh token. */
export const refresh = (fetch, meta, { clientId, refreshToken, now = Date.now }) =>
  token(fetch, meta, { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId }, now);
