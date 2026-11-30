import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { authorizeUrl, base64url, discover, exchange, pkce, readCallback, refresh, register } from "../content/oauth.mjs";

const RESOURCE = "https://gate.naulon.app/_naulon/mcp/account";
const META = {
  issuer: "https://naulon.app",
  authorization_endpoint: "https://naulon.app/oauth/authorize",
  token_endpoint: "https://naulon.app/oauth/token",
  registration_endpoint: "https://naulon.app/oauth/register",
};

/** A fetch that answers from a table of `METHOD url` to [status, body], and records what it was sent. */
function fakeFetch(routes) {
  const sent = [];
  const fetch = async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    sent.push({ key, init });
    const hit = routes[key];
    if (!hit) return new Response("{}", { status: 404 });
    const [status, body] = typeof hit === "function" ? hit(init) : hit;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, sent };
}

test("discovery follows the resource's metadata to its authorization server", async () => {
  const { fetch } = fakeFetch({
    "GET https://gate.naulon.app/.well-known/oauth-protected-resource/_naulon/mcp/account": [200, { resource: RESOURCE, authorization_servers: ["https://naulon.app"] }],
    "GET https://naulon.app/.well-known/oauth-authorization-server": [200, META],
  });
  assert.deepEqual(await discover(fetch, RESOURCE), { resource: RESOURCE, ...META });
});

test("discovery refuses an authorization server whose metadata names another issuer", async () => {
  const { fetch } = fakeFetch({
    "GET https://gate.naulon.app/.well-known/oauth-protected-resource/_naulon/mcp/account": [200, { resource: RESOURCE, authorization_servers: ["https://naulon.app"] }],
    "GET https://naulon.app/.well-known/oauth-authorization-server": [200, { ...META, issuer: "https://evil.example" }],
  });
  await assert.rejects(discover(fetch, RESOURCE), /issuer/);
});

test("PKCE: the challenge is the base64url SHA-256 of the verifier, and the verifier is 43 or more URL-safe characters", () => {
  const bytes = new Uint8Array(32).map((_, i) => i * 7);
  const { verifier, challenge } = pkce(() => bytes);
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
});

test("registration asks for a public client with a loopback redirect, and returns its id", async () => {
  const { fetch, sent } = fakeFetch({ "POST https://naulon.app/oauth/register": [201, { client_id: "nln_dcr_abc" }] });
  assert.equal(await register(fetch, META, "http://127.0.0.1:23119/naulon/oauth"), "nln_dcr_abc");
  const body = JSON.parse(sent[0].init.body);
  assert.deepEqual(body.redirect_uris, ["http://127.0.0.1:23119/naulon/oauth"]);
  assert.equal(body.token_endpoint_auth_method, "none");
  assert.deepEqual(body.grant_types, ["authorization_code", "refresh_token"]);
  assert.equal(body.client_name, "naulon for Zotero");
});

test("the authorization URL carries the challenge, the state, the resource and the scopes, never a secret", () => {
  const u = new URL(authorizeUrl({ ...META, resource: RESOURCE }, { clientId: "c1", redirectUri: "http://127.0.0.1:23119/naulon/oauth", challenge: "ch", state: "st" }));
  assert.equal(u.origin + u.pathname, META.authorization_endpoint);
  const p = Object.fromEntries(u.searchParams);
  assert.deepEqual(p, {
    response_type: "code",
    client_id: "c1",
    redirect_uri: "http://127.0.0.1:23119/naulon/oauth",
    code_challenge: "ch",
    code_challenge_method: "S256",
    state: "st",
    resource: RESOURCE,
    scope: "account:read account:write offline_access",
  });
});

