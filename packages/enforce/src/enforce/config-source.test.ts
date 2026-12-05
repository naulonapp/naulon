import { test } from "node:test";
import assert from "node:assert/strict";
import { httpPublisherConfigSource, serveRslDocument, serveX402Manifest, staticPublisherConfigSource, type ConfigLookupFailure } from "./config-source.ts";

const RESOURCE = "https://site.test/articles/x";

/** A control plane that answers with `body`, counting calls. */
function planeReturning(body: unknown, status = 200) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const DOC = {
  enforcement: {
    articlePrefixes: ["articles"],
    gateScope: { mode: "site", excludePrefixes: ["api"] },
    licenseIdentity: "naulon:site.test",
    seoAllowlist: ["googlebot"],
    crawlerPolicy: { allow: ["googlebot"], block: ["badbot"], charge: ["oai-searchbot"] },
  },
  manifest: { x402Version: 2, humansReadFree: true },
};

test("loads the document and carries every field decide() reads", async () => {
  const { fetchImpl, calls } = planeReturning(DOC);
  const src = httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl });
  const doc = await src.load({ resource: RESOURCE });
  assert.deepEqual(doc?.enforcement.crawlerPolicy, DOC.enforcement.crawlerPolicy);
  assert.deepEqual(doc?.enforcement.gateScope, DOC.enforcement.gateScope);
  assert.equal(doc?.enforcement.licenseIdentity, "naulon:site.test");
  assert.equal(calls.length, 1);
  assert.ok(calls[0]?.includes(encodeURIComponent(RESOURCE)), "the host being decided selects the config");
});

test("a field this SDK does not know is DISCARDED, not spread onto the publisher", async () => {
  // The control plane ships independently of the publisher's bundle, so it will one day
  // serve a key this version has never heard of. Anything fleet-only that leaked through
  // here would end up inside a publisher's request handler by accident.
  const { fetchImpl } = planeReturning({
    enforcement: { ...DOC.enforcement, originAuthSecret: "s3cret", credits: { url: "x" } },
  });
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
  const doc = await src.load({ resource: RESOURCE });
  assert.ok(doc);
  assert.deepEqual(
    Object.keys(doc.enforcement).sort(),
    ["articlePrefixes", "crawlerPolicy", "gateScope", "licenseIdentity", "seoAllowlist"],
    "exactly the five decide() inputs survive the narrow",
  );
  assert.ok(!JSON.stringify(doc).includes("s3cret"));
});

test("an absent field is omitted, never carried as undefined", async () => {
  // A spread of `{crawlerPolicy: undefined}` blanks a local default. The narrow must strip
  // it so a partial document degrades to "no opinion", not "explicitly nothing".
  const { fetchImpl } = planeReturning({ enforcement: { articlePrefixes: ["articles"] } });
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
  const doc = await src.load({ resource: RESOURCE });
  assert.deepEqual(Object.keys(doc?.enforcement ?? {}), ["articlePrefixes"]);
});

test("cached inside the TTL — a live site does not fetch its own config per page view", async () => {
  const { fetchImpl, calls } = planeReturning(DOC);
  let t = 1_000;
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl, now: () => t, ttlMs: 60_000 });
  for (let i = 0; i < 25; i++) await src.load({ resource: RESOURCE });
  assert.equal(calls.length, 1);
  t += 60_001;
  await src.load({ resource: RESOURCE });
  assert.equal(calls.length, 2, "refetched once the TTL lapsed");
});

test("concurrent cold loads share ONE fetch (no stampede on a cold start)", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 5));
    return new Response(JSON.stringify(DOC), { status: 200 });
  }) as unknown as typeof fetch;
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
  const docs = await Promise.all(Array.from({ length: 12 }, () => src.load({ resource: RESOURCE })));
  assert.equal(calls, 1);
  assert.ok(docs.every((d) => d?.enforcement.licenseIdentity === "naulon:site.test"));
});

