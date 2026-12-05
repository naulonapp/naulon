import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

/**
 * Every PUBLISHED package must carry the metadata npm renders on its page.
 *
 * The npm page is the whole shopfront for four of these five packages — nobody arrives at
 * `@naulon/wayfarer-mcp` through this README. On 2026-08-28 all five were live with **no
 * `keywords` at all**, checked against the registry rather than the source, so npm search
 * returned nothing for `x402`, `usdc`, `paywall`, `ai-crawler` or `mcp` — the exact words
 * someone looking for this types. Four of the five had shipped that way for months, and the
 * only reason it surfaced is that a human went looking.
 *
 * `releaseRanges.test.ts` beside this file guards the graph a consumer INSTALLS. This one
 * guards what a consumer FINDS and reads before installing anything. Same failure mode in both:
 * silent, invisible in-tree, and only ever visible to someone outside.
 *
 * PRIVATE packages are exempt on purpose — `tollgate` ships as a Docker image, `dashboard` and
 * `attribution` are workspace-internal, and demanding a shopfront for something with no shop is
 * how a guard teaches people to add noise to satisfy it.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGES = join(HERE, "..", "..");

/** A README shorter than this is a stub — npm renders it as the whole page. */
const MIN_README_BYTES = 400;
/** Enough terms that a search can actually match one; fewer is decoration. */
const MIN_KEYWORDS = 3;

interface Pkg {
  name: string;
  version: string;
  private?: boolean;
  mcpName?: string;
  description?: string;
  keywords?: string[];
  license?: string;
  homepage?: string;
  bugs?: unknown;
  engines?: Record<string, string>;
  files?: string[];
  exports?: unknown;
  repository?: { type?: string; url?: string; directory?: string };
  dependencies?: Record<string, string>;
}

function published(): Array<{ pkg: Pkg; dir: string }> {
  const out: Array<{ pkg: Pkg; dir: string }> = [];
  for (const entry of readdirSync(PACKAGES)) {
    const manifest = join(PACKAGES, entry, "package.json");
    if (!existsSync(manifest)) continue;
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as Pkg;
    if (pkg.private) continue;
    out.push({ pkg, dir: entry });
  }
  return out;
}

const PUBLISHED = published();

test("there are published packages to check (this file must not pass vacuously)", () => {
  assert.ok(PUBLISHED.length >= 5, `expected the five published packages, found ${PUBLISHED.length}`);
});

for (const { pkg, dir } of PUBLISHED) {
  test(`${pkg.name} carries the metadata npm renders`, () => {
    const missing: string[] = [];

    if (!pkg.description || pkg.description.length < 30) missing.push("description (≥30 chars)");
    if (!Array.isArray(pkg.keywords) || pkg.keywords.length < MIN_KEYWORDS) {
      missing.push(`keywords (≥${MIN_KEYWORDS} — this is how npm search finds the package at all)`);
    }
    if (pkg.license !== "MIT") missing.push('license: "MIT"');
    if (!pkg.homepage) missing.push("homepage");
    if (!pkg.bugs) missing.push("bugs");
    if (!pkg.engines?.node) missing.push("engines.node");
    if (!Array.isArray(pkg.files) || pkg.files.length === 0) missing.push("files (or the tarball ships the repo)");
    if (!pkg.exports) missing.push("exports");
    if (!pkg.repository?.url) missing.push("repository.url");
    // `directory` is what gives npm the per-package source link in a monorepo; without it the
    // link lands on the repo root and a reader has to go hunting.
    if (!pkg.repository?.directory) missing.push("repository.directory");

    const readme = join(PACKAGES, dir, "README.md");
    if (!existsSync(readme)) missing.push("README.md");
    else if (statSync(readme).size < MIN_README_BYTES) {
      missing.push(`README.md ≥${MIN_README_BYTES} bytes (npm renders it as the entire page; it is ${statSync(readme).size})`);
    }

    assert.deepEqual(
      missing,
      [],
      `packages/${dir}/package.json is missing what npm shows a stranger:\n  - ${missing.join("\n  - ")}`,
    );
  });
}

