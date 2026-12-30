import { test } from "node:test";
import assert from "node:assert/strict";

import { publicRequest, siteOption } from "./publicRequest.ts";
import { SOCKET_ADDRESS } from "./enforce/clientIp.ts";
import { naulonSite, naulonSites } from "./enforce/sites.ts";
import { naulonNode } from "./enforce/node.ts";
import { naulonConnect } from "./connect/connect.ts";

const req = (url: string, headers: Record<string, string> = {}, method = "GET") => new Request(url, { method, headers });
const SITE = "https://blog.example.com";

test("a server on localhost behind a proxy is addressed by its Host header", () => {
  const out = publicRequest(req("https://localhost:3000/essays/x?q=1", { host: "blog.example.com", "user-agent": "GPTBot/1.0" }));
  assert.equal(out.url, "https://blog.example.com/essays/x?q=1");
  assert.equal(out.headers.get("user-agent"), "GPTBot/1.0");
});

test("every address a server listens on counts as internal", () => {
  for (const own of ["localhost:3000", "127.0.0.1:3000", "0.0.0.0:3000", "[::1]:3000", "172.19.0.3:3000", "app:3000", "web.internal:3000"]) {
    assert.equal(publicRequest(req(`http://${own}/x`, { host: "blog.example.com" })).url, "http://blog.example.com/x", own);
  }
});

test("a public URL is returned as it came, whatever Host claims", () => {
  const r = req("https://blog.example.com/x", { host: "evil.example.net" });
  assert.equal(publicRequest(r), r);
});

test("X-Forwarded-Host is never read", () => {
  const r = req("http://localhost:3000/x", { host: "localhost:3000", "x-forwarded-host": "blog.example.com" });
  assert.equal(publicRequest(r), r);
});

test("a Host header that is more than one host is ignored", () => {
  for (const host of ["blog.example.com, evil.example.net", "u@blog.example.com", "blog.example.com/x", "a b.example.com", ""]) {
    const r = req("http://localhost:3000/x", { host });
    assert.equal(publicRequest(r), r, JSON.stringify(host));
  }
});

test("site supplies the scheme TLS termination hid", () => {
  assert.equal(publicRequest(req("http://blog.example.com/x"), SITE).url, "https://blog.example.com/x");
  assert.equal(publicRequest(req("http://blog.example.com:8080/x"), SITE).url, "https://blog.example.com/x");
});

test("site supplies the host when a proxy replaced it", () => {
  assert.equal(publicRequest(req("http://127.0.0.1:3000/x", { host: "127.0.0.1:3000" }), SITE).url, "https://blog.example.com/x");
  assert.equal(publicRequest(req("http://app:3000/x", { host: "app:3000" }), SITE).url, "https://blog.example.com/x");
});

test("another public name keeps its own address: a key acts for one host", () => {
  assert.equal(publicRequest(req("https://localhost:3000/x", { host: "www.blog.example.com" }), SITE).url, "https://www.blog.example.com/x");
  const preview = req("https://blog-git-main.vercel.app/x");
  assert.equal(publicRequest(preview, SITE), preview);
});

test("the socket's address and Cloudflare's facts survive the correction", () => {
  const r = req("http://localhost:3000/x", { host: "blog.example.com" });
  Object.defineProperty(r, SOCKET_ADDRESS, { value: "203.0.113.9" });
  Object.defineProperty(r, "cf", { value: { country: "FR" } });
  const out = publicRequest(r) as unknown as { cf: unknown; [SOCKET_ADDRESS]: unknown };
  assert.equal(out[SOCKET_ADDRESS], "203.0.113.9");
  assert.deepEqual(out.cf, { country: "FR" });
});

test("the app's body is left unread", async () => {
  const r = new Request("http://localhost:3000/x", { method: "POST", headers: { host: "blog.example.com" }, body: "hello" });
  assert.equal(publicRequest(r).url, "http://blog.example.com/x");
  assert.equal(await r.text(), "hello");
});

test("a site that is not an origin is refused where it was typed", () => {
  assert.throws(() => siteOption("blog.example.com", "naulonSite"), /naulonSite: site must be/);
  assert.throws(() => siteOption("https://blog.example.com/path", "naulonSite"), /site must be/);
  assert.equal(siteOption(undefined, "naulonSite"), undefined);
});

/* ---- through the toll ---- */

const QUOTE = { slug: "essays/x", kind: "read", title: "X", price: 5000, payees: [{ address: `0x${"a".repeat(40)}`, shareBps: 10000 }], extraLegs: [], coauthorSplit: false };

/** A gate that owns `blog.example.com` and nothing else, as the real one answers a key. */
function gate() {
  const resources: string[] = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.pathname.endsWith("naulon-jwks.json")) return Response.json({ keys: [] });
    const resource = url.searchParams.get("resource");
    if (!resource) return new Response(null, { status: 404 });
    resources.push(resource);
    if (new URL(resource).host !== "blog.example.com") return Response.json({ error: "resource not owned by this key" }, { status: 403 });
    if (url.pathname === "/_naulon/quote") return Response.json(QUOTE);
    return Response.json({ enforcement: { articlePrefixes: ["essays"], gateScope: { mode: "prefix" }, licenseIdentity: "naulon:x" } });
  }) as typeof fetch;
  return { resources, fetchImpl };
}
const BOT = { "user-agent": "GPTBot/1.0" };
const silent = async <T>(fn: () => Promise<T>): Promise<{ out: T; said: string }> => {
  const lines: string[] = [];
  const { warn, error } = console;
  console.warn = console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    return { out: await fn(), said: lines.join("\n") };
  } finally {
    console.warn = warn;
    console.error = error;
  }
};