test("a callback is accepted only with the state this sign-in sent and the issuer it trusts", () => {
  const ok = new URLSearchParams({ code: "k", state: "st", iss: "https://naulon.app" });
  assert.deepEqual(readCallback(ok, { state: "st", issuer: "https://naulon.app" }), { code: "k" });
  assert.deepEqual(readCallback(new URLSearchParams({ code: "k", state: "other" }), { state: "st", issuer: "https://naulon.app" }), { error: "state_mismatch" });
  assert.deepEqual(readCallback(new URLSearchParams({ code: "k", state: "st", iss: "https://evil.example" }), { state: "st", issuer: "https://naulon.app" }), { error: "issuer_mismatch" });
  assert.deepEqual(readCallback(new URLSearchParams({ error: "access_denied", state: "st" }), { state: "st", issuer: "https://naulon.app" }), { error: "access_denied" });
  assert.deepEqual(readCallback(new URLSearchParams({ state: "st" }), { state: "st", issuer: "https://naulon.app" }), { error: "no_code" });
});

test("the code is exchanged with its verifier for tokens, as a form, and refreshing sends the refresh token", async () => {
  const { fetch, sent } = fakeFetch({
    "POST https://naulon.app/oauth/token": (init) => {
      const p = new URLSearchParams(init.body);
      return p.get("grant_type") === "authorization_code"
        ? [200, { access_token: "nln_oat_1", refresh_token: "nln_ort_1", expires_in: 3600, scope: "account:read account:write" }]
        : [200, { access_token: "nln_oat_2", refresh_token: "nln_ort_2", expires_in: 3600 }];
    },
  });
  const meta = { ...META, resource: RESOURCE };
  const t1 = await exchange(fetch, meta, { clientId: "c1", code: "k", verifier: "v", redirectUri: "http://127.0.0.1:23119/naulon/oauth", now: () => 1000 });
  assert.deepEqual(t1, { access: "nln_oat_1", refresh: "nln_ort_1", expiresAt: 1000 + 3600 * 1000 });
  const form = new URLSearchParams(sent[0].init.body);
  assert.equal(sent[0].init.headers["content-type"], "application/x-www-form-urlencoded");
  assert.deepEqual(Object.fromEntries(form), { grant_type: "authorization_code", code: "k", code_verifier: "v", client_id: "c1", redirect_uri: "http://127.0.0.1:23119/naulon/oauth", resource: RESOURCE });
  const t2 = await refresh(fetch, meta, { clientId: "c1", refreshToken: "nln_ort_1", now: () => 2000 });
  assert.equal(t2.access, "nln_oat_2");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(sent[1].init.body)), { grant_type: "refresh_token", refresh_token: "nln_ort_1", client_id: "c1", resource: RESOURCE });
});

test("a refused exchange says why, from the server's own error", async () => {
  const { fetch } = fakeFetch({ "POST https://naulon.app/oauth/token": [400, { error: "invalid_grant" }] });
  await assert.rejects(exchange(fetch, { ...META, resource: RESOURCE }, { clientId: "c", code: "k", verifier: "v", redirectUri: "r" }), /invalid_grant/);
});

test("base64url matches Node's at every length", () => {
  for (let n = 0; n < 40; n++) {
    const b = new Uint8Array(n).map((_, i) => (i * 37 + n) & 255);
    assert.equal(base64url(b), Buffer.from(b).toString("base64url"), `length ${n}`);
  }
});

test("endpoints must be https, except on this computer, where a local naulon runs on http", async () => {
  const local = { issuer: "http://localhost:11000", authorization_endpoint: "http://localhost:11000/oauth/authorize", token_endpoint: "http://localhost:11000/oauth/token", registration_endpoint: "http://localhost:11000/oauth/register" };
  const { fetch } = fakeFetch({
    "GET http://localhost:11100/.well-known/oauth-protected-resource/_naulon/mcp/account": [200, { authorization_servers: ["http://localhost:11000"] }],
    "GET http://localhost:11000/.well-known/oauth-authorization-server": [200, local],
  });
  assert.equal((await discover(fetch, "http://localhost:11100/_naulon/mcp/account")).token_endpoint, "http://localhost:11000/oauth/token");
  const remote = fakeFetch({
    "GET https://gate.naulon.app/.well-known/oauth-protected-resource/_naulon/mcp/account": [200, { authorization_servers: ["https://naulon.app"] }],
    "GET https://naulon.app/.well-known/oauth-authorization-server": [200, { ...META, token_endpoint: "http://naulon.app/oauth/token" }],
  });
  await assert.rejects(discover(remote.fetch, RESOURCE), /https token_endpoint/);
});