test("@naulon/wayfarer-mcp names its MCP Registry listing", () => {
  // The registry accepts an npm package into a listing only when the PUBLISHED package.json
  // carries `mcpName` equal to the listing's name. Dropping or changing the field does not fail
  // here or on npm: it fails the next registry publish, in another repository.
  const mcp = PUBLISHED.find((p) => p.pkg.name === "@naulon/wayfarer-mcp");
  assert.ok(mcp, "@naulon/wayfarer-mcp is a published package");
  assert.equal(mcp.pkg.mcpName, "app.naulon/naulon");
});

test("the release workflow publishes every public package, each after the ones it depends on", () => {
  const workflow = readFileSync(join(PACKAGES, "..", ".github", "workflows", "release.yml"), "utf8");
  const line = /PUBLISHED_PACKAGES:\s*"([^"]+)"/.exec(workflow);
  assert.ok(line, "release.yml declares PUBLISHED_PACKAGES");
  const order = line[1]!.trim().split(/\s+/);
  const dirOf = (p: { dir: string }) => p.dir.split(/[\\/]/).pop()!;
  // A public package left off the list builds nowhere and publishes nowhere, while a sibling that
  // depends on it is published naming a version nobody can install.
  assert.deepEqual([...order].sort(), PUBLISHED.map(dirOf).sort());
  const byName = new Map(PUBLISHED.map((p) => [p.pkg.name, dirOf(p)]));
  for (const { pkg, dir } of PUBLISHED) {
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      const depDir = byName.get(dep);
      if (depDir === undefined) continue;
      assert.ok(order.indexOf(depDir) < order.indexOf(dirOf({ dir })), `${pkg.name} is published before ${dep}, which it depends on`);
    }
  }
});

test("the Dockerfile installs every workspace and builds the published packages in release order", () => {
  const dockerfile = readFileSync(join(PACKAGES, "..", "Dockerfile"), "utf8");
  // A workspace whose manifest is not copied before `npm ci` is never linked, so a package that
  // imports it fails to typecheck inside the image only. @naulon/extract went missing this way and
  // the ghcr image failed on every tag from v0.11.0 to v0.12.3 while every other check passed.
  const copied = [...dockerfile.matchAll(/^COPY packages\/([\w-]+)\/package\.json/gm)].map((m) => m[1]!);
  const workspaces = readdirSync(PACKAGES).filter((d) => existsSync(join(PACKAGES, d, "package.json")));
  assert.deepEqual([...copied].sort(), [...workspaces].sort(), "Dockerfile copies every workspace manifest");

  const built = [...dockerfile.matchAll(/npm run build -w @naulon\/([\w-]+)/g)].map((m) => m[1]!);
  const workflow = readFileSync(join(PACKAGES, "..", ".github", "workflows", "release.yml"), "utf8");
  const order = /PUBLISHED_PACKAGES:\s*"([^"]+)"/.exec(workflow)![1]!.trim().split(/\s+/);
  assert.deepEqual(built, order, "Dockerfile builds the published packages in release.yml's order");
});

test("the Dockerfile puts every file the services write on the /data volume", () => {
  const dockerfile = readFileSync(join(PACKAGES, "..", "Dockerfile"), "utf8");
  const config = readFileSync(join(PACKAGES, "shared", "src", "config.ts"), "utf8");
  // A key whose default sits under the repo root resolves, in the image, to a root-owned package
  // directory the `node` user cannot write. NAULON_DATA_DIR went missing this way and the gate
  // died on EACCES in the image smoke test on every tag from v0.17.0 to v0.19.1.
  const rooted = new Set([...config.matchAll(/^const (DEFAULT_\w+) = join\(REPO_ROOT, "data\//gm)].map((m) => m[1]!));
  const keys = [...config.matchAll(/^\s*(\w+): z\.string\(\)\.default\((DEFAULT_\w+)\)/gm)]
    .filter((m) => rooted.has(m[2]!))
    .map((m) => m[1]!);
  assert.ok(keys.length >= 7, `found only ${keys.length} data keys in config.ts; the pattern above no longer matches it`);
  const missing = keys.filter((k) => !new RegExp(`^\\s*(ENV\\s+)?${k}=/data/`, "m").test(dockerfile));
  assert.deepEqual(missing, [], "Dockerfile ENV names every data path under /data");
});
