# Contributing

Thanks for helping build the citation toll. This is a small TypeScript monorepo.

## Setup

```bash
make install      # Node >= 22
cp .env.example .env
make demo         # confirm the whole loop runs offline
```

No build step: everything runs from TypeScript via `tsx`.

## Day to day

```bash
make dev          # tollgate :8402 + dashboard :8403, together
make wayfarer TOPIC="payment and passage"
make test         # unit tests
make lint         # typecheck the whole workspace
```

## Where things live

```
packages/shared        types, config, attribution math, event store
packages/tollgate      x402 reverse proxy (the gate)
packages/wayfarer      the paying research agent
packages/attribution   batched settlement to authors
packages/dashboard     live earnings view
examples/meridian   reference publisher adapter, copy this to add your own
plugins/naulon         the WordPress plugin (PHP, not part of the Node workspace)
plugins/zotero         the Zotero plugin (plain ES modules, tested by `make test`)
```

## Common changes

- **Add a publisher** → implement `CreditsResolver` (`@naulon/shared`); copy
  `examples/meridian`. Point `ORIGIN_URL` + a credits source at your site.
- **Add a payment rail** → implement `Settlement` (attribution) or `Buyer`
  (wayfarer); keep the `mock` path working.
- **Persist events elsewhere** → implement `EventSink` (`@naulon/shared`).

## The Zotero plugin

`plugins/zotero` runs inside Zotero 8 to 10. Its rules live in `content/*.mjs` modules that import
nothing from Zotero and are tested by `make test`; `content/plugin.mjs` is the only file that touches
Zotero's API, so a change there is proven by loading the plugin into Zotero (its README says how).
Each `v<semver>` release attaches `naulon-zotero.xpi` and `zotero-updates.json`, built by
`scripts/zotero-xpi.mjs`; bump `version` in `plugins/zotero/manifest.json` when the plugin changes.

## The WordPress plugin

`plugins/naulon` is PHP and `make test` cannot see it. It has two suites, and both
run in CI on every push.

```bash
cd plugins/naulon
composer install
composer test                     # unit: the decision functions, no WordPress, instant

bin/install-wp-tests.sh           # once: fetches WordPress + the PHPUnit test library
WP_TESTS_DIR=/tmp/naulon-wordpress-tests-lib composer run test:integration
```

The installer needs a MySQL it can reach, so pass `[db-name] [db-user] [db-pass]
[db-host]` if yours is not `wordpress_test root root 127.0.0.1`, and set
`SKIP_DB_CREATE=1` when the database already exists. It points the test WordPress at
this working tree rather than a copy, so the integration suite runs the files you
just edited.

The integration suite is where anything that only means something against a real
database is proven, such as deleting the plugin keeping the publisher's wallets and
earnings. Do not move a test out of it to make it faster.

