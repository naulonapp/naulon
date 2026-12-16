/**
 * An `account` verdict when every licence must be holder-of-key (`LICENSE_POP`). An account read has
 * no wallet to bind, and the re-read check demands proof only from a licence that names one, so a
 * licence minted here would re-read as a bearer token. The read is served and recorded with none.
 */
import assert from "node:assert/strict";
import { test, before, after, beforeEach } from "node:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "naulon-licence-account-pop-"));
const EVENTS = join(dir, "events.jsonl");
process.env.EVENTS_PATH = EVENTS;
process.env.OBSERVATIONS_PATH = join(dir, "observations.jsonl");
process.env.OBSERVATIONS_BACKEND = "jsonl";
process.env.PAYMENT_MODE = "mock";
process.env.LICENSES_ENABLED = "true";
process.env.LICENSE_POP = "true";
process.env.RATE_LIMIT_RPM = "0";

const { createApp } = await import("./app.ts");
const { PAYMENT_REQUIRED_HEADER, PAYMENT_RESPONSE_HEADER } = await import("./x402.ts");
const { LICENSE_HEADER, CRAWLER_CHARGED_HEADER } = await import("@naulon/enforce");
const { usdc, walletAddress } = await import("@naulon/shared");
type PublisherConfig = import("@naulon/shared").PublisherConfig;
type PublisherResolver = import("@naulon/shared").PublisherResolver;
type LicenceAuthority = import("@naulon/shared").LicenceAuthority;
type LicenceVerdict = import("@naulon/shared").LicenceVerdict;
type LicenceReport = import("@naulon/shared").LicenceReport;

const AUTHOR = walletAddress("0x0000000000000000000000000000000000000001");
const HOST = "acct.example";
const AGENT = { host: HOST, "user-agent": "GPTBot/1.0", authorization: "License tok-1" };
const BODY = "<html>read on account</html>";

const PUB: PublisherConfig = {
  id: "acct",
  originUrl: "http://origin-acct.local",
  articlePrefixes: ["essays"],
  price: usdc(0.001),
  citationMultiplier: 5,
  credits: {
    async resolve(slug: string) {
      return { slug, title: `Test: ${slug}`, contributors: [{ authorId: "a1", wallet: AUTHOR }] };
    },
  },
  licenseIdentity: "naulon:acct.example",
};
const resolver: PublisherResolver = {
  async resolve(host) {
    return host === HOST ? PUB : undefined;
  },
};

const MANDATE = { kind: "account" as const, tokenId: "olp-row-1", witness: "gate" as const };
const AMOUNT_MICRO = 400_000;
const SUBJECT = "account:acct-42";
/** The authority's grant id, a UUID because it becomes the event id and the licence jti. */
const GRANT = "0b5e6f1a-3c2d-4e8f-9a1b-2c3d4e5f6a7b";

function accountAuthority() {
  const reports: LicenceReport[] = [];
  const verdict: LicenceVerdict = {
    ok: true,
    kind: "account",
    grantId: GRANT,
    mandate: MANDATE,
    amountMicro: AMOUNT_MICRO,
    subject: SUBJECT,
  };
  const authority: LicenceAuthority = {
    async authorize() {
      return verdict;
    },
    async report(r) {
      reports.push(r);
    },
  };
  return { authority, reports };
}

let originStatus = 200;
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async () =>
    new Response(originStatus === 200 ? BODY : "missing", {
      status: originStatus,
      headers: { "content-type": "text/html" },
    })) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});
beforeEach(() => {
  originStatus = 200;
});

function events(): Array<Record<string, unknown>> {
  if (!existsSync(EVENTS)) return [];
  return readFileSync(EVENTS, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
}

test("under holder-of-key licensing an account read is served and recorded with no licence", async () => {
  const f = accountAuthority();
  const app = createApp(resolver, { licenceAuthority: f.authority });
  const res = await app.request("/essays/pop", { headers: AGENT });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), BODY);
  assert.equal(res.headers.get(LICENSE_HEADER), null, "no unbound licence when every licence must be bound");
  const all = events();
  const ev = all[all.length - 1]!;
  assert.equal(ev.id, GRANT);
  assert.equal(ev.settlementRef, "");
  assert.deepEqual(f.reports, [{ grantId: GRANT, outcome: "served", eventId: GRANT }]);
  assert.equal(res.headers.get(CRAWLER_CHARGED_HEADER), null);
  assert.equal(res.headers.get(PAYMENT_RESPONSE_HEADER), null);
  assert.equal(res.headers.get(PAYMENT_REQUIRED_HEADER), null);
});
