import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "./zotero-xpi.mjs";

const root = resolve(import.meta.dirname, "..");

test("the .xpi holds the plugin at its root, without its tests, and the update manifest points at it by hash", () => {
  const out = mkdtempSync(join(tmpdir(), "zotero-xpi-test-"));
  try {
    const { xpi, version } = build({ root, tag: "v9.9.9", out });
    const listing = execFileSync("unzip", ["-Z1", xpi], { encoding: "utf8" }).split("\n").filter(Boolean);
    for (const f of ["manifest.json", "bootstrap.js", "content/plugin.mjs", "content/pin.mjs", "locale/en-US/naulon-zotero.ftl", "locale/ja-JP/naulon-zotero.ftl"]) {
      assert.ok(listing.includes(f), `${f} ships`);
    }
    assert.equal(listing.filter((f) => f.startsWith("test/") || f === "README.md").length, 0, "tests and README stay out");
    const updates = JSON.parse(readFileSync(join(out, "zotero-updates.json"), "utf8"));
    const u = updates.addons["zotero@naulon.app"].updates[0];
    assert.equal(u.version, version);
    assert.equal(u.update_link, "https://github.com/naulonapp/naulon/releases/download/v9.9.9/naulon-zotero.xpi");
    assert.equal(u.update_hash, `sha256:${createHash("sha256").update(readFileSync(xpi)).digest("hex")}`);
    const manifest = JSON.parse(readFileSync(join(root, "plugins/zotero/manifest.json"), "utf8"));
    assert.equal(manifest.applications.zotero.update_url, "https://github.com/naulonapp/naulon/releases/latest/download/zotero-updates.json");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