Sites install the plugin from the [Plugin Directory](https://wordpress.org/plugins/naulon/),
which `.github/workflows/wordpress-org.yml` publishes to over SVN:

- A new version ships with a release tag. Bump the version in `naulon.php`, both the
  header and the constant, and `Stable tag:` in `readme.txt` together, with a changelog
  entry and an Upgrade Notice (`VersionTest` holds all of that). The tag's release job commits the same `naulon.zip` it
  attaches to the GitHub Release. A version already in the directory is never rewritten.
- `readme.txt` and `.wordpress-org/` go live when they merge to `main`, because the
  directory renders the readme inside the published version. Merge a readme change only
  when it is true of the version sites are running.

`npx @wordpress/env start` still works if you want a browsable site, but its teardown
has twice emptied the bind-mounted plugin directory, so commit before you run it.

## Releasing

Two tag series publish from this repository, each to its own registry:

- `v<semver>` ships the npm packages and the WordPress plugin.
- `python-v<semver>` ships `naulon` to PyPI, and nothing else.

`make release-status` lists every unit that changed since its series' last tag. When both series
are behind, release both: bump each changed unit (an npm package's `package.json` and the internal
ranges that point at it, the plugin's three version sites, or `pyproject.toml` with
`naulon.__version__`), add a `## <tag>` section to `CHANGELOG.md` for each tag, merge, then push
both tags. `scripts/release.mjs check <tag>` is the guard the release job runs before publishing;
run it locally on a tag before you push it.

## Conventions

- **Money is integer micro-USDC** in any split or settlement math, never a float
  (the wire shapes are in [`docs/settlement-notifications.md`](./docs/settlement-notifications.md)).
- **Config is zod-validated and fails loud** at boot, so a new env var gets a sane
  default and an `.env.example` line.
- **TypeScript strict**; relative imports keep the `.ts` extension (NodeNext + tsx).
  Narrow `unknown` instead of reaching for `any`.

## Documentation is part of the change

A PR that changes something meaningful updates the docs in the **same PR**. A
reviewer should reject a significant change that leaves the docs behind.

- **Changed an integrator-facing surface**, meaning the 402 flow, the credits contract,
  an env var or a deploy step: update `README.md`, `docs/`, or `DEPLOY.md`. Keep
  that prose human and technical.
- **Changed a package's exported surface**, meaning a new resolver, a route or a settlement
  shape: call it out in the PR description and update the affected `docs/` page
  (or add one for a brand-new surface).

"Meaningful" is roughly: anything you'd mention in the PR description. A typo or a
one-line internal rename doesn't need a doc edit; a new endpoint, a changed
contract, or a new behavior does.

## Commits

`make install` points `core.hooksPath` at `.githooks`, so the rules below are checked when you
commit rather than argued about in review. If you cloned before that existed, run `make hooks`.

A subject completes the sentence "applied, this commit will ...". It labels a change; it does
not headline a discovery.

```
feat(enforce): serve /license.xml from the middleware
fix(tollgate): resolve the publisher from Host
docs(settlement): document the webhook retry window
```

- **Conventional Commits.** `type(scope): summary`, from feat, fix, docs, chore, refactor,
  test, perf, build, ci, style, revert, release.
- **72 characters, subject included.** One that needs more is usually two commits, or a
  detail that belongs in the body.
- **Imperative summary.** `resolve the publisher from Host`, not `the gate answered any Host`.
  A summary opening with the, a, this, we or I is describing what somebody learned rather than
  what the commit does.
- **The body explains why.** The diff already says what. Wrap it at 72. State the cause as a
  plain fact; how you found it is not part of the record.
- **No trailers a tool appended.** `Co-Authored-By` is for a person who wrote the code with you.

A PR title becomes the commit subject when the branch is squashed, so the same rules apply to it.

## Writing

Documentation is read by people deciding whether to adopt this, and by then it is the only thing
they have seen. Write like the engineer who built it explaining it to another engineer.

- **No em dashes.** A full stop, a comma or a colon does the job. The clause after an em dash is
  usually an appositive restating the clause before it, so deleting it is nearly always the fix.
- **Cut rather than soften.** Shorter is the goal, not gentler.
- **Direct second person, real values in examples.** No marketing, no filler opener, no
  emoji-bulleted lists.
- **One ask per message**, in an issue or a review comment. The recipient needs the outcome, not
  the mechanism, unless they asked for the mechanism.

`packages/shared/src/published-prose-voice.test.ts` checks the mechanical half of this across
every published file, and `.githooks/pre-commit` checks whatever you staged. Tone stays a review
judgment, which is why the guide says more than the test can.

## Pull requests

- `make lint && make test` pass (zero new type errors). `.githooks/pre-push` runs both for you.
- No secrets. `.env` is gitignored; commit `.env.example` updates instead.
- Keep components decoupled: talk through `@naulon/shared` and HTTP, not by importing a sibling
  package's internals.
- If you change a convention, update this guide in the same PR.

## Security

Never pool or custody USDC; settlement is buyer → author. Report anything that
could leak a key or break the humans-read-free invariant before merging.
