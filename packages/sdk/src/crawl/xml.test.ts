import { test } from "node:test";
import assert from "node:assert/strict";
import { parseXml, toArray, textOf } from "./xml.ts";

test("toArray normalizes one child, many children, and absence", () => {
  assert.deepEqual(toArray(undefined), []);
  assert.deepEqual(toArray(null), []);
  assert.deepEqual(toArray("a"), ["a"]);
  assert.deepEqual(toArray(["a", "b"]), ["a", "b"]);
});

test("textOf reads a bare string, mixed-content #text, and CDATA", () => {
  assert.equal(textOf("hello"), "hello");
  assert.equal(textOf({ "#text": "mixed" }), "mixed");
  assert.equal(textOf({ __cdata: "cdata body" }), "cdata body");
  assert.equal(textOf(42), "");
  assert.equal(textOf(undefined), "");
});

test("parseXml keeps tag values as strings (a numeric-looking slug stays a string)", () => {
  const doc = parseXml("<root><guid>2026</guid></root>");
  const root = doc["root"] as Record<string, unknown>;
  assert.equal(root["guid"], "2026");
  assert.equal(typeof root["guid"], "string");
});

test("parseXml reads a feed with thousands of escaped characters", () => {
  const items = "<item><title>Q&amp;A: &lt;b&gt;</title></item>".repeat(2000);
  const doc = parseXml(`<rss><channel>${items}</channel></rss>`);
  const channel = (doc["rss"] as Record<string, unknown>)["channel"] as Record<string, unknown>;
  const read = toArray(channel["item"] as Record<string, unknown>[]);
  assert.equal(read.length, 2000);
  assert.equal(textOf(read[1999]!["title"]), "Q&A: <b>");
});

test("parseXml refuses a document whose own entities expand without bound", () => {
  const entity = `<!DOCTYPE r [<!ENTITY a "${"x".repeat(5000)}">]>`;
  assert.throws(() => parseXml(`${entity}<r>${"<t>&a;</t>".repeat(1000)}</r>`), /limit exceeded/);
  assert.throws(() => parseXml('<!DOCTYPE r [<!ENTITY a SYSTEM "file:///etc/passwd">]><r>&a;</r>'), /External entities/);
});

test("parseXml surfaces attributes under @_ (Atom link href is reachable)", () => {
  const doc = parseXml(`<feed><entry><link rel="alternate" href="https://x/essays/a"/></entry></feed>`);
  const entry = ((doc["feed"] as Record<string, unknown>)["entry"]) as Record<string, unknown>;
  const link = entry["link"] as Record<string, unknown>;
  assert.equal(link["@_href"], "https://x/essays/a");
});