test("next start behind a proxy tolls: the gate is asked about the site, not about localhost", async () => {
  const g = gate();
  const toll = naulonSites({ gate: "https://gate.test", credentialFor: (h) => (h === "blog.example.com" ? "nln_live_k1234567" : null), fetchImpl: g.fetchImpl, crawlerRanges: false });
  const { response } = await toll(req("https://localhost:3000/essays/x", { ...BOT, host: "blog.example.com" }));
  assert.equal(response?.status, 402);
  assert.deepEqual([...new Set(g.resources.map((r) => new URL(r).host))], ["blog.example.com"]);
});

test("NAULON_SITE makes the 402 name the https address behind a TLS proxy", async () => {
  const g = gate();
  const toll = naulonSite({ gate: "https://gate.test", env: { NAULON_KEY: "nln_live_k1234567", NAULON_SITE: SITE }, fetchImpl: g.fetchImpl, crawlerRanges: false });
  const seen = await new Promise<{ status: number; body: string }>((resolve) => {
    const res = { statusCode: 200, setHeader() {}, end(b?: Uint8Array | string) { resolve({ status: this.statusCode, body: typeof b === "string" ? b : new TextDecoder().decode(b) }); } };
    naulonNode(toll)({ method: "GET", url: "/essays/x", headers: { ...BOT, host: "blog.example.com", accept: "application/json" }, socket: { remoteAddress: "10.0.0.1" } }, res, () => resolve({ status: 200, body: "page" }));
  });
  assert.equal(seen.status, 402);
  assert.match(seen.body, /https:\/\/blog\.example\.com\/essays\/x/);
  assert.doesNotMatch(seen.body, /http:\/\/blog/);
});

test("a refusal says whether the key or the address is wrong", async () => {
  const g = gate();
  const toll = naulonSite({ gate: "https://gate.test", env: { NAULON_KEY: "nln_live_k1234567" }, fetchImpl: g.fetchImpl, crawlerRanges: false });
  const { out, said } = await silent(() => toll(req("http://localhost:3000/essays/x", BOT)));
  assert.equal(out.response, null);
  assert.match(said, /valid but not for localhost:3000/);
  assert.match(said, /NAULON_SITE/);
});

test("the older NAULON_API_KEY still turns the toll on, and NAULON_KEY wins over it", async () => {
  const keys: (string | null)[] = [];
  const g = gate();
  const fetchImpl = (async (i: Parameters<typeof fetch>[0], init?: RequestInit) => {
    keys.push(new Headers(init?.headers).get("authorization"));
    return g.fetchImpl(i, init);
  }) as typeof fetch;
  const at = (env: Record<string, string>) => naulonSite({ gate: "https://gate.test", env, fetchImpl, crawlerRanges: false })(req(`${SITE}/essays/x`, BOT));
  assert.equal((await at({ NAULON_API_KEY: "nln_live_old12345" })).response?.status, 402);
  assert.ok(keys.includes("Bearer nln_live_old12345"));
  keys.length = 0;
  await at({ NAULON_API_KEY: "nln_live_old12345", NAULON_KEY: "nln_live_new12345" });
  assert.ok(!keys.includes("Bearer nln_live_old12345"));
});

test("a stored credential turns the toll on and off with no restart, and says when it is off", async () => {
  const g = gate();
  let held: string | null = null;
  const toll = naulonSite({ gate: "https://gate.test", site: SITE, env: {}, credential: async () => held, credentialTtlMs: 0, fetchImpl: g.fetchImpl, crawlerRanges: false });
  const read = () => toll(req("https://localhost:3000/essays/x", { ...BOT, host: "blog.example.com" }));
  const off = await silent(async () => [await read(), await read()]);
  assert.deepEqual(off.out.map((o) => o.response), [null, null]);
  assert.equal(off.said.match(/not connected yet/g)?.length, 1, "said once, not per request");
  held = "nln_live_k1234567";
  assert.equal((await read()).response?.status, 402);
  held = null;
  assert.equal((await silent(read)).out.response, null);
});

test("a database that fails keeps the last credential", async () => {
  const g = gate();
  let down = false;
  const toll = naulonSite({
    gate: "https://gate.test", site: SITE, env: {}, credentialTtlMs: 0, fetchImpl: g.fetchImpl, crawlerRanges: false,
    credential: async () => { if (down) throw new Error("db down"); return "nln_live_k1234567"; },
  });
  const read = () => toll(req(`${SITE}/essays/x`, BOT));
  assert.equal((await read()).response?.status, 402);
  down = true;
  const { out, said } = await silent(read);
  assert.equal(out.response?.status, 402);
  assert.match(said, /last credential is still used/);
});

test("a directory that cannot be written never takes the site down", async () => {
  const { out, said } = await silent(async () => naulonSite({ env: {}, connect: { clientName: "My blog", dir: "/dev/null/naulon" } })(req(`${SITE}/x`)));
  assert.equal(out.response, null);
  assert.match(said, /NAULON_DIR/);
});

test("a mistyped NAULON_SITE is reported and ignored, never thrown", async () => {
  const { said } = await silent(async () => naulonSite({ env: { NAULON_SITE: "blog.example.com", NAULON_KEY: "nln_live_k1234567" } }));
  assert.match(said, /NAULON_SITE must be/);
});

test("connect answers the gate's checks behind a TLS proxy and behind next start", async () => {
  const connect = naulonConnect({ clientName: "My blog", site: SITE });
  for (const r of [
    req("http://blog.example.com/.well-known/naulon-client"),
    req("https://localhost:3000/.well-known/naulon-client", { host: "blog.example.com" }),
  ]) {
    const res = await connect.wellKnown(r);
    assert.equal(res?.status, 200, r.url);
    assert.equal(((await res!.json()) as { client_id: string }).client_id, `${SITE}/.well-known/naulon-client`);
  }
});