test("each host is cached separately (one runtime may serve several)", async () => {
  const { fetchImpl, calls } = planeReturning(DOC);
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
  await src.load({ resource: "https://a.test/articles/x" });
  await src.load({ resource: "https://b.test/articles/x" });
  await src.load({ resource: "https://a.test/articles/y" });
  assert.equal(calls.length, 2);
});

test("stale-if-error: a failing refresh keeps the last known-good config and SAYS so", async () => {
  let ok = true;
  const fetchImpl = (async () =>
    ok ? new Response(JSON.stringify(DOC), { status: 200 }) : new Response("nope", { status: 500 })) as unknown as typeof fetch;
  const failures: ConfigLookupFailure[] = [];
  let t = 0;
  const src = httpPublisherConfigSource("http://cloud/c", "k", {
    fetchImpl,
    now: () => t,
    ttlMs: 1_000,
    onFailure: (f) => failures.push(f),
  });
  assert.ok(await src.load({ resource: RESOURCE }));
  ok = false;
  t += 2_000;
  const doc = await src.load({ resource: RESOURCE });
  assert.equal(doc?.enforcement.licenseIdentity, "naulon:site.test", "the toll does not switch off on a blip");
  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.servingStale, true);
  assert.equal(failures[0]?.status, 500);
});

test("a COLD failure returns null and reports the loud variant", async () => {
  const { fetchImpl } = planeReturning({}, 401);
  const failures: ConfigLookupFailure[] = [];
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl, onFailure: (f) => failures.push(f) });
  assert.equal(await src.load({ resource: RESOURCE }), null);
  assert.equal(failures[0]?.servingStale, false, "nothing is in scope — this is the revenue-stop shape");
  assert.equal(failures[0]?.host, "site.test");
});

test("a failing lookup is not retried per request (a dead key must not become a flood)", async () => {
  const { fetchImpl, calls } = planeReturning({}, 401);
  let t = 0;
  const src = httpPublisherConfigSource("http://cloud/c", "k", {
    fetchImpl,
    now: () => t,
    retryAfterMs: 30_000,
    onFailure: () => {},
  });
  for (let i = 0; i < 50; i++) await src.load({ resource: RESOURCE });
  assert.equal(calls.length, 1);
  t += 30_001;
  await src.load({ resource: RESOURCE });
  assert.equal(calls.length, 2);
});

test("an unreachable control plane resolves, never throws (a 500 on THEIR site is worse)", async () => {
  const fetchImpl = (async () => {
    throw new Error("ECONNREFUSED");
  }) as unknown as typeof fetch;
  const failures: ConfigLookupFailure[] = [];
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl, onFailure: (f) => failures.push(f) });
  assert.equal(await src.load({ resource: RESOURCE }), null);
  assert.equal(failures[0]?.status, 0);
});

test("a 200 whose body is not a config is a broken plane, not an empty policy", async () => {
  const fetchImpl = (async () => new Response("<html>maintenance</html>", { status: 200 })) as unknown as typeof fetch;
  const failures: ConfigLookupFailure[] = [];
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl, onFailure: (f) => failures.push(f) });
  assert.equal(await src.load({ resource: RESOURCE }), null);
  assert.equal(failures.length, 1);
});

test("an unparseable resource never reaches the network", async () => {
  const { fetchImpl, calls } = planeReturning(DOC);
  const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
  assert.equal(await src.load({ resource: "not a url" }), null);
  assert.equal(calls.length, 0);
});

