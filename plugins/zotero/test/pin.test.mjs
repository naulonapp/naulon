import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_PIN_CHARS, canonicalSentence, gradeOf, utf8, MAX_SENTENCE_CHARS, makePin, noteOf, pinOf, refusePin, refuseSentence, sha256Hex, workKeyOf } from "../content/pin.mjs";

const passage = "Flying insect biomass declined by 76% over 27 years in protected areas <and> \"reserves\" & more.";

test("a pin note round-trips text, hash, page and DOI", async () => {
  const pin = await makePin({ text: passage, page: "4", work: "doi:10.1371/journal.pone.0185809" });
  assert.equal(pin.sha256, await sha256Hex(passage));
  const back = pinOf(noteOf(pin, { title: "More than 75 percent decline" }));
  assert.deepEqual(back, pin);
});

test("the note a person reads shows the passage, the page and the work in plain words", async () => {
  const pin = await makePin({ text: passage, page: "iv", work: "doi:10.1/x", sentence: "Insects fell by three quarters." });
  const html = noteOf(pin, { title: "A paper" });
  assert.match(html, /<blockquote><p>Flying insect biomass declined by 76% over 27 years in protected areas &lt;and&gt; &quot;reserves&quot; &amp; more\.<\/p><\/blockquote>/);
  assert.match(html, /Page iv/);
  assert.match(html, /Insects fell by three quarters\./);
  assert.doesNotMatch(html, /<script/i);
});

test("a grade kept on the pin survives the round trip", async () => {
  const pin = await makePin({ text: passage, page: "4", work: "doi:10.1/x", sentence: "Insects fell by three quarters." });
  const graded = { ...pin, grade: { grade: "supports", why: "It says 76%.", quote: "declined by 76%", judge: "2026-11-29.3", at: "2026-11-30T08:00:00.000Z" } };
  assert.deepEqual(pinOf(noteOf(graded, { title: "t" })), graded);
});

test("a note the editor re-encoded still reads back", async () => {
  const pin = await makePin({ text: passage, page: "4", work: "doi:10.1/x" });
  const edited = noteOf(pin, { title: "t" }).replace(/&quot;/g, "&#34;").replace(/<pre>/, '<pre class="x">');
  assert.deepEqual(pinOf(edited), pin);
});

test("a note that is not a pin, or a pin whose words were altered, reads as nothing", async () => {
  assert.equal(pinOf("<p>My own note</p>"), null);
  assert.equal(pinOf("<pre>naulon-pin v1\n{not json</pre>"), null);
  const pin = await makePin({ text: passage, page: "4", work: "doi:10.1/x" });
  const forged = noteOf({ ...pin, text: `${passage} Not in the paper.` }, { title: "t" });
  assert.equal(pinOf(forged), null, "the hash no longer matches the words");
});

test("a selection over 1,200 characters is refused with a reason", () => {
  assert.equal(MAX_PIN_CHARS, 1200);
  assert.equal(refusePin("x".repeat(1201)), "too_long");
  assert.equal(refusePin("   "), "empty");
  assert.equal(refusePin("A short passage."), null);
});

test("a sentence is checked only between 12 and 500 characters, the check's own bounds", () => {
  assert.equal(MAX_SENTENCE_CHARS, 500);
  assert.equal(refuseSentence("Too short."), "too_short");
  assert.equal(refuseSentence("x".repeat(501)), "too_long");
  assert.equal(refuseSentence("Insects fell by three quarters."), null);
  assert.equal(refuseSentence("Did insects fall by three quarters?"), "question");
});

test("a sentence is kept as naulon reads it back from the sealed draft: one full stop at the end", () => {
  assert.equal(canonicalSentence("  Insects fell   by three quarters "), "Insects fell by three quarters.");
  assert.equal(canonicalSentence("Insects fell!!"), "Insects fell.");
  assert.equal(canonicalSentence("It fell (as \"measured\")."), "It fell (as \"measured\").");
  assert.equal(canonicalSentence("   "), "");
});

test("a pin keeps the passage's own words, spaces folded", async () => {
  const pin = await makePin({ text: "  declined   by\n76%  ", page: "", work: "doi:10.1/x" });
  assert.equal(pin.text, "declined by 76%");
  assert.equal(pin.page, null);
});

test("the work is read from the item's own identifiers, DOI first", () => {
  const item = (fields) => ({ field: (k) => fields[k] ?? "" });
  assert.equal(workKeyOf(item({ DOI: "10.1371/journal.pone.0185809" })), "doi:10.1371/journal.pone.0185809");
  assert.equal(workKeyOf(item({ DOI: "https://doi.org/10.1234/ABC" })), "doi:10.1234/ABC");
  assert.equal(workKeyOf(item({ extra: "tex.x: y\nDOI: 10.5555/z" })), "doi:10.5555/z");
  assert.equal(workKeyOf(item({ extra: "arXiv: 1706.03762" })), "arxiv:1706.03762");
  assert.equal(workKeyOf(item({ url: "https://arxiv.org/abs/1706.03762v5" })), "arxiv:1706.03762v5");
  assert.equal(workKeyOf(item({ extra: "PMID: 12345678" })), "pmid:12345678");
  assert.equal(workKeyOf(item({ extra: "PMCID: PMC1234567" })), "pmcid:PMC1234567");
  assert.equal(workKeyOf(item({ url: "https://doi.org/10.9999/q" })), "doi:10.9999/q");
  assert.equal(workKeyOf(item({ title: "No identifier" })), null);
});

test("the hash is SHA-256 over UTF-8, the same as the server's, at every block boundary", async () => {
  const { createHash } = await import("node:crypto");
  for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    for (const s of ["a".repeat(n), "é→漢字🙂".repeat(Math.ceil(n / 4))]) {
      assert.equal(sha256Hex(s), createHash("sha256").update(s, "utf8").digest("hex"), `length ${s.length}`);
    }
  }
});

test("UTF-8 bytes match the platform encoder, lone surrogates included", () => {
  for (const s of ["", "abc", "é→漢字🙂", "a\ud800b", "\udfff"]) assert.deepEqual(utf8(s), new TextEncoder().encode(s), JSON.stringify(s));
});

test("a grade is kept as the verdict, its reason, its explanation, the paper's words and the judge's version", () => {
  const at = "2026-11-30T08:00:00.000Z";
  const wire = { grade: "supports", basis: "states", why: "It says 76%.", quote: { text: "declined by 76%", start: 3, end: 18, sha256: "x" }, judge: { version: "2026-11-29.3" }, flags: [], read: "full" };
  assert.deepEqual(gradeOf(wire, at), { grade: "supports", why: "It says 76%.", quote: "declined by 76%", judge: "2026-11-29.3", at });
  assert.deepEqual(gradeOf({ grade: "cannot_assess", reason: "unsettled" }, at), { grade: "cannot_assess", reason: "unsettled", at });
  assert.equal(gradeOf({ grade: 3 }, at), null);
  assert.equal(gradeOf(null, at), null);
});
