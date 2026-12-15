/**
 * An `account` verdict: the licence authority has already charged the read to an account it keeps,
 * so the gate settles nothing on chain. It serves the read, records it at the authority's amount
 * with no settlement, mints the licence to the account, and reports `served`.
 *
 * Licensing is on in this process (it is off in `licence-authority.test.ts`), because the licence is
 * half of what an account read hands back.
 */
import assert from "node:assert/strict";
import { test, before, after, beforeEach } from "node:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "naulon-licence-account-"));
const EVENTS = join(dir, "events.jsonl");
process.env.EVENTS_PATH = EVENTS;
process.env.OBSERVATIONS_PATH = join(dir, "observations.jsonl");
process.env.OBSERVATIONS_BACKEND = "jsonl";
process.env.PAYMENT_MODE = "mock";
process.env.LICENSES_ENABLED = "true";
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
const claimsOf = (jws: string) =>
  JSON.parse(Buffer.from(jws.split(".")[1]!, "base64url").toString("utf8")) as {
    sub: string;
    jti: string;
    naulon: { amount: string; settlementRef: string; mandate?: unknown };
  };

test("an account verdict serves the read, records it unsettled at the authority's amount, and mints a licence", async () => {
  const f = accountAuthority();
  const app = createApp(resolver, { licenceAuthority: f.authority });
  const before = events().length;
  const res = await app.request("/essays/a", { headers: AGENT });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), BODY);

  const all = events();
  assert.equal(all.length, before + 1);
  const ev = all[all.length - 1]!;
  assert.equal(ev.id, GRANT, "the grant id names the row, so the authority can find it without decoding anything");
  assert.deepEqual(ev.mandate, MANDATE);
  assert.equal(ev.amount, AMOUNT_MICRO / 1_000_000);
  assert.equal(ev.settlementRef, "", "nothing settled on chain, so the row names no settlement");
  assert.equal(ev.chainId, undefined);
  assert.equal(ev.resource, `https://${HOST}/essays/a`);

  const jws = res.headers.get(LICENSE_HEADER);
  assert.ok(jws, "an account read hands back a licence");
  const claims = claimsOf(jws);
  assert.equal(claims.sub, SUBJECT, "the licence names the account, not a wallet");
  assert.equal(claims.jti, ev.id);
  assert.equal(claims.naulon.amount, String(AMOUNT_MICRO));
  assert.equal(claims.naulon.settlementRef, "");
  assert.deepEqual(claims.naulon.mandate, MANDATE);

  assert.deepEqual(f.reports, [{ grantId: GRANT, outcome: "served", eventId: GRANT, licenseJws: jws }]);
  assert.match(res.headers.get("x-naulon-verdict") ?? "", /on account/);
});

test("an account read the origin cannot serve reports unpaid and records nothing", async () => {
  originStatus = 404;
  const f = accountAuthority();
  const app = createApp(resolver, { licenceAuthority: f.authority });
  const before = events().length;
  const res = await app.request("/essays/b", { headers: AGENT });
  assert.equal(res.status, 404);
  assert.equal(events().length, before);
  assert.deepEqual(f.reports, [{ grantId: GRANT, outcome: "unpaid" }]);
});

test("an account verdict never sets crawler-charged or a payment response: nothing settled on chain", async () => {
  const f = accountAuthority();
  const app = createApp(resolver, { licenceAuthority: f.authority });
  const res = await app.request("/essays/c", { headers: AGENT });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get(CRAWLER_CHARGED_HEADER), null);
  assert.equal(res.headers.get(PAYMENT_RESPONSE_HEADER), null);
  assert.equal(res.headers.get(PAYMENT_REQUIRED_HEADER), null);
});