test("serveX402Manifest answers the path every 402's Link header advertises", async () => {
  const h = serveX402Manifest(staticPublisherConfigSource(DOC as never));
  const res = await h(new Request("https://site.test/.well-known/x402"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.deepEqual(await res.json(), DOC.manifest);
});

test("no manifest → 404, never a locally-invented one", async () => {
  // An in-app runtime holds no price and no network. Anything it synthesised here would be
  // a guess published as terms.
  const h = serveX402Manifest(staticPublisherConfigSource({ enforcement: {} }));
  assert.equal((await h(new Request("https://site.test/.well-known/x402"))).status, 404);
});

/* ── serveRslDocument (2026-09-08) ───────────────────────────────────────────────────────────────
 * The licence half of `serveX402Manifest`, and it exists for the reason that one's docblock already
 * gives: we tell the publisher to advertise a URL, and until now only a fleet-proxied host could
 * answer it. Measured on a live site — robots.txt carried `License: …/license.xml` and that URL
 * returned 404, while the WordPress site beside it served its own, because the plugin registers the
 * route and the JS SDK left it as homework. */

test("serveRslDocument serves the document the control plane built, as RSL", async () => {
  const handler = serveRslDocument(
    staticPublisherConfigSource({ enforcement: {}, license: '<?xml version="1.0"?><rsl/>' }),
  );
  const res = await handler(new Request("https://pub.test/license.xml"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/rsl+xml; charset=utf-8");
  // A day, matching the document's own max-age="1" — a crawler caching by HTTP and one honouring
  // the RSL attribute must not end up with different ideas of freshness.
  assert.match(res.headers.get("cache-control") ?? "", /max-age=86400/);
  assert.match(await res.text(), /<rsl\/>/);
});

test("no licence in the document ⇒ 404, never an empty <rsl>", async () => {
  // An empty document is a licensing STATEMENT, and a wrong one is worse than none — the same call
  // the WordPress plugin makes when it has no terms to state.
  for (const doc of [{ enforcement: {} }, { enforcement: {}, license: "" }]) {
    const res = await serveRslDocument(staticPublisherConfigSource(doc))(
      new Request("https://pub.test/license.xml"),
    );
    assert.equal(res.status, 404, JSON.stringify(doc));
    assert.ok(!(await res.text()).includes("<rsl"), "and it never emits a shell document");
  }
});

test("the licence survives the narrow from the hosted document", async () => {
  // Both readers of `doc.license`, the middleware and `serveRslDocument`, sit behind `narrow`.
  const { fetchImpl } = planeReturning({ ...DOC, license: "<rsl/>" });
  const src = httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "k", { fetchImpl });
  assert.equal((await src.load({ resource: RESOURCE }))?.license, "<rsl/>");
  const res = await serveRslDocument(src)(new Request("https://site.test/license.xml"));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<rsl/>");
});

test("a licence that is not a non-empty string is dropped, so the route passes through", async () => {
  for (const license of ["", 42, { xml: "<rsl/>" }, null]) {
    const { fetchImpl } = planeReturning({ ...DOC, license });
    const src = httpPublisherConfigSource("http://cloud/c", "k", { fetchImpl });
    const doc = await src.load({ resource: RESOURCE });
    assert.ok(doc);
    assert.equal("license" in doc, false, JSON.stringify(license));
  }
});

test("a licence is public — any origin may read it", async () => {
  const res = await serveRslDocument(
    staticPublisherConfigSource({ enforcement: {}, license: "<rsl/>" }),
  )(new Request("https://pub.test/license.xml"));
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("serveRslDocument shows a browser the terms as XML and varies on Accept", async () => {
  const handler = serveRslDocument(staticPublisherConfigSource({ enforcement: {}, license: "<rsl/>" }));
  const res = await handler(new Request("https://pub.test/license.xml", { headers: { accept: "text/html" } }));
  assert.equal(res.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.equal(res.headers.get("vary"), "Accept");
});

test("the licence server travels to the runtime when it is a URL a client may send a token to", async () => {
  const load = async (licenceServer: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, enforcement: { ...DOC.enforcement, licenceServer } });
    return (await httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl }).load({ resource: RESOURCE }))
      ?.enforcement.licenceServer;
  };
  assert.equal(await load("https://ls.example/olp"), "https://ls.example/olp");
  assert.equal(await load("http://127.0.0.1:11100/_naulon/olp"), "http://127.0.0.1:11100/_naulon/olp", "a local licence server");
  assert.equal(await load("http://ls.example/olp"), undefined, "never a licence token over plain http to a real host");
  assert.equal(await load(42), undefined);
});

test("the public price rules travel normalised, and a list that does not normalise is dropped whole", async () => {
  const load = async (priceRules: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, enforcement: { ...DOC.enforcement, priceRules } });
    return (await httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl }).load({ resource: RESOURCE }))
      ?.enforcement.priceRules;
  };
  const rules = await load([{ pattern: "/news", free: true }, { pattern: "/news/analysis", priceUsdc: 0.02 }]);
  assert.deepEqual(rules?.map((r) => r.pattern), ["/news/analysis", "/news"], "most specific first, as resolve expects");
  assert.equal(await load([{ pattern: "news", free: true }]), undefined, "a pattern that is not a path");
  assert.equal(await load("free"), undefined);
});

