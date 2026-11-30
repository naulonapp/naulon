import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const LOCALES = ["en-US", "de", "es-ES", "fr-FR", "ja-JP"];
const read = (p) => readFileSync(new URL(p, root), "utf8");

/** Each message id with its attribute names and the variables it uses. */
function parse(ftl) {
  const out = new Map();
  let current = null;
  for (const line of ftl.split("\n")) {
    const id = /^([a-z][a-zA-Z0-9_-]*)\s*=/.exec(line);
    if (id) {
      current = { attrs: new Set(), vars: new Set() };
      out.set(id[1], current);
    } else if (/^\s*$|^#/.test(line)) {
      if (/^#/.test(line)) current = null;
      continue;
    }
    if (!current) continue;
    const attr = /^\s+\.([a-z]+)\s*=/.exec(line);
    if (attr) current.attrs.add(attr[1]);
    for (const v of line.matchAll(/\{\s*\$([a-zA-Z]+)/g)) current.vars.add(v[1]);
  }
  return out;
}

const files = Object.fromEntries(LOCALES.map((l) => [l, parse(read(`locale/${l}/naulon-zotero.ftl`))]));

test("the plugin ships the five languages naulon ships, and nothing else", () => {
  assert.deepEqual(readdirSync(new URL("locale/", root)).sort(), [...LOCALES].sort());
});

test("every language has every message, with the same attributes and variables as English", () => {
  const en = files["en-US"];
  for (const l of LOCALES.slice(1)) {
    assert.deepEqual([...files[l].keys()].sort(), [...en.keys()].sort(), `${l}: message ids`);
    for (const [id, m] of en) {
      assert.deepEqual([...files[l].get(id).attrs].sort(), [...m.attrs].sort(), `${l} ${id}: attributes`);
      assert.deepEqual([...files[l].get(id).vars].sort(), [...m.vars].sort(), `${l} ${id}: variables`);
    }
  }
});

test("every string the code asks for exists, including each one built from a value", () => {
  const code = ["content/plugin.mjs", "content/prefs.js", "content/prefs.xhtml"].map(read).join("\n");
  const asked = new Set();
  for (const m of code.matchAll(/(?:l10n: \[|say\(statusEl, |setAttributes\([^,]+, |data-l10n-id=|l10nID: |^\s+)"(naulon-[a-z0-9_-]+)"/gm)) asked.add(m[1]);
  for (const m of code.matchAll(/"(naulon-[a-z0-9_-]+)"/g)) if (files["en-US"].has(m[1])) asked.add(m[1]);
  for (const g of ["supports", "partly", "does_not_support", "contradicts", "cannot_assess", "unsettled"]) asked.add(`naulon-grade-${g}`);
  for (const s of ["supports", "partly", "does-not-support", "contradicts"]) asked.add(`naulon-says-${s}`);
  for (const r of /const REASONS = new Set\(\[([^\]]+)\]/.exec(code)[1].match(/[a-z_]+/g)) asked.add(`naulon-reason-${r.replace(/_/g, "-")}`);
  for (const r of ["reconnect", "allow-checks", "allow-drafts", "no-credits", "rate-limited", "busy", "unavailable", "offline", "not-offered", "invalid", "too-large"]) asked.add(`naulon-refused-${r}`);
  for (const r of ["allow-checks", "allow-drafts", "no-credits"]) asked.add(`naulon-refused-${r}-link`);
  for (const r of ["too-short", "too-long", "question"]) asked.add(`naulon-sentence-${r}`);
  const missing = [...asked].filter((id) => !files["en-US"].has(id));
  assert.deepEqual(missing, []);
});

test("no language uses an em dash", () => {
  for (const l of LOCALES) assert.doesNotMatch(read(`locale/${l}/naulon-zotero.ftl`), /\u2014/, l);
});
