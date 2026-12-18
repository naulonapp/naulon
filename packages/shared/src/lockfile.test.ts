import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canonicalJson, LOCKFILE_FORMATS, lockfileAddress, sealLockfile, verifyLockfile, type Lockfile } from "./lockfile.ts";

const EXAMPLE = JSON.parse(readFileSync(new URL("../../../examples/lockfile/lockfile.json", import.meta.url), "utf8")) as Lockfile;
const SCHEMA = JSON.parse(readFileSync(new URL("../lockfile.schema.json", import.meta.url), "utf8")) as {
  properties: { format: { enum: string[] } };
  $defs: Record<string, { required: string[]; properties: Record<string, unknown> }>;
};
/** The example's address as `docs/lockfile.md` prints it: a second implementation checks itself against this. */
const ADDRESS = "5b96ac877c2c066d977bb1bc4476344e77a6e2bc7d51460a24e64e2ad946eaab";
const DOC = readFileSync(new URL("../../../docs/lockfile.md", import.meta.url), "utf8");
const copy = (): Lockfile => JSON.parse(JSON.stringify(EXAMPLE)) as Lockfile;

test("canonical JSON sorts every object's keys and writes no whitespace", () => {
  assert.equal(canonicalJson({ b: [2, { d: 1, c: null }], a: "é" }), '{"a":"é","b":[2,{"c":null,"d":1}]}');
  assert.equal(canonicalJson(undefined), "null");
});

test("the example's address is the one the spec prints, by WebCrypto and by an independent SHA-256", async () => {
  assert.equal(await lockfileAddress(EXAMPLE), ADDRESS);
  assert.equal(createHash("sha256").update(canonicalJson(sealLockfile(EXAMPLE)), "utf8").digest("hex"), ADDRESS);
  assert.ok(DOC.includes(ADDRESS), "docs/lockfile.md prints the example's address");
});

test("a verified lockfile checks its address, each shown passage and each quote inside one", async () => {
  const v = await verifyLockfile(ADDRESS, EXAMPLE);
  assert.equal(v.ok, true);
  assert.deepEqual(v.passages, [true, null], "the withheld passage cannot be checked, and is not failed");
  assert.deepEqual(v.quotes, [true, null]);
});

test("a downloaded file names its own address, which never counts towards it, and a wrong one fails", async () => {
  const file = { ...copy(), hash: ADDRESS };
  assert.equal(await lockfileAddress(file), ADDRESS);
  const v = await verifyLockfile(file.hash, file);
  assert.deepEqual([v.ok, v.named], [true, true]);
  assert.equal((await verifyLockfile(ADDRESS, EXAMPLE)).named, null, "a file naming no address is not failed for it");
  const wrong = await verifyLockfile(ADDRESS, { ...copy(), hash: "0".repeat(64) });
  assert.deepEqual([wrong.address.ok, wrong.named, wrong.ok], [true, false, false]);
});

test("words shown with no hash fail rather than reading as withheld", async () => {
  const l = copy();
  l.claims[0]!.passage!.sha256 = null;
  const v = await verifyLockfile(await lockfileAddress(l), l);
  assert.deepEqual([v.passages[0], v.ok], [false, false]);
  l.claims[0]!.passage!.text = "";
  assert.equal((await verifyLockfile(await lockfileAddress(l), l)).passages[0], null, "empty words are withheld words");
});

test("withholding a passage's words leaves the address as it was", async () => {
  const l = copy();
  l.claims[0]!.passage!.text = null;
  assert.equal(await lockfileAddress(l), ADDRESS);
  delete (l.claims[0]!.passage as { text?: unknown }).text;
  assert.equal(await lockfileAddress(l), ADDRESS);
});

test("a changed sentence, grade or passage hash moves the address; changed words fail their passage", async () => {
  for (const change of [
    (l: Lockfile) => { l.claims[0]!.sentence += " "; },
    (l: Lockfile) => { l.claims[1]!.grade = "supports"; },
    (l: Lockfile) => { l.claims[0]!.passage!.sha256 = "0".repeat(64); },
  ]) {
    const l = copy();
    change(l);
    assert.equal((await verifyLockfile(ADDRESS, l)).address.ok, false);
  }
  const l = copy();
  l.claims[0]!.passage!.text = l.claims[0]!.passage!.text!.replace("beta", "gamma");
  const v = await verifyLockfile(ADDRESS, l);
  assert.equal(v.address.ok, true, "the words are not in the address");
  assert.equal(v.passages[0], false);
  assert.equal(v.ok, false);
});

test("a quote whose offsets leave its passage fails rather than being skipped", async () => {
  const l = copy();
  l.claims[0]!.passage!.quote!.inText = { start: 5, end: 10_000 };
  const v = await verifyLockfile(await lockfileAddress(l), l);
  assert.equal(v.quotes[0], false);
  assert.equal(v.ok, false);
});

test("an unknown format is refused even when its address recomputes", async () => {
  const l = copy();
  (l as { format: string }).format = "naulon-lockfile/9";
  const v = await verifyLockfile(await lockfileAddress(l), l);
  assert.equal(v.address.ok, true);
  assert.equal(v.format, false);
  assert.equal(v.ok, false);
});

test("the schema names the formats this package reads, and the example uses only fields the schema allows", () => {
  assert.deepEqual(SCHEMA.properties.format.enum, [...LOCKFILE_FORMATS]);
  const allowed = (def: string, o: object) => {
    const d = SCHEMA.$defs[def]!;
    for (const k of d.required) assert.ok(k in o, `${def} needs ${k}`);
    for (const k of Object.keys(o)) assert.ok(k in d.properties, `${def} has no ${k}`);
  };
  for (const c of EXAMPLE.claims) {
    allowed("claim", c);
    if (c.passage) allowed("passage", c.passage);
    if (c.passage?.quote) allowed("quote", c.passage.quote);
    if (c.text) allowed("text", c.text);
  }
});
