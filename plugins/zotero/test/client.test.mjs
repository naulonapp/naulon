import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECK_PATH, SEAL_PATH, check, seal } from "../content/client.mjs";
import { claimsOf, documentIdOf, entryOf, lockBodyOf, lockNoteOf, lockOf } from "../content/manuscript.mjs";

const API = "https://gate.naulon.app";

function session(answers, { access = "nln_oat_1", renewed = "nln_oat_2" } = {}) {
  const sent = [];
  let renews = 0;
  const fetch = async (url, init) => {
    sent.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    const [status, body, headers = {}] = next;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  };
  return {
    s: { fetch, api: API, access: async () => access, renew: async () => { renews++; return renewed; } },
    sent,
    renews: () => renews,
  };
}

const ASK = { work: "doi:10.1371/journal.pone.0185809", sentence: "Insect biomass fell by three quarters.", pin: "declined by 76%" };

test("a check posts the work, the sentence and the pin with the bearer token, and returns the grade", async () => {
  const { s, sent } = session([[200, { grade: { grade: "supports", why: "It says 76%." } }]]);
  assert.deepEqual(await check(s, ASK), { ok: true, grade: { grade: "supports", why: "It says 76%." } });
  assert.equal(sent[0].url, `${API}${CHECK_PATH}`);
  assert.equal(sent[0].auth, "Bearer nln_oat_1");
  assert.deepEqual(sent[0].body, ASK);
});

test("an expired token is renewed once and the request sent again; a second refusal asks to reconnect", async () => {
  const a = session([[401, { error: "invalid_token" }], [200, { grade: { grade: "partly" } }]]);
  assert.equal((await check(a.s, ASK)).ok, true);
  assert.equal(a.sent[1].auth, "Bearer nln_oat_2");
  assert.equal(a.renews(), 1);
  const b = session([[401, {}], [401, {}]]);
  assert.deepEqual(await check(b.s, ASK), { ok: false, reason: "reconnect" });
  const c = session([], { access: null });
  assert.deepEqual(await check(c.s, ASK), { ok: false, reason: "reconnect" });
  assert.equal(c.sent.length, 0, "nothing is sent without a token");
});

test("each refusal is named for what the person can do about it", async () => {
  const cases = [
    [[403, {}, { "www-authenticate": 'Bearer error="insufficient_scope", scope="research:spend"' }], { ok: false, reason: "allow_checks" }],
    [[402, { error: "credits_exhausted" }], { ok: false, reason: "no_credits" }],
    [[429, { error: "rate_limited", retryAfterSec: 120 }, { "retry-after": "120" }], { ok: false, reason: "rate_limited", retryAfterSec: 120 }],
    [[503, { error: "busy" }, { "retry-after": "60" }], { ok: false, reason: "busy", retryAfterSec: 60 }],
    [[502, { error: "check_failed" }], { ok: false, reason: "unavailable" }],
    [[404, { error: "not_found" }], { ok: false, reason: "not_offered" }],
    [[400, { error: "invalid_request" }], { ok: false, reason: "invalid" }],
    [[413, { error: "too_large" }], { ok: false, reason: "too_large" }],
  ];
  for (const [answer, want] of cases) {
    const { s } = session([answer]);
    assert.deepEqual(await check(s, ASK), want, `status ${answer[0]}`);
  }
  const { s } = session([new TypeError("network down")]);
  assert.deepEqual(await check(s, ASK), { ok: false, reason: "offline" });
  const renewing = session([]);
  renewing.s.access = async () => { throw new TypeError("network down"); };
  assert.deepEqual(await check(renewing.s, ASK), { ok: false, reason: "offline" }, "a renewal that cannot reach naulon is offline, not signed out");
});

test("a seal posts the document and its claims, and returns the lockfile's hash and the draft", async () => {
  const { s, sent } = session([[200, { hash: "ab".repeat(32), lockfile: { claims: [] }, draft: { id: "d1", url: "https://naulon.app/o/me/research/manuscripts/d1" } }]]);
  const doc = { document: "zotero:1/ABCD1234", title: "Pins", body: "x", claims: [] };
  assert.deepEqual(await seal(s, doc), { ok: true, hash: "ab".repeat(32), draft: { id: "d1", url: "https://naulon.app/o/me/research/manuscripts/d1" } });
  assert.equal(sent[0].url, `${API}${SEAL_PATH}`);
  assert.deepEqual(sent[0].body, doc);
  const scope = session([[403, {}, { "www-authenticate": 'Bearer error="insufficient_scope", scope="account:write"' }]]);
  assert.deepEqual(await seal(scope.s, doc), { ok: false, reason: "allow_drafts" }, "a seal without draft access asks to connect again, not to allow checks");
  const busy = session([[409, { error: "draft_busy" }, { "retry-after": "5" }]]);
  assert.deepEqual(await seal(busy.s, doc), { ok: false, reason: "busy", retryAfterSec: 5 });
  const review = session([[202, { status: "in_review", changes: 2, draft: { id: "d1", url: "u" } }]]);
  assert.deepEqual(await seal(review.s, doc), { ok: false, reason: "in_review", changes: 2, draft: { id: "d1", url: "u" } });
});