test("fleetAgent survives only as a bare host, because it names whose signature waives the toll", async () => {
  const load = async (fleetAgent: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, enforcement: { ...DOC.enforcement, fleetAgent } });
    const src = httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl });
    return (await src.load({ resource: RESOURCE }))?.enforcement.fleetAgent;
  };
  assert.equal(await load("naulon.app"), "naulon.app");
  for (const bad of ["https://naulon.app", "naulon.app/x", "localhost", "NAULON.APP", "evil.example:8443", 42, ""]) {
    assert.equal(await load(bad), undefined, String(bad));
  }
});

test("the config fetch declares what this runtime can do, so the control plane can offer a route beside it", async () => {
  let sent: Headers | undefined;
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    sent = new Headers(init?.headers);
    return new Response(JSON.stringify(DOC), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  await httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl }).load({ resource: RESOURCE });
  assert.equal(sent?.get("x-naulon-capabilities"), "fleet-pull");
});

test("fleetPublisher survives only as a tenant id", async () => {
  const load = async (fleetPublisher: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, enforcement: { ...DOC.enforcement, fleetPublisher } });
    const src = httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl });
    return (await src.load({ resource: RESOURCE }))?.enforcement.fleetPublisher;
  };
  assert.equal(await load("wpblog-raxtzu"), "wpblog-raxtzu");
  assert.equal(await load("76409c2e-897b-444a-9c42-ef93ce106401"), "76409c2e-897b-444a-9c42-ef93ce106401");
  for (const bad of ["", "a b", "x".repeat(129), 7, "p\nx"]) assert.equal(await load(bad), undefined, String(bad));
});

test("the armed set and identityMode reach the SDK through the HTTP source, narrowed", async () => {
  const load = async (extra: Record<string, unknown>, identityMode?: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, ...extra, enforcement: { ...DOC.enforcement, ...(identityMode !== undefined ? { identityMode } : {}) } });
    return httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl }).load({ resource: RESOURCE });
  };
  const doc = await load({ identity: { armed: ["google", "openai-gptbot", "Not An Id", 42, "x".repeat(65)] } }, "off");
  assert.deepEqual(doc?.identity, { armed: ["google", "openai-gptbot"] });
  assert.equal(doc?.enforcement.identityMode, "off");
  assert.equal((await load({}, "auto"))?.enforcement.identityMode, "auto");
  assert.equal((await load({}, "sometimes"))?.enforcement.identityMode, undefined);
  assert.equal((await load({ identity: "google" }))?.identity, undefined);
  assert.equal((await load({}))?.identity, undefined);
});

test("tollMode reaches the SDK narrowed: the two modes survive, anything else is dropped", async () => {
  const load = async (tollMode: unknown) => {
    const { fetchImpl } = planeReturning({ ...DOC, enforcement: { ...DOC.enforcement, tollMode } });
    return httpPublisherConfigSource("http://cloud/_naulon/enforce-config", "nln_live_k", { fetchImpl }).load({ resource: RESOURCE });
  };
  assert.equal((await load("observe"))?.enforcement.tollMode, "observe");
  assert.equal((await load("charge"))?.enforcement.tollMode, "charge");
  for (const bad of ["OBSERVE", "enforce", "off", 1, null]) {
    assert.equal((await load(bad))?.enforcement.tollMode, undefined, `sent ${String(bad)}`);
  }
});
