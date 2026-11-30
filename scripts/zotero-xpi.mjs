#!/usr/bin/env node
// Builds the Zotero plugin: `naulon-zotero.xpi` and `zotero-updates.json`, the manifest Zotero reads at
// the plugin's `update_url` to find a newer version. Both are attached to the GitHub Release of `--tag`;
// `update_url` names `releases/latest/download/zotero-updates.json`, so the asset names never change.
//
//   node scripts/zotero-xpi.mjs --tag v0.17.0 --out _release
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const REPO = "naulonapp/naulon";
const SHIPPED = ["manifest.json", "bootstrap.js", "content", "locale"];

export function build({ root, tag, out }) {
  const src = join(root, "plugins/zotero");
  const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));
  const { id, strict_min_version: min, strict_max_version: max } = manifest.applications.zotero;
  const stage = mkdtempSync(join(tmpdir(), "naulon-zotero-"));
  try {
    for (const p of SHIPPED) cpSync(join(src, p), join(stage, p), { recursive: true });
    mkdirSync(out, { recursive: true });
    const xpi = resolve(out, "naulon-zotero.xpi");
    rmSync(xpi, { force: true });
    // -X drops extra file attributes, so the same tree zips to the same bytes.
    execFileSync("zip", ["-qrX", xpi, ...SHIPPED], { cwd: stage });
    const hash = createHash("sha256").update(readFileSync(xpi)).digest("hex");
    const updates = {
      addons: {
        [id]: {
          updates: [{
            version: manifest.version,
            update_link: `https://github.com/${REPO}/releases/download/${tag}/naulon-zotero.xpi`,
            update_hash: `sha256:${hash}`,
            applications: { zotero: { strict_min_version: min, strict_max_version: max } },
          }],
        },
      },
    };
    writeFileSync(resolve(out, "zotero-updates.json"), `${JSON.stringify(updates, null, 2)}\n`);
    return { xpi, version: manifest.version, hash };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const tag = arg("tag");
  if (!tag || !/^v\d+\.\d+\.\d+/.test(tag)) {
    console.error("usage: node scripts/zotero-xpi.mjs --tag v<semver> [--out dir]");
    process.exit(2);
  }
  const r = build({ root: resolve(import.meta.dirname, ".."), tag, out: resolve(arg("out") ?? "_release") });
  console.log(`naulon-zotero.xpi ${r.version} sha256:${r.hash}`);
}