const pins = [
  { work: "doi:10.1371/journal.pone.0185809", page: "4", text: "declined by 76%", sentence: "Insect biomass fell by three quarters." },
  { work: "doi:10.1371/journal.pone.0185809", page: "6", text: "the decline was evident regardless of habitat type", sentence: "The loss held in every habitat" },
  { work: "doi:10.1371/journal.pone.0185809", page: "7", text: "a passage with no sentence yet" },
];

test("the sealed document cites the paper once per pinned sentence, as a pasted manuscript is written", () => {
  const entry = entryOf({ creators: [{ lastName: "Hallmann", firstName: "Caspar A." }, { lastName: "Sorg" }], title: "More than 75 percent decline over 27 years in total flying insect biomass", venue: "PLoS ONE", year: "2017", work: pins[0].work });
  assert.equal(entry, "Hallmann et al. More than 75 percent decline over 27 years in total flying insect biomass. PLoS ONE. 2017. doi:10.1371/journal.pone.0185809");
  assert.equal(
    lockBodyOf(pins, entry),
    `Insect biomass fell by three quarters [1].\n\nThe loss held in every habitat [1].\n\n## References\n\n1. ${entry}\n`,
  );
  assert.deepEqual(claimsOf(pins), [
    { sentence: "Insect biomass fell by three quarters.", work: pins[0].work, pin: "declined by 76%" },
    { sentence: "The loss held in every habitat.", work: pins[0].work, pin: "the decline was evident regardless of habitat type" },
  ]);
});

test("an entry with one author, no venue or no year leaves those parts out", () => {
  assert.equal(entryOf({ creators: [{ name: "WHO" }], title: "Report.", work: "doi:10.1234/x" }), "WHO. Report. doi:10.1234/x");
  assert.equal(entryOf({ creators: [], title: "", work: "arxiv:1706.03762" }), "arxiv:1706.03762");
});

test("the document id is the item's library and key, so the same item always finds the same draft", () => {
  assert.equal(documentIdOf({ libraryID: 1, key: "ABCD1234" }), "zotero:1/ABCD1234");
});

test("the item's last seal is kept as a note that reads back, and only from its own block", () => {
  const rec = { hash: "ab".repeat(32), url: "https://naulon.app/o/me/research/manuscripts/d1", at: "2026-11-30T08:00:00.000Z", sentences: 2 };
  const html = lockNoteOf(rec, { heading: "Sealed in naulon", open: "Open the lockfile" });
  assert.match(html, /href="https:\/\/naulon\.app\/o\/me\/research\/manuscripts\/d1"/);
  const naulon = "https://naulon.app";
  assert.deepEqual(lockOf(html, naulon), rec);
  assert.equal(lockOf("<p>x</p>", naulon), null);
  assert.equal(lockOf(lockNoteOf({ ...rec, url: "javascript:alert(1)" }, {}), naulon), null, "only an https address is a lockfile's");
  // A note can arrive by sync from a shared library, so its link is shown only when it is on the naulon this Zotero uses.
  assert.equal(lockOf(lockNoteOf({ ...rec, url: "https://evil.example/o/me/research/manuscripts/d1" }, {}), naulon), null);
  assert.equal(lockOf(lockNoteOf({ ...rec, url: "https://naulon.app.evil.example/x" }, {}), naulon), null);
  assert.equal(lockOf(html, "https://staging.example"), null);
  const local = { ...rec, url: "http://localhost:11000/o/me/research/manuscripts/d1" };
  assert.deepEqual(lockOf(lockNoteOf(local, {}), "http://localhost:11000"), local, "a local naulon serves http on this computer");
  assert.equal(lockOf(lockNoteOf({ ...rec, url: "http://naulon.app/x" }, {}), "http://naulon.app"), null, "plain http elsewhere is refused");
});
