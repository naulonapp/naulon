# Changelog

What changed in the published `@naulon/*` packages, per release tag.

A tag publishes only the packages whose version moved (the publish is idempotent), so
a section names the versions it actually shipped. Packages absent from a section did
not change. The WordPress plugin keeps its own changelog in
`plugins/naulon/readme.txt`: that is the one WordPress shows a publisher, and it is
written for them rather than for integrators.

The Zotero plugin shipped from here once, in v0.19.0. It now lives in
[naulonapp/naulon-zotero](https://github.com/naulonapp/naulon-zotero), with its own releases and
changelog.

`@naulon/tollgate`, `@naulon/dashboard` and `@naulon/attribution` are not on npm: the
gate ships as a Docker image, and the other two are workspace-internal.

Releases before v0.5.0 predate this file. Their contents are the git history between
tags and the auto-generated notes on each GitHub Release.

## Unreleased

## v0.20.1

Ships `@naulon/sdk` **0.8.1**, with `@naulon/shared` **0.9.3**, `@naulon/enforce` **0.13.1**,
`@naulon/wayfarer` **0.9.3** and `@naulon/wayfarer-mcp` **0.9.3** moved onto it, and a gate image with the
same fixes.

### Fixed
- `@naulon/sdk` reads a feed or sitemap with more than 1,000 escaped characters (`&amp;`, `&lt;`). The XML parser
  counted each one toward a limit meant for hostile documents and threw, so the crawl failed and none of
  that publisher's articles were found. A document whose own entities expand without bound is still
  refused.

### Security
- `@naulon/sdk` moves to `fast-xml-parser` 5.12.2, and the gate image to patched releases of `hono`,
  `ws`, `cross-spawn`, `css-what` and `domutils`.

## v0.20.0

Ships `@naulon/enforce` **0.13.0** and `@naulon/shared` **0.9.2**, with `@naulon/wayfarer` **0.9.2** and
`@naulon/wayfarer-mcp` **0.9.2** moved onto them.

### Fixed
- A site served by `next start` behind a proxy is tolled. Next builds a request's URL from the
  address it listens on, so the gate was asked to price `localhost:3000`, refused, and every page was
  read free. `@naulon/enforce` now works out the public address once, from the URL or the `Host`
  header, before it prices, settles, reports or answers a connect path. No setting is needed.
- Connect works where TLS ends at a proxy. The site's client document named `http://`, which no gate
  accepts. `naulonConnect({ site })` answers with the site's own address.
- A gate's answer that is not a quote, or a hook that throws, serves the page in every adapter. Under
  Next.js and in a fetch handler it was an error page.
- A directory `naulon connect` cannot write no longer stops the app from starting.
- A `credentialFor` that throws keeps the last credential it returned, so a database restart does not
  read a site's pages out free.

### Added
- `site` on `naulonSite`, `naulonMiddleware`, `serveRslDocument` and `serveX402Manifest`, and
  `NAULON_SITE`: the site's own address, for a proxy that ends TLS or replaces `Host`.
- `naulonSite({ credential: () => ... })` reads the credential from your database, so connecting or
  replacing it needs no restart and a move to another server does not lose it.
- `connect.check` tells a working key from a mistyped one, one for another site, and a gate that
  cannot be reached. `connect.disconnect` gives a credential back to its gate.
- `naulonSite` reads `NAULON_API_KEY` when `NAULON_KEY` is unset.
- `publicRequest`, for an app that needs the same address.

### Changed
- A refused lookup says what to repair: a key the gate does not accept, or a key for another host. A
  site with no credential says that nothing is tolled.

### Added to the evidence lockfile
- `@naulon/shared`: the evidence lockfile format, open under MIT. `LOCKFILE_FORMAT`, its types, `canonicalJson`,
  `sealLockfile`, `lockfileAddress` and `verifyLockfile`, which runs on WebCrypto in Node and in a browser. The JSON
  Schema ships as `@naulon/shared/lockfile.schema.json`, the spec is `docs/lockfile.md`, and
  `examples/lockfile/lockfile.json` is a test vector with its address. A downloaded file may name its own address as
  `hash`, which sealing removes, so `verifyLockfile(file.hash, file)` checks it as it is.

## python-v0.2.2

### Fixed
- Connect works where TLS ends at a proxy. The client document named `http://`, which no gate accepts;
  `Connect(site=...)` now answers with the site's own address.

## v0.19.2

Ships the gate image only. No npm package, the WordPress plugin or the Python package changed.

### Fixed
- The `ghcr.io/naulonapp/naulon` image boots again. Since v0.17.0 the gate kept its Connect state
  under a directory the container's `node` user cannot write, so it exited on `EACCES` and no image
  was published from v0.17.0 to v0.19.1. `latest` still pointed at an older gate. The image now sets
  `NAULON_DATA_DIR=/data/state`, on the volume with every other file the services write.

## v0.19.1

Ships `@naulon/shared` **0.9.1**, `@naulon/enforce` **0.12.2**, `@naulon/wayfarer` and `@naulon/wayfarer-mcp` **0.9.1**
(their dependency ranges only) and the WordPress plugin **0.9.1**. The gate image carries `@naulon/tollgate`. The
Python half is `python-v0.2.1`.

### Added
- A price rule can make a path free: `{ "pattern": "/news", "free": true }`. The most specific rule
  wins, so a priced `/news/analysis` inside it still charges. A free rule holds only while it also
  wins for the same page spelled with `%2F`, `;params`, another case or a trailing slash, so a
  priced page cannot be read free by spelling its address another way. `decide` answers a read
  under it as free with the new reason `rule`, the x402 manifest lists `freePatterns`, RSL prints a
  free block, and a quote's 204 carries `naulon-free-reason: rule`. The Python SDK and the
  WordPress plugin read that header and report the read as free by the rule.

### Removed
- The Zotero plugin moved to its own repository,
  [naulonapp/naulon-zotero](https://github.com/naulonapp/naulon-zotero), which releases it on its own
  version tags. A copy installed from v0.19.0 updates to it on its own: that release's
  `zotero-updates.json` now points at the plugin's 0.1.1 there.

## python-v0.2.1

Ships `naulon` **0.2.1** on PyPI, the Python half of v0.19.1.

### Added
- A quote that answers 204 with `naulon-free-reason: rule` is reported as free by the publisher's
  rule (`freeReason: "rule"`), and the client returns `FREE_BY_RULE` for it, cached like any other
  free answer.

## v0.19.0

Ships `@naulon/sdk` **0.8.0**, `@naulon/shared` **0.9.0**, `@naulon/wayfarer` **0.9.0**, `@naulon/wayfarer-mcp`
**0.9.0**, `@naulon/enforce` **0.12.1** (its dependency ranges only), and the first Zotero plugin, **0.1.0**, as
`naulon-zotero.xpi` on this release. The WordPress plugin did not change.

### Added (Zotero plugin)
- **Pin for naulon** in the PDF reader keeps the selected passage as a note under the paper, with its
  page and SHA-256. The item's naulon section checks the sentence you cite it for, shows the grade
  with the paper's own words, and seals the item's pinned sentences as a lockfile. Sign-in is OAuth
  with PKCE through Zotero's local server; a check spends one research credit once the person
  allows checks for the app in naulon.

### Changed
- `@naulon/wayfarer` depends on `@circle-fin/x402-batching` 4.0. Its Gateway buyer signs the
  batching version a 402 names: version 1 as before, and version 2, which adds the token address to
  the signed domain as `salt`. Circle accepts version 1 for USDC only. A naulon gate still quotes
  version 1.

### Added
- `decorateToolResults(server, decorate, { onError })` passes every `tools/call` result through a
  host's function before it is sent, the package's tools and the host's alike. It returns a new
  result or null to leave it. A decorator that throws costs the caller nothing: the result goes out
  unchanged and `onError` is told. Task handles and protocol errors pass through untouched.
- `paper.notice` joins the webhook event types. A host that serves paper text sends it when a paper
  a reader was served is later retracted, withdrawn, corrected or flagged with an expression of
  concern. `@naulon/sdk` exports `paperNoticeDataSchema` and `paperNoticeSchema` for the receiving
  side, and `KNOWN_WEBHOOK_EVENT_TYPES` names it. Each notice carries the text roots and sentence
  indexes the reader was served, the numbering their read receipt used, with when each version was first
  and last served (`served[].firstAt`, `lastAt`), and the paper's first three authors, author count,
  venue and year (`paper.authors`, `authorCount`, `venue`, `year`), so a person can match it to a
  reference they wrote. Those six fields are optional: a host may leave them out.
- `SITE_WEBHOOK_EVENT_TYPES` and `isSiteWebhookEventType` name the events a site's gate sends. An entry in
  `NAULON_WEBHOOK_ENDPOINTS` with no `events` takes those two, as before, and one that names `paper.notice` is
  refused at boot, since a site's gate never sends it.
- `buildServer({ instructions })` places a host's text at the head of the server instructions,
  followed by a blank line and the package's own instructions, whole. A host that mounts its own
  tools beside these uses it to name them first. It adds and never removes: the price and safety
  guidance always follows, and `priceOnly` still picks which set. Empty or whitespace-only text
  changes nothing, and text over `MAX_HOST_INSTRUCTIONS_CHARS` (1,200 characters after trimming)
  throws a `RangeError`.
- `orderTools(server, names)` states the order `tools/list` returns. The named tools come first in
  the order given and the rest keep registration order, including a tool the host registers after
  the call. A name with no tool is ignored, and `toolContractProblems` reports it when passed the
  same names as `order`. `tools/call` is unchanged.
- `surface.discoverEmptyNote` adds one sentence to the result of `naulon_discover` when the search
  found nothing, as `emptyNote`. A host with a second catalogue uses it to point there. A refused
  discovery keeps its own `note`. Unset, the result and the listing are unchanged, and text over
  `MAX_EMPTY_NOTE_CHARS` (300 characters after trimming) throws a `RangeError`.

## v0.18.0

Ships `@naulon/wayfarer-mcp` **0.8.0**. No other package changed.

### Added
- `toolContractProblems(tools, { prefix, instructions })` checks a `tools/list` result against the
  tool definition contract and returns one sentence per problem. It holds the name shape, the
  title, the description's length, a description on every argument, `outputSchema`, all four
  behaviour hints, a named sibling, and that no text names a tool the server does not list. A host
  that mounts its own tools beside these runs it over the listing its callers are sent.
- `toolNamer(listed)` names tools in a sentence and drops the ones a server does not list.
  `TOOL_NAMES` is every tool the full server lists.
- `surface.notes` adds one sentence to a tool's description, keyed by tool name. A host uses it to
  route a caller to a tool it mounts beside these, or to state a limit its transport applies.
- `naulon_discover` returns `match` on each candidate: `title`, `body` or `meaning`, and nothing
  when the source does not search. A title hit and a source that never searched both arrive with
  no flag set, and telling them apart took a rule written in the description. The server now
  applies it. `matchedInBody` and `matchedSemantic` are unchanged.

### Changed
- Every tool description follows one order: what the tool does and returns, when to call it and
  which sibling to call instead, its limits, then what an argument means beyond its schema.
  `naulon_discover` went from 1,351 characters to under 900.
- The five read-only tools state `idempotentHint`. Every tool now states all four hints.
- `naulon_appraise` describes `candidates[].slug` and `candidates[].title`.

### Fixed
- A server built with `surface.tools` named tools it did not list. `naulon_discover`'s `url` field
  told a caller to pass the address to `naulon_pay_and_read` on a price-only server, which has no
  such tool. Tool names in text now come from the listing, so a sentence names only what is there.

## v0.17.2

Ships `@naulon/wayfarer-mcp` **0.7.9**. No other package changed.

### Changed
- On a server built with `priceOnly`, `naulon_discover` describes itself as the browse step for a
  topic and no longer names `RSS_URL`, `PUBLISHER_URL` or `CATALOG_URL`. Those are settings of the
  stdio server, and a caller of a hosted price-only server has nothing to set. The stdio server's
  text is unchanged.

## v0.17.1

Ships `@naulon/wayfarer-mcp` **0.7.8**. No other package changed.

### Added
- `@naulon/wayfarer-mcp` carries `mcpName: "app.naulon/naulon"`, the name it is listed under in
  the MCP Registry (`registry.modelcontextprotocol.io`). The registry reads that field from the
  published package to confirm the listing and the package have one owner. No code changed.

## python-v0.2.0

Connect for `naulon` on PyPI, the Python half of v0.17.0. Needs a gate that serves
`/.well-known/naulon` (v0.17.0 or later); `gate.naulon.app` does.

### Added
- `naulon.connect.Connect`: a site gets its credential from its gate by asking for it, and its
  owner approves it there. PKCE (S256), one `nln_site_` credential per site, revoked by its owner.
  It passes the same `connect-cases.json` fixtures as the TypeScript and PHP runtimes.
- `python -m naulon connect` connects a site from a terminal beside the running app and keeps the
  credential in `.naulon/`; the app tolls without a restart.
- `credential_for` may return a credential or a `Site` that names its own gate, for a platform
  hosting many sites.
- `connect_proof`, the answer a connected site keeps giving so the gate can check later that the
  domain still reaches it, and `authorize_site`, which a platform implements so one account cannot
  connect another account's site.

### Changed
- With no gate configured, `naulon` uses `https://gate.naulon.app`. In 0.1.0 it did nothing
  until `NAULON_GATE` was set.

### Fixed
- The transport refuses a private IPv4 address written inside an IPv6 literal, and the NAT64,
  6to4, Teredo, IPv4-compatible, documentation, benchmarking and multicast ranges, held to the
  same fixture as `@naulon/sdk/net`.

## v0.17.0

Ships `@naulon/shared` **0.8.0**, `@naulon/sdk` **0.7.1**, `@naulon/enforce` **0.12.0**,
`@naulon/wayfarer` **0.8.0** and `@naulon/wayfarer-mcp` **0.7.7**. The Docker image serves Connect.
The WordPress plugin is 0.9.0. The Python lines below are on `main` and reach PyPI with the next
`python-v` tag; `naulon` 0.1.0 does not have them.

Connect: a site gets its credential from its gate by asking for it, and its owner approves it on
the gate. Nobody copies a key out of a dashboard. Older keys keep working.

### Added
- Every gate serves `/.well-known/naulon`, a discovery document (RFC 8414 shape) naming its
  enforce API, approval page, token and revocation endpoints. A runtime needs only the gate's URL.
- Connect, authorization code with PKCE (S256), delivering one `nln_site_` credential that acts
  for its own site only, never expires and is revoked by its owner. Before the owner sees Approve
  the gate checks the site serves this connect's challenge, so a connect started for somebody
  else's site goes nowhere. Wire rules are fixed by `connect-cases.json`, which the TypeScript,
  Python and PHP runtimes all pass. Protocol: `docs/protocol/in-app.md`.
- The self-hosted gate generates the secrets it is missing on first boot (`TOLLGATE_SECRET`, the
  licence key, a testnet relayer key) and keeps them in its state store: files under
  `NAULON_DATA_DIR`, or the `naulon_gate_state` table with `NAULON_STATE_BACKEND=supabase`
  (migration `0005_gate_state.sql`). A value in the environment always wins.
- The console has an approval page and a Sites page: every connected site, the app that asked,
  who approved it, when it last asked the gate, and a revoke button.
- `@naulon/enforce`: `naulonConnect` (start, finish, and the two paths the gate checks),
  `naulonSite()` for one site configured by `NAULON_KEY` and `NAULON_GATE` like the Python package,
  `naulonSites({ credentialFor })` for a platform, where each site may name its own gate, and
  `naulonNode` for Express, Connect and `node:http`.
- `naulon` for Python: `naulon.connect.Connect`, and `credential_for` returning a credential or a
  `Site` that names its own gate.
- `naulon connect` (`npx naulon connect`, `python -m naulon connect`) connects a site from a
  terminal beside the running app: the app answers the gate and finishes the return itself, keeps
  the credential in `.naulon/`, and tolls without a restart.
- A connected site keeps answering a proof derived from its credential
  (`connectProof` in `@naulon/shared`, `connect_proof` in Python, the WordPress challenge route), so
  a gate that proved the host by connect can check later that the domain still reaches it.
- A connect starts only for the runtime's own site (`site`) or for a site the platform says the
  account owns (`authorizeSite` in `@naulon/enforce`, `authorize_site` in Python). A gate may treat
  an approved connect as proof of the domain, so without that check one account on a platform could
  connect another account's site.
- `@naulon/sdk/net`: one guarded request (https only, no private addresses, no redirects, a body
  cap and a deadline) used for every URL that came from outside the process.

- `@naulon/wayfarer`: when a read is served with no receipt, `Fetched` and the MCP pay event carry
  each payment leg's network, nonce, payee, amount and `validBefore`, so a host can ask the
  settlement rail whether that charge settled or never happened.
- WordPress 0.9.0: Connect from the Setup screen, Approve on People opens naulon.app with the
  author filled in, and the screens use the naulon dashboard's buttons and fields.

### Changed
- `@naulon/enforce` and `naulon` default to `https://gate.naulon.app` when no gate is set.

### Fixed
- The outbound fetch guard (`@naulon/sdk/net`, re-exported by `@naulon/shared`) let through a private
  IPv4 address written inside an IPv6 literal: `https://[::ffff:127.0.0.1]/` reaches the URL parser as
  `[::ffff:7f00:1]`, and only the dotted form was checked. It now compares addresses rather than
  spellings, and also refuses NAT64, 6to4, Teredo, IPv4-compatible, documentation, benchmarking and
  multicast ranges. The Python package's transport is held to the same table by a shared fixture.
- Migration `0004_settlement_delivery.sql` failed on a fresh database (it compared a uuid column to
  a text one), and `supabase db push` stops at the first failure, so no later migration applied
  either. It now applies, and CI applies every migration to an empty database on each change.

## python-v0.1.0

The first release of `naulon` on PyPI: tolls AI agents from inside a Python web app, with Django,
WSGI and ASGI adapters and no runtime dependencies (Python 3.10 or newer). It reads the policy from
a gate in the background, so a person's request never waits on the network, and it asks the gate
for the 402, settlement and licence checks. It passes every contract fixture the TypeScript and PHP
runtimes pass. `naulon[botauth]` adds Web Bot Auth signature checks. Needs a gate on protocol 1.1
(v0.16.0 or later).

## v0.16.0

Ships `@naulon/sdk` **0.7.0**, `@naulon/shared` **0.7.0**, `@naulon/enforce` **0.11.0**,
`@naulon/wayfarer` **0.7.5** and `@naulon/wayfarer-mcp` **0.7.6**. The Docker image serves the
in-app enforce API. The WordPress plugin is 0.8.0.

### Added
- A self-hosted gate serves the in-app enforce API when `NAULON_ENFORCE_KEY` is set:
  `/_naulon/enforce-config`, `enforce-status`, `quote`, `verify`, `license/check` and `observe`,
  plus their OpenAPI document at `/_naulon/openapi.json`. The WordPress plugin and
  `@naulon/enforce` can toll from inside your own app against your own gate. Unset, the gate is
  unchanged.
- A runtime in any language can be written against `docs/protocol/in-app.md`, the committed
  `docs/protocol/openapi.json`, and contract fixtures generated from the gate itself:
  `access-cases.json`, `scope-cases.json` and `content-type-cases.json` in
  `packages/shared/test-fixtures/`.
- Platform tenancy: with `NAULON_PLATFORM_URL` and `NAULON_PLATFORM_KEY`, the gate asks your
  platform `GET <url>?host=<host>` for each site's publisher record
  (`docs/protocol/publisher-record.schema.json`). A record can carry `enforceKeySha256`, so a site's
  own key acts for that site only.
- `GATE_SCOPE=site`, with `GATE_EXCLUDE_PREFIXES` and `GATE_INCLUDE_EXTENSIONS`, tolls a site whose
  articles live at the root.
- `@naulon/sdk`: `slugForScope(path, scope)`, the one function that keys a path for a toll scope.
- `@naulon/shared`: `splitList`, and `PublisherConfig.enforceKeySha256`.

### Changed
- `@naulon/enforce` serves the page when the gate gives no verdict, as rule 4 of
  `docs/protocol/in-app.md` already required: a licence server or `/verify` that is unreachable,
  answers 5xx, or answers 2xx with no verdict, and a licence presented before the gate's keys could
  ever be fetched. It used to answer 503 or 402. A 4xx is still an answer and still sells the read,
  and a licence server's `in_flight` or `server_error` is still a 503. Each served read is logged
  and carries `X-Naulon-Verdict: served free (<step> unavailable)`.
- The WordPress plugin does the same for its licence check and its settlement.

- The gate serves the page when its payment rail cannot be asked: no connection, a hang past
  8 s, a 502/503/504 or a reply that is not JSON. In proxy mode it serves the origin's page with no
  licence or receipt; `/_naulon/verify` answers `503 payment_rail_unavailable`, which every runtime
  serves. A 400 or 500 carrying JSON is an answer about the payment and still sells the read.
- A read served on a gate failure is recorded as `served-free` with `freeReason: unavailable`, from
  the gate, `@naulon/enforce` and the WordPress plugin, so an outage shows on the audit page.
  `@naulon/enforce` also stops waiting on `/verify` after 15 s.
- `/_naulon/verify` and `/_naulon/license/check` put the outcome in a `verdict` field on every
  answer about the payment: `paid`, `refused`, `pending` or `unavailable` (protocol 1.1.0).
  `@naulon/enforce` and the WordPress plugin act on that field through one rule,
  `gateAnswer(status, body)` in `@naulon/shared`: the verdict when there is one, `refused` for a
  4xx without one, and the page for no answer, a 5xx or a success without one. A 4xx stays a
  refusal because the agent can provoke one with its own payment header. `pending` answers 503
  with `Retry-After` and no second offer. Run a 1.1 gate before these runtimes: an older gate's
  paid reads are served without a receipt.
- `@naulon/wayfarer` says whether a bought read was charged. A paid read carries
  `charge: "confirmed"` when the 200 came with the gate's `PAYMENT-RESPONSE` or a licence it minted,
  and `charge: "unconfirmed"` when it came with neither, which is what a site sends when its gate is
  down and it serves the page free. An unconfirmed read is still debited from the budget, because
  the signed authorization was sent, but the run log and `naulon_pay_and_read` no longer call it
  paid. `@naulon/shared` exports `encodePaymentResponse` and `decodePaymentResponse`, which the gate
  and every buyer now use for that header.
- `@naulon/shared` exports `GATE_VERDICTS`, `FREE_REASONS`, `gateVerdictOf` and `gateAnswer`.
  `verdict-cases.json` and `botauth-vectors.json` join the contract fixtures.

### Fixed
- An enforce route given a body it cannot read, a resource URL with no host, or `legs: [null]`
  answers `refused` instead of a validator error or a 500.
- `@naulon/wayfarer` requires `@x402/core` and `@x402/evm` 2.29.0, the first releases on zod
  4.6.6, so an install no longer pulls the zod 3 that GHSA-mrhx-c7xc-m3w5 covers.
- Site mode no longer quotes a price for paths under the gate's own `/_naulon/` namespace.
- A read paid through `/_naulon/verify` records the page's path, taken from the resource it
  paid for, so an audit trace names the page the agent asked for rather than only its slug.
- The WordPress plugin connects to a self-hosted gate. It used to store the gate's address
  without a key, so every call went unauthenticated and nothing was charged.

## v0.15.0

Ships `@naulon/sdk` **0.6.3** and `@naulon/shared` **0.6.9**, and publishes `@naulon/extract`
**0.2.0**, which `@naulon/wayfarer` 0.7.3 already depended on. `@naulon/enforce` **0.10.1**,
`@naulon/wayfarer` **0.7.4** and `@naulon/wayfarer-mcp` **0.7.5** change only to require the new
`sdk` and `shared`. The Docker image carries a redesigned console. The WordPress plugin is
unchanged at 0.7.3.

### Added
- The console's overview leads with money and time: what agents paid, what they left on the
  table, and agent requests by hour and outcome. On a phone it uses a top bar, a bottom bar for
  the four main pages and a More sheet.
- `naulon init` writes a `.env` and `credits.json` that run as written: a generated first console
  password (mode 0600), recording on, and `credits.json` where compose mounts it. It tells a clone
  from a directory holding `docker-compose.yml` (`--runtime` overrides) and prints the next steps
  for that runtime.
- The jsonl observation log rotates at `OBSERVATIONS_MAX_MB` (default 100, `0` never rotates), and
  the console follows it incrementally, so `.env.example` now turns recording on.

### Fixed
- A `.env` copied from `.env.example` boots: a blank value means unset rather than an invalid URL,
  and a value that is a comment read as a value is refused instead of used as a password.
- `naulon doctor` and `naulon selftest` read `.env` the way the gate does, so they no longer fail on
  a copied `.env.example`.
- In Docker, every runtime file lives on the `/data` volume, the console reaches the gate by its
  service name, and `/healthz` answers before sign-in, so compose reports a running console as
  healthy.
- Wrong passwords on the console's own sign-in and password-change forms are throttled, and each
  account has its own guess budget.
- `make dev` runs `@naulon/*` from source on a fresh clone.

## v0.14.3

The WordPress plugin moves to **0.7.3**, renamed "naulon - Get paid when AI reads your work". No code
or npm package changed.

## v0.14.2

The WordPress plugin moves to **0.7.2**. No npm package changed.

### Fixed
- Setup showed the "served over http, verification will not pass" warning beside a green Verified
  pill. It now shows only while the site is unverified.
- New wordpress.org listing screenshots, taken on a verified https site with no error states.

## v0.14.1

The WordPress plugin moves to **0.7.1**. No npm package changed.

### Fixed
- The plugin's credits route answers `Cache-Control: private, no-store`. A CDN caches by extension,
  so the credits answer for a tolled file (a URL ending in `.pdf`) was cached for hours and the
  control plane kept reading a stale payee.

## v0.14.0

The WordPress plugin moves to **0.7.0**. No npm package changed: every `@naulon/*` package is the
version v0.13.0 named.

### Added
- The WordPress plugin tolls opted-in files (PDF, JSON, TXT, XML) in the media library through the
  same decision as articles. People download free, agents get a 402, and a file is credited to the
  post it is attached to.
- The plugin measures on its own host whether it can toll files and reports the result with its
  policy fetch as `x-naulon-file-toll`. Diagnostics shows the verdict and the exact server rule to
  add when it cannot. See the plugin's own changelog for the publisher-facing notes.

## v0.13.0

`@naulon/shared` 0.6.7 → **0.6.8**, `@naulon/enforce` 0.9.0 → **0.10.0** and
`@naulon/wayfarer-mcp` 0.7.3 → **0.7.4**. `@naulon/wayfarer` moves to **0.7.3** only to require
`@naulon/shared` 0.6.8; its code is unchanged. `@naulon/sdk` and `@naulon/extract` are unchanged.

### Breaking
- `licensing` and `Licensing` are exported from `@naulon/tollgate`, not `@naulon/enforce`. The
  package a publisher installs no longer creates a signing key at load or asks for one: only a
  deployment that mints licences holds the key.
- `licenseEntitlesRead` takes the verifier, `{ jwks, issuer }`, as its fifth argument instead of the
  publisher identity, and `decide()` never falls back to a module key. Without a verifier, every
  presented licence is refused as `no_verifier`.
- The middleware always checks a licence against the minting gate's JWKS. `licenseVerification`
  now only tunes that check (`jwksUrl`, `issuer`, `cacheTtlMs`); there is no local-key mode.

### Added
- Every 402 explains itself to an agent that has never seen naulon. The JSON body adds
  `forYourUser` (one sentence an assistant can pass to its person: the page is free to read in a
  browser at this URL, and what an agent pays), `howToPay` (the network in words, the Circle Gateway
  deposit when the rail needs one, which leg `accepts[0]` covers, and the sign and retry steps) and
  `links`. `error`, `message` and `offer` keep their keys and meaning.
- The x402 `error` field in `PAYMENT-REQUIRED` is set: price, network, the deposit, and the guide.
  It is the one sentence a client that reads only the header is sure to see.
- `Accept: text/markdown` (or `text/plain`) returns the same 402 as prose, and a browser-shaped
  `Accept` returns a page marked `noindex`. No preference returns JSON, unchanged. Every 402 now
  carries `Vary: Accept`.
- `Link` names the buyer guide as `rel="help"` after the manifest's `rel="payment"`.
- `/.well-known/x402` adds `howToPay` and `links`.
- A quote carries `buyerLinks` from the runtime that priced it, the way it carries `paymentMode`, so
  an in-app site's 402 links the deployment's guide and wallet page rather than its own defaults.
  Links read off a quote are checked with `isLinkSafeWebUrl` (`@naulon/shared`) before use.
- A licence the authority refuses with `402` keeps its RSL `error` first and adds the same
  `forYourUser`, `howToPay` and `links`, so the crawler can buy the read over x402 instead.
- Config: `BUYER_GUIDE_URL` (defaults to the paying guide in these docs), `BUYER_FUND_URL` and
  `BUYER_MCP_URL`, all http(s) only.
- `agentGuide`, `headerError`, `render402`, `negotiate402Format`, `paymentFailureDetail`,
  `manifestUrl`, `networkPhrase`, `quoteGuideUrl` and the `BuyerLinks` type are exported from
  `@naulon/enforce`.

### Changed
- A refused payment answers with the same guided body plus `failure`: the classified `code`, the
  nearest x402 `x402Code`, a `remedy` naming the network the toll settles on, and the facilitator's
  text as `detail`. The hosted gate used to answer `{ error: "<facilitator text>" }`; read
  `failure.detail` for that string now.
- The in-app middleware's refused and unconfirmed payments used to answer `{ error }` with no
  `PAYMENT-REQUIRED`, so a payer could not retry from that response. They now carry the offer and
  the same `failure` block.
- Observations of an agent's free read carry `freeReason`: `unpriced` (the page has no price),
  `terms` (the site's terms make AI reading free) or `fleet` (the gate's own signed origin pull). A
  person's free read carries none.
- A paid observation carries `licenseJti`, the id of the licence the payment settled as.
- The quote carries `paymentMode`, and `build402` prefers it over the local `PAYMENT_MODE`.
- `@naulon/wayfarer-mcp` tells an agent to put a verbatim passage on a proof link as `#quote=`, so
  the verify page checks it on arrival. The fragment never reaches a server.

### Fixed
- An in-app site on a live rail advertised a mock replay nonce, because it read `PAYMENT_MODE` from
  its own env, which defaults to mock. It now uses the mode the quote was priced under.
- `withNaulon` did not start on Cloudflare Workers without `TOLLGATE_SECRET`, because the nonce
  secret was minted at load. It is minted on first use, and only mock mode needs it.
- An empty `TOLLGATE_SECRET` is treated as unset rather than as an empty HMAC key.
- An in-app site re-charged a paid reader on every re-read when `licenseVerification` was unset.
  Licences are now always checked against the minting gate's keys.
- The JWKS preflight ran at construction, which edge runtimes refuse, so a Worker logged a healthy
  JWKS as unreachable on every cold start. It runs on the first crawler or licensed request.
- The 402 `message` sends wallet setup to the deployment's wallet page when it has one, matching
  `forYourUser`. The guide is the fallback.
- Arc testnet uses `rpc.testnet.arc.io`. The old `arc.network` host answers every caller with
  Cloudflare error 1106.

## v0.12.8

`@naulon/enforce` 0.9.0. The WordPress plugin moves to 0.6.5; its own changelog says so.

### Added
- `classifyRequester`: the free and refusal rules `decide()` applies before a price, as one
  function, so every route into an article treats a requester the same way.
- Content exits (`CONTENT_EXITS`, `contentExitFor`). The gate strips article text from WordPress's
  REST API (`/wp-json/wp/v2/`, `/index.php/wp-json/`, `?rest_route=`, JSONP) and feeds for anyone
  the article page would charge, and serves them whole to anyone it serves free. Every answer on
  those routes carries `Vary: User-Agent`; a stripped one is never stored.

### Security
- An agent could read a charged WordPress article free through the REST API or a feed. A REST
  body the exit cannot read is now refused rather than served.

## v0.12.7

No `@naulon/*` package or plugin version changed. This release rebuilds the gate image on patched
dependencies.

### Security
- The gate image takes hono 4.13.13, proxy-addr 2.0.8, @modelcontextprotocol/sdk 1.32.1, fast-uri
  3.1.8 and ip-address 10.7.3, clearing the critical proxy-addr advisory and the high MCP SDK and
  fast-uri ones.

## v0.12.6

`@naulon/shared` 0.6.7, `@naulon/enforce` 0.8.1, `@naulon/wayfarer` 0.7.2, `@naulon/wayfarer-mcp` 0.7.3.
The WordPress plugin moves to 0.6.4 for observe mode; its own changelog says so.

### Added
- Observe mode. `tollMode: "observe"` on a publisher serves reads that would get a 402 and
  reports them with the price they would have paid, without taking any payment. Blocks and
  prohibited uses are still refused. Unset means `charge`, so nothing changes until you opt in.
- An observing publisher with nobody to pay yet is still priced, so a site can observe before it
  sets up a wallet. The quote carries no payees and no 402 is ever built from it; a charging
  publisher in the same state reads free, as before.
- Observations carry `observeOnly`, `paymentPresented` and `crawlerBudget` (whether a crawler's
  stated `crawler-max-price` covered the ask). `crawlerBudget` is recorded in both modes.
- `batchingObservationSink` sends a request cycle's reports as one batch through a runtime's
  `waitUntil`.
- The self-hosted console shows observed reads apart from 402s, with demand at your price and
  how many agents said they would pay. Observed reads no longer count as missed earnings.

### Fixed
- An agent whose account owner froze spending stops with a `rejected` error instead of signing
  the payment again. Only the owner can lift a freeze, so a retry inside the run could never succeed.

## v0.12.5

No npm package or plugin was published. The release guard found `@naulon/wayfarer` and `@naulon/wayfarer-mcp` changed
without a version bump, and stopped before publishing. v0.12.6 carries everything this tag meant to.

## v0.12.4

No `@naulon/*` package or plugin version changed. This release publishes the gate image again.

### Fixed
- The `ghcr.io/naulonapp/naulon` image has failed to build on every tag since v0.11.0, so
  self-hosters were left on v0.10.0. `@naulon/wayfarer` imports `@naulon/extract`, which the
  Dockerfile neither installed nor built. It does both now, and a test holds the Dockerfile to
  the workspace list and the release order.

## v0.12.3

No `@naulon/*` package changed. The WordPress plugin moves to 0.6.3; its own changelog says so.

### Fixed
- The WordPress plugin (0.6.3) shows authors where to withdraw what readers paid them. Payments
  settle to each author's Circle Gateway balance, not straight into their wallet, and the
  profile and Earnings screen said there was nothing to withdraw. Both now link to
  naulon.app/earnings, where the paid wallet withdraws with no account.
- The README said a toll settles "straight to the author". It settles to the author's own
  Gateway balance, which only their wallet can withdraw.

## v0.12.2

- `@naulon/wayfarer-mcp` 0.7.2: the README now has setup instructions for OpenCode, Codex and
  Gemini CLI. No code changed.

The WordPress plugin moves to 0.6.2; its own changelog says so.

### Fixed
- The WordPress plugin (0.6.2) discloses what approving an author's payout request sends to
  naulon: the author's email address, their `wp-user-` id and the approver's email address. Its
  readme listed every other outbound request but this one. Settings → Privacy now offers
  suggested policy text listing everything the plugin sends.

## v0.12.1

No npm package changed. The WordPress plugin moves to 0.6.1; its own changelog says so. The
self-host console ships with the gate.

### Added
- The self-host console counts impostor claims on Agents, marks them in Requests, and shows the
  address check and the caller's network in the request drawer.
- The WordPress plugin (0.6.1) names a caught impostor on Diagnostics even when it read free, and
  lists the companies whose crawlers' impostors the site charges.

## v0.12.0

`@naulon/shared` 0.6.5 → **0.6.6** and `@naulon/enforce` 0.7.1 → **0.8.0**. `@naulon/wayfarer`
and `@naulon/wayfarer-mcp` move to **0.7.1** only to require `@naulon/shared` 0.6.6; their code is
unchanged. `@naulon/sdk` and `@naulon/extract` are unchanged. The WordPress plugin moves to 0.6.0;
its own changelog says so.

### Added
- Crawler identity check. A request whose user-agent names a known crawler is checked against
  that operator's published IP ranges. Once a site has seen the real crawler at verified
  addresses, a claim from outside the ranges no longer earns that crawler's free read.
- `GET /.well-known/naulon/crawler-ranges.json` on the gate.
- `CLIENT_IP_HEADER` and `CRAWLER_RANGES` gate settings; `clientIp` and `crawlerRanges`
  middleware options; `crawlerPolicy.forged` and `identityMode` publisher settings.
- Observations carry `identityCheck`, `claimedOperator` and, on forged rows, `forgedFrom`. A
  crawler claim on an article nobody is credited for is now observed too.
- The WordPress plugin (0.6.0) runs the same check, decided by the same shared test cases.
- `MemoryArmingStore` takes an `onChange` callback and gains `exportPair` and `importPairs`, so a
  host can keep arming state across restarts. `importPairs` merges into pairs already recorded.

### Fixed
- The HTTP config source now carries `identity.armed` and `identityMode`, so an SDK site can arm.
- A Web Bot Auth signature backs a crawler claim only when it comes from that crawler's own key
  directory. Any other signer's claim is checked by address like an unsigned one.
- A client address carrying a port, quotes or IPv6 brackets is read as the address.
- The gate publishes no ranges document until every proxy list has been fetched once, and a
  document with an empty proxy list or an empty fragment is refused.
- A smaller range file served identically three fetches running is applied instead of refused
  forever. A malformed redirect fails only its own source, and a retry refetches only the
  sources that never succeeded.

## v0.11.0

New package `@naulon/extract` **0.1.0**. `@naulon/shared` 0.6.4 → **0.6.5**, `@naulon/enforce`
0.7.0 → **0.7.1**, `@naulon/wayfarer` 0.6.4 → **0.7.0** (it now depends on `@naulon/extract`, and
reads return markdown by default) and `@naulon/wayfarer-mcp` 0.6.4 → **0.7.0** (it now needs
`wayfarer` 0.7.0). `@naulon/sdk` is unchanged. The WordPress plugin moves to 0.5.9; its own
changelog says so.

New package `@naulon/extract` 0.1.0: the article inside a page, as markdown, with its title,
byline, date, canonical URL, word count and an approximate token count. Readability and turndown,
no network and no model. It returns null for a page with no readable article.

`@naulon/wayfarer` and `@naulon/wayfarer-mcp` now ask for markdown on every paid read and re-read
(`Accept: text/markdown, text/html;q=0.9`). A paid read returns `article` and `extraction` beside
`content`. `extraction` is `gate` when the gate converted the page, which means the licence hash
covers exactly that text; `client` when the client converted HTML after delivery, so the hash
covers the HTML; `passthrough` when the site served markdown; `raw` when no article was found.
`naulon_pay_and_read` and `naulon_read_held` take `format: "html"` for the page as served.
`Buyer.fetch`, `runPaidFetch` and `rereadWithLicense` take the same format as a new optional last
argument.

The gate converts a paid read or licensed re-read to markdown when the request ranks
`text/markdown` above HTML, before it hashes the body, and says how in `x-naulon-extraction` and
`x-naulon-article`. A human's read is never converted. `@naulon/shared`: `ObservationEvent` gains
`extraction`, `servedBytes` and `sourceBytes` on `paid` and `agent-reread`.

Crawler route: a `CDN-Loop` entry counts as a loop only when it carries the id the gate minted for
that site (`naulon; id=…`, keyed by the edge secret and rotated each minute). A route file that
writes `naulon-route=2` into the `Forwarded` element it sends receives a 429 when a crawler is over
its rate limit; an older file receives a 403 with the same `Retry-After`, because it served the
origin on a 429. The revision rides in `Forwarded` because a route file replaces that header, while
it forwards any other header the crawler sent. A site that has
been admitted skips the pre-admission miss budget until its secret stops matching.

A per-agent price rule applies only when the agent's Web Bot Auth signature is valid for 300
seconds or less. A longer-lived signature still identifies the agent, and is priced like any agent.

`rereadWithLicense` sets `errorCode` on failure: `rejected` for 401, 402 or 403, `not_found` for
404 and `origin_error` otherwise, with `unpaid: true`. `naulon_pay_and_read` and `naulon_read_held`
return `site_unreachable` or `page_not_found` instead of `refused_by_publisher` for those, and do
not pay.

WordPress plugin: the fleet-pull verifier checks the agent, the publisher and the signature window
before it fetches the key directory, waits 10 seconds after a failed fetch, and refreshes for an
unknown key id at most once a minute.

## v0.10.0

`@naulon/shared` 0.6.3 → **0.6.4** and `@naulon/enforce` 0.6.3 → **0.7.0** (it now needs
`shared` 0.6.4). `@naulon/wayfarer` and `@naulon/wayfarer-mcp` 0.6.3 → **0.6.4** move their ranges
only, so neither can install an older `shared`. The WordPress plugin moves too; its own changelog
says so.

A runtime can now sit behind a crawler route. The gate's signed origin fetch now covers the page's
path and an `x-naulon-publisher` header naming the publisher it decided the read for, beside the
host. `decide` serves a request free when it verifies against the key directory of
`PublisherConfig.fleetAgent`, covers `@path` and `x-naulon-publisher`, and names
`PublisherConfig.fleetPublisher`. Such a read is not reported, because the gate already recorded
it. `signBotAuth` takes `headers` to cover. The hosted config document carries both fields, and the
runtime's config fetch declares `x-naulon-capabilities: fleet-pull` so the control plane knows it
can offer the route beside it. A gate never sets either field on itself.

A price rule can name one agent by its Web Bot Auth directory host, and only a signature-verified
identity selects it; the quote records it as `pricedFor`, and agent rules stay out of the x402
manifest. Observations carry the request pathname and, on a person's read, the referring host,
through one `referrerHost` rule shared by the gate and the in-app middleware (#146).

## v0.9.3

`@naulon/shared` 0.6.2 → **0.6.3**, `@naulon/enforce` 0.6.2 → **0.6.3**, `@naulon/wayfarer` 0.6.2 →
**0.6.3** and `@naulon/wayfarer-mcp` 0.6.2 → **0.6.3** (ranges only, so neither can install an
older `shared`). `@naulon/sdk` and the WordPress plugin are unchanged.

The crawler route: your CDN keeps serving your site and forwards only AI crawler requests to the
gate on a separate hostname, naming your site in `Forwarded: host=` and authenticating with a
per-site edge secret. Self-hosted gates enable it with `INGRESS_HOST` and `EDGE_SECRET` (set both
or neither, see [configuration](docs/configuration.md)); an embedder passes
`CreateAppOptions.ingress`.

- `@naulon/shared`: `INGRESS_HOST` (a bare hostname) and `EDGE_SECRET` (32 characters or more) in
  the config schema, `isBareHostname`, and an optional `servedVia: "ingress"` on `AttributedEvent`
  and `ObservationEvent`. Rows written any other way are unchanged.
- `@naulon/enforce`: `classify` takes a `viaIngress` signal, set only by the gate after the edge
  secret checks out. It moves one rule: an ambiguous client on the crawler route is an agent, and
  a browser-shaped one still reads free. `buildX402Manifest` takes an optional `MachineUrlBase`,
  and `paymentLinkHeader(base?)` builds the 402 `Link`: both stay relative unless the gate answers
  for a site it does not front, where they name the ingress host with `?host=<site>`.
- The gate refuses every failed ingress request with the same answer it gives an unknown host,
  answers 508 to its own origin fetch coming back through your CDN, marks ingress responses
  `Cache-Control: private`, and rate limits crawlers per site and per `Forwarded: for=` address.
  A licence record sold through the route keeps verifying after the route is removed. Every
  response served through the route carries `x-naulon-ingress: <site>`, so one request with a
  crawler user agent shows whether the rule works.

## v0.9.2

`@naulon/sdk` 0.6.1 → **0.6.2**, `@naulon/shared` 0.6.1 → **0.6.2**, `@naulon/enforce` 0.6.1 →
**0.6.2**, `@naulon/wayfarer` 0.6.1 → **0.6.2** and `@naulon/wayfarer-mcp` 0.6.1 → **0.6.2**
(ranges only, so it cannot install an older `shared` or `wayfarer`). The WordPress plugin is
unchanged.

Pattern matching follows RFC 9309 on the query string:

- `matchesPattern` matches a pattern against the path AND query, as RFC 9309 does, so `/a$` no
  longer covers `/a?page=2`. `matchTarget(url)` gives that input. `termsForUrl`, the wayfarer's
  licence tokens and held licences all read the query now.
- A publisher's own pattern keeps its article under any query: `publisherPatterns("/a$")` is
  `["/a$", "/a?*"]`, and `matchesPublisherPattern` is what `resolvePriceRule` and
  `licenseCoversPath` use. Appending a query to an anchored-priced URL no longer moves the read onto
  another price, and an RSL document that states both patterns reads the same to a client.
- `@naulon/wayfarer` declares its dependency on `@naulon/sdk`, which it imported without listing.

## v0.9.1

`@naulon/sdk` 0.6.0 → **0.6.1**, `@naulon/shared` 0.6.0 → **0.6.1**, `@naulon/enforce` 0.6.0 →
**0.6.1**, `@naulon/wayfarer` 0.6.0 → **0.6.1** and `@naulon/wayfarer-mcp` 0.6.0 → **0.6.1**. The
WordPress plugin is unchanged.

RSL licence reads, hardened on both ends:

- The gate no longer forwards a presented `Authorization: License` token to the origin. Other
  `Authorization` schemes still pass through.
- `LicenceSigner.signature` carries the verified signature bytes, so a `LicenceAuthority` can charge
  one signed request once.
- `naulonMiddleware` sends a presented licence, with the site's API key, only to a licence server on
  the same origin as `verifyUrl`. A refusal is the ordinary 402 with `licence_error` and
  `licence_error_description` in its body. A charge already in flight or unconfirmed is a 503 with
  `retry-after` and no x402 offer. A licence server that cannot be reached is a 503 that keeps the
  offer.
- `introspectLicence` gives up after `INTROSPECT_TIMEOUT_MS` (10 s, `timeoutMs` to change it). Both
  OLP calls treat a body that is not a JSON object as malformed.
- `acquireLicenseToken` holds a token whose server stated no `expires_in` for `UNSTATED_EXPIRY_SEC`
  (an hour) rather than forever. `0` still means it never expires.
- The wayfarer gets licences from naulon's own licence server with `NAULON_AGENT_TOKEN_ID` and
  `NAULON_AGENT_TOKEN`, and without them buys the read over x402, which the same gate licenses. It
  drops a token the server calls `invalid_token`, signs each same-origin redirect hop again, and
  warns once when it presents a licence unsigned.

Also in this release:

- `@naulon/wayfarer-mcp`: `naulon_status` can report the spendable balance, the budget left and
  the wallet's own chain when the host supplies them (`readHostedFunds`, `sessionNetwork`). A
  hosted agent is no longer told to fund its signer address, and an agent on a testnet balance is
  no longer told a refusal concerns a mainnet. The handshake reports the package version instead
  of a hardcoded `0.2.1`.

Every internal range moves with it.

## v0.9.0

`@naulon/sdk` 0.5.2 → **0.6.0**, `@naulon/shared` 0.5.5 → **0.6.0**, `@naulon/enforce` 0.5.5 →
**0.6.0**, `@naulon/wayfarer` 0.5.5 → **0.6.0** and `@naulon/wayfarer-mcp` 0.5.7 → **0.6.0**. The
WordPress plugin is unchanged.

A citation record a stranger can check without the issuer:

- The record carries the resource bought, a sha256 of the body served, the terms document in
  force at the sale (pinned by hash) and the buyer's own EIP-3009 authorization with its
  signature and EIP-712 domain, so the payment can be checked against the settlement rail.
- A toll's record states the terms its access licence granted. Retired signing keys stay
  publishable through `LICENSE_RETIRED_PUBLIC_KEYS` and verify records only.
- `LICENSE_TTL_SECONDS` defaults to 3600.

RSL licences, charged per read:

- `Authorization: License <token>` is recognised (`parseLicenceAuthorization`). The hosted gate
  hands such a read to an optional `LicenceAuthority` and settles the payment it returns; a
  record charged this way carries `mandate`, naming what witnessed the read. Without an
  authority the request gets the ordinary 402.
- `PublisherConfig.licenceServer` names the RSL licence server for a publisher's paid content.
  When it is set, `naulonMiddleware` sends a presented licence and the crawler's Web Bot Auth
  signature to that server's `/introspect` and serves the page only when it answers
  `permitted`.
- `@naulon/sdk/rsl` adds `introspectLicence`, `introspectEndpoint` and `licenceServerUrlOk`;
  `acquireLicenseToken` accepts `extraHeaders`. A licence server URL must be https, or http on a
  loopback host.
- Web Bot Auth signing can cover `@path` (`signBotAuth({ path })`), and `verifyBotAuth` reports
  the covered components and the verified signature bytes.
- The wayfarer signs the path when it presents a licence, and signs its `/token` request so a
  server can bind the licence to its key.

Every internal range moves with it, because ranges floor at the version they were built against.

## v0.8.11

`@naulon/sdk` 0.5.1 → **0.5.2**, `@naulon/shared` 0.5.4 → **0.5.5**, `@naulon/enforce` 0.5.4 →
**0.5.5**, `@naulon/wayfarer` 0.5.4 → **0.5.5** and `@naulon/wayfarer-mcp` 0.5.6 → **0.5.7**. No
code changed. The WordPress plugin stays at 0.5.7.

This release carries documentation to npm, which shows the README of the published version:

- `@naulon/sdk` lists all eight entry points; it listed three.
- `@naulon/enforce` documents `termsPolicy`, which `decide()` already honours.
- `@naulon/wayfarer-mcp` lists the `naulon_status` tool.

Every internal range moves with it, because ranges floor at the version they were built against.

## v0.8.10

`@naulon/shared` 0.5.3 → **0.5.4**, `@naulon/enforce` 0.5.3 → **0.5.4**, `@naulon/wayfarer` 0.5.3 →
**0.5.4** and `@naulon/wayfarer-mcp` 0.5.5 → **0.5.6**. `@naulon/sdk` is unchanged and is not
republished. wayfarer and wayfarer-mcp change only the ranges they ask of their dependencies. The
WordPress plugin moves to 0.5.7.

**A licence opened in a browser is shown, not downloaded.** `/license.xml` was always served as
`application/rsl+xml`, a type no browser renders, so a person following the link got a file. A
request that asks for HTML and does not name the RSL type now receives the same bytes as
`application/xml`; every other request keeps `application/rsl+xml`. Every licence response carries
`Vary: Accept`. The rule is `rslContentType` in `@naulon/shared`, used by the middleware and
`serveRslDocument`, and the WordPress plugin applies the same rule.

## v0.8.9

`@naulon/shared` 0.5.2 → **0.5.3**, `@naulon/enforce` 0.5.2 → **0.5.3**, `@naulon/wayfarer` 0.5.2 →
**0.5.3** and `@naulon/wayfarer-mcp` 0.5.4 → **0.5.5**. `@naulon/sdk` is unchanged and is not
republished. wayfarer and wayfarer-mcp change only the ranges they ask of their dependencies. The
WordPress plugin moves to 0.5.6; its own changelog is in `plugins/naulon/readme.txt`.

`@naulon/enforce`: **a free `ai-input` term makes agent reads free.** A publisher whose terms say
`ai-input: free` published a free licence while `decide()` still answered agents with a 402. It now
returns `free` for an agent under that term, after any refusal, so a refused training crawler stays
refused. The discovery manifest follows it: `/.well-known/x402` gains an `agentReads` field
(`priced`, `free` or `refused`, present only when the term is stated) and prices a free site at
zero rather than advertising a toll it will not charge.

`@naulon/enforce`: **the middleware answers `/.well-known/x402`.** Every 402 links there with
`rel="payment"`, and an in-app site answered 404 unless it mounted `serveX402Manifest` itself. The
middleware now serves the manifest from the config it already holds, before any toll decision, the
way it serves `/license.xml`. Pass `serveManifest: false` to let your own route win, and keep the
path in your matcher if you narrow it.

`@naulon/shared`: **a per-crawler allow no longer lifts a refused `ai-input`.** `prohibitedUse`
refused an agent only when the classifier called it one, and an allowlisted AI crawler is classified
as a person, so allowing ChatGPT-User let it read a site whose terms refused AI reading. A recognised
AI assistant or training crawler is now refused under a prohibited `ai-input` whatever the
allowlist says. Search crawlers are unaffected.

## v0.8.8

`@naulon/shared` 0.5.1 → **0.5.2**, `@naulon/enforce` 0.5.1 → **0.5.2**, `@naulon/wayfarer` 0.5.1 →
**0.5.2** and `@naulon/wayfarer-mcp` 0.5.3 → **0.5.4**. `@naulon/sdk` is unchanged and is not
republished. No code changed; only the ranges the packages ask of each other.

**Internal ranges now floor at the version each package was built against.** The v0.8.7 packages
asked for `^0.5.0` of each other while importing what their 0.5.1 dependencies added:
`@naulon/enforce` 0.5.1 imports `prohibitedUse`, which `@naulon/shared` first exports in 0.5.1. An
install that already held shared 0.5.0 kept it, since the range was satisfied, and the build failed
on the missing export. Upgrade to 0.5.2, or update `@naulon/shared` to 0.5.1 beside enforce 0.5.1.
`releaseRanges.test.ts` now refuses a published package whose internal range floors below the
version in the tree.

## v0.8.7

`@naulon/enforce` 0.5.0 → **0.5.1**, `@naulon/shared` 0.5.0 → **0.5.1**, `@naulon/sdk` 0.5.0 →
**0.5.1** and `@naulon/wayfarer` 0.5.0 → **0.5.1**. `@naulon/wayfarer-mcp` is unchanged and is not
republished.

`@naulon/enforce`: **`/license.xml` is served for a site that reads its config from the control
plane.** 0.5.0 taught the middleware and `serveRslDocument` to answer `/license.xml` from the
publisher config, but `httpPublisherConfigSource` narrows the control plane's response to the
fields it names, and the licence was not one of them. Every site using the hosted config, which is
every site, got a 404 at that path. The narrow now keeps the licence when it is a non-empty string,
and the tests drive the hosted source rather than only the static one, which never passed through
the narrow. The README's Next.js example now passes `config` and puts `/license.xml` in the
matcher, since the middleware can only answer a path it sees.

`@naulon/enforce`: **the discovery manifest states what a buyer authorizes in total.**
`/.well-known/x402` declared the author leg on its own, so an agent sizing a budget from it
under-provisioned by whatever secondary leg a publisher's resolver attaches, and a stock client
that paid the advertised figure left that leg uncollected. Every price leg, base and per-path
rule alike, now carries an optional `buyerTotal` beside it, summed through the same `extraLegs`
hook the 402 is assembled from and held to it by a parity test. It is omitted when the two are
equal, so a gate with no secondary leg emits exactly the document it always did, and a hook that
throws or returns a malformed amount omits the total rather than failing the route.

`@naulon/shared`, `@naulon/sdk`, `@naulon/enforce`, `@naulon/wayfarer`: **the usage terms a
publisher declares are carried and enforced.** `PublisherConfig.termsPolicy` states what a reader
may do with a page. Every field is optional and an absent one means not stated, so a config without
it behaves exactly as before. `decide` refuses a use the publisher prohibits. On the buyer side,
`RslTermsForUrl` exposes the user-class and region constraints a licence states, and `spendGate`
refuses a read the licence prohibits by class or region, or a read at a URL the licence governs
without granting `ai-input`. `LicenseTerm` can name `ai-train`, so a citation record can describe a
negotiated training grant; nothing here sells one. The site-mode scope matcher now reads both of its
lists defensively, so a malformed stored value tolls nothing rather than the wrong paths.

## v0.8.6

Carries the WordPress plugin release that `v0.8.5` was cut for, plus the ten PRs of package
work that had accumulated unpublished since `v0.8.4`.

**`v0.8.5` is a tag with no release.** Its run failed on the guard that refuses a changed package
whose version stood still, which is exactly what that guard is for: the publish is idempotent, so
five packages would have been skipped as already published and nobody could have installed the
change. Nothing was published under it and no GitHub Release exists. The versions are bumped here
instead.

**`@naulon/shared` 0.5.0 is breaking.** `ARC_PRIVATE_MAINNET_HEADER` and `arcPreviewHeaders` are
gone, reachable until now through `export * from "./networks.ts"`. Arc's private-mainnet preview
is over, so the header they set is a no-op.

Also published: `@naulon/enforce` 0.5.0, `@naulon/sdk` 0.5.0 and `@naulon/wayfarer` 0.5.0, all
additive, and `@naulon/wayfarer-mcp` 0.5.3, whose public surface did not change.

What those versions contain sat under "Unreleased" until v0.8.7 and is listed here instead:

`@naulon/shared`: **Arc mainnet is a first-class chain, and the private-preview scaffolding
around it is gone.** Arc opened publicly on 2026-09-16. `NETWORKS.arc` gains the explorer Arc
published (`https://explorer.arc.io`, confirmed by rendering a real mainnet transaction), Circle's
published Gateway withdrawal fee for the chain (`gatewayWithdrawFeeMicro: 3500`, the cheapest of
the thirteen), and `modularChainName: "arc"`, so Circle's Modular Wallets accept the chain, measured
with a live client key on both the RPC and the passkey plane, so a buyer on Arc gets the passkey
wallet the registry previously said did not exist there.

**Removed, and this one is breaking for anyone who imported it:** `ARC_PRIVATE_MAINNET_HEADER` and
`arcPreviewHeaders()`. They existed to opt a call into Arc's private-mainnet preview, and the
preview is over: measured the same day, Circle's Gateway API returns an identical body for a
domain-26 balances call with the header and without it. `@naulon/tollgate`'s `facilitatorHeaders`
is now the bearer alone, and its `facilitatorCacheKey` drops the Arc segment that isolated Arc from
a same-endpoint mainnet, so Arc and Base share one facilitator client exactly as Base and Ethereum
always have. `@naulon/wayfarer`'s `gatewayClientConfig` returns `{chain, privateKey}` with no
`headers` field.

`NETWORKS.arc` still carries no `memo`. The predeploy IS on mainnet, byte-identical to the testnet
contract, but a memo settle self-relays one transaction per toll at our own gas, which is the
economics the cost guard in `networks.test.ts` refuses. The address being verified was necessary
and is not sufficient.

`@naulon/enforce`: **the middleware now answers `/license.xml` itself**, so an in-app
publisher's licence needs no wiring at all. Every publisher is told to add
`License: https://<their host>/license.xml` to robots.txt, RSL's primary discovery
mechanism, and a fleet-proxied host has always answered there. An in-app host had
nothing to answer with: the WordPress plugin registers the route for its users, and
the JS SDK left it as a hand-rolled rewrite to a control-plane URL with the site id
baked in. Measured on a live site 2026-09-08: robots.txt carried the `License:` line
and `/license.xml` returned 404, while the WordPress site beside it served its own
correctly. The licence now rides in the same config document the manifest does, and
the middleware, which is already in the request path for that URL and already
holds the document, short-circuits `GET /license.xml` before any toll decision. A
licence gated behind paying the price it states would be circular.

`serveRslDocument` is exported for the cases the middleware cannot reach: a Next.js
`matcher` that excludes the path, or a publisher who prefers an explicit route.
`serveLicense: false` hands the path back to a publisher who serves their own, and
a config with no licence passes through untouched, so an existing rewrite is never
shadowed. `serveX402Manifest`'s own docblock had already described this failure one
document over: "an agent following the one pointer we give it, at the one moment it
is trying to pay us, found nothing there."

`@naulon/enforce`: `/.well-known/x402` declares per-path price rules. The discovery
manifest read the publisher's base price directly while only the enforcement path went
through `tollPrice`, so a publisher who priced a section published the site base for it:
measured on a live gate, a manifest declaring `0.03` against a 402 carrying
`crawler-price: USD 0.10` for a path under a priced rule. An agent that budgets from
discovery under-authorized, and the payment it had already agreed to failed. `payment.price`
now carries a `rules[]` array of pattern, read leg, citation leg and the multiplier that
actually applies, in the publisher's own resolution order, and the base legs plus every
rule leg are derived through a new exported `tollPriceUnder`, so the manifest holds no
second copy of the price formula. A publisher with no rules emits a byte-identical
manifest. Same class as the `maxTimeoutSeconds` drift this file recorded earlier, one
field over.

`@naulon/enforce`: the 402 now carries a body, not just headers. A naulon 402 was zero
bytes on the gate and header-only in the in-app middleware, so everything a buyer needed
rode in `PAYMENT-REQUIRED`: correct for an x402 client, blank for every other crawler. One
builder (`paymentBody.ts`) now feeds both emitters, in `@crawlertoll/core`'s
`{error, message, offer}` shape, so a buyer written against the vendor-neutral middleware
can price a naulon origin with no naulon code. The body advertises; `PAYMENT-REQUIRED`
still obligates. The in-app 402 also gained `crawler-price` (it emitted none, so a
publisher on the SDK was silent to exactly the Cloudflare-trained crawlers the fleet
talks to) and `X-Naulon-Verdict`; the in-app paid 200 gained `crawler-charged`, taken
from the control plane's settled figure rather than derived locally, because only the
settling side knows which legs a stock x402 payer forwent. `headerSafe` moved into
enforce, because a second copy of a sanitizer is how one of them stops sanitizing.

`@naulon/enforce`: x402 discovery is declared, so a catalog can list the toll. Per the
Bazaar extension spec, a resource server declares its endpoint on its own 402 and a
facilitator catalogs what it sees; nothing here declared anything, so no catalog could
list a naulon read even in principle. Every 402 now carries `extensions.bazaar` and
service metadata on `resource`, with the HOST as `serviceName`, because a catalog full of
identical `naulon` rows helps no agent.

**naulon for WordPress 0.5.5: the earnings figures are what the site's own people were paid.**
The settlement ledger records a role per leg, and no publisher-facing read filtered on it. Our
commission is a leg the agent pays on top of an author's share, so every figure a publisher read
was high by the amount of that fee, the fee wallet appeared in their list of authors, and the
plugin's data export carried the inflated total. The per-author figures were always correct; the
site-wide ones were not.

The filter is "not the operator leg" rather than "is the author leg", which keeps a co-author's
share counted and keeps rows written before the fee existed, when every leg was an author leg.
The fee is now stated on its own line rather than quietly removed from a number a publisher
already recognised.

Three screens also stopped speaking machine. The toll test names what the agent pays, what the
author gets, the chain rather than its id, and each side of the split by role. The permissions
table describes each capability in a sentence, keeping the capability name for whoever needs it
in code.

**This release cuts the last GitHub update channel.** `release.yml` no longer generates
`naulon-update.json`, retired with the self-updater in #85 for wordpress.org Guideline 8, so from
this tag the manifest URL a pre-0.5.4 install polls returns 404 and those sites are offered
nothing further. The directory listing is the replacement and is not live yet; until it is, a
site updates by installing the attached `naulon.zip` by hand.

Also fixed: `release.yml` called that deleted generator as its last step before publishing, so
every tag from #85 onward would have failed there. This is the first release that could be cut
at all.

## v0.8.4

Every chain settles through Circle Gateway. The Arc memo settle path, one self-relayed
on-chain transaction per read with our relayer paying the gas, is retired. It cost
$0.0023–$0.0034 in gas against a $0.003 toll across the 30 real production settles, and what
it bought was an on-chain reconciliation id that the event record, the licence `jti` and the
settlement reference already carry. The Memo predeploy itself is kept: tagging a transaction
that has to happen anyway, such as a deposit or a withdrawal, is still what it is good at.

**If you inject a signer, you now inject a `GatewaySigner` on every network, Arc included.**
A buyer that kept signing the memo envelope against Arc would have its payment rejected as
malformed by a gate on this version, because the two sides must agree on the envelope. The
`RailSigners` path is unaffected; it already picked per-402.

`@naulon/wayfarer` 0.4.1 → **0.4.2**
* `selectBuyer()` and `run()` route to `gatewayBuyer` on every network. Both previously
  branched on whether the active chain ships the Memo predeploy.
* `assembleRailPayment` signs **one Circle envelope per leg** of a multi-leg toll, in leg
  order. Multi-leg tolls were previously memo-rail-only, which is what confined the operator
  fee leg to a single chain; the rail always carried N legs, the buyer just had to sign them
  individually rather than asking the SDK for one payload covering all of them.

`@naulon/wayfarer-mcp` 0.5.1 → **0.5.2**: the hosted MCP's single-signer path routes to
`gatewayBuyer` too. This is the path an agent reaches you on, so it is the one that mattered.

`@naulon/shared` 0.4.3 → **0.4.4**: `supportsMemo` still answers whether a chain ships the
Memo predeploy, and no longer selects a settlement rail. Documented on the field, along with
the measurement.

`@naulon/enforce` 0.4.3 → **0.4.4**: a quote's `memoId` is still carried and is now
unconsumed by the settle path.

`@naulon/sdk` is unchanged and is not republished.

## v0.8.3

Ships the WordPress plugin 0.5.3, and the four npm packages that had changed since v0.8.1
without their versions moving.

**v0.8.2 published nothing.** It was tagged with those four versions standing still, and the
release workflow refused it, correctly, and for exactly the reason this repo added that
guard: the publish is idempotent, so an unchanged version is skipped, and a skip is
indistinguishable from a successful release in the log. The tag is left in place as the record
of a release that did not happen.

`@naulon/enforce` 0.4.2 → **0.4.3**
* `httpPublisherConfigSource`: an in-app enforcer now reads its scope, licence identity, SEO
  allowlist and crawler policy from the control plane instead of a literal in the publisher's
  own bundle. Cached per host with stale-if-error; every failure resolves rather than throws.
* `serveX402Manifest` answers `/.well-known/x402`, the path every 402's `Link: rel="payment"`
  header advertises and which an in-app host previously 404'd.
* A quote now always carries the settlement chain it is payable on. An absent network was
  being resolved against whichever runtime received the quote, so a fleet on Base emitted 402s
  advertising testnet USDC.
* The discovery manifest states its scope. A site-scoped publisher was printing a prefix list
  that understated what it tolls.
* `ExaSearchBot` is recognised and charged by default.

`@naulon/shared` 0.4.2 → **0.4.3**
* The crawler registry gains Exa, with the reasoning for treating a self-described search
  engine as an assistant recorded on the row.
* Citation licences, network constants and the Supabase paging helper moved with #89/#95/#96.

`@naulon/wayfarer` 0.4.0 → **0.4.1**: licence store follows the citation-scope change.

`@naulon/wayfarer-mcp` 0.5.0 → **0.5.1**: a mount can restrict which tools it registers, which
is what stands up an unauthenticated read-only surface safely.

`@naulon/sdk` is unchanged and is not republished.

## v0.8.1

Ships the WordPress plugin 0.5.2. **No npm package changed**: every one of them shipped in
v0.8.0 and is on the registry.

This tag exists because v0.8.0 published to npm and then failed while packaging: the plugin's
readme carried a Changelog entry for the shipping version and no matching Upgrade Notice, and the
guard that catches that ran *after* the publish. The GitHub Release step was skipped, so the plugin
zip and the update manifest were never built and no site was offered the update. The plugin version
folds 0.5.1 into 0.5.2 rather than advertising a version that no site could ever have installed, and
the guard now runs with the other three, before anything irreversible.

### Changed

- **The plugin's payment challenge points at the licence.** A 402 carries
  `Link: <…/license.xml>; rel="license"; type="application/rsl+xml"`, so an agent learns the terms
  from the response it already holds instead of going back for `robots.txt`. Silent when no licence
  has been published, so nothing is advertised that is not served.

## v0.8.0

Ships `@naulon/sdk` 0.4.0 · `@naulon/shared` 0.4.2 · `@naulon/enforce` 0.4.2 ·
`@naulon/wayfarer` 0.4.0 · `@naulon/wayfarer-mcp` 0.5.0.

The plugin was meant to ship here too and did not: packaging failed after the npm publish, so no
zip and no update manifest were built. It ships in v0.8.1, as 0.5.2. The plugin entry below is
listed under that tag instead.

The headline: an agent built on `@naulon/wayfarer` now reads what a publisher **publishes**, not
only what their 402 charges, and it will refuse a page whose publisher forbids AI use, however
much budget it has.

### Added

- **`@naulon/sdk/rsl`**: a reader for RSL 1.0, the open content-licensing standard. Three layers,
  each usable alone:

  - `locateLicence(url)` finds the document through every HTTP association mechanism the spec
    defines: the `robots.txt` `License:` directive, the `Link` response header, an HTML
    `<link rel="license">`, and an inline `<script type="application/rsl+xml">`.
  - `parseRsl(xml)` / `parseRslOrNull(xml)` read it. `parseRslOrNull` is the one most callers want:
    a licence that will not parse is a licence you do not have.
  - `termsForUrl(doc, url)` answers the question an agent actually asks: what is permitted here,
    at what price, from whom.

  Three readings are deliberate, and each is the one that would otherwise take a publisher's work
  without paying for it: a payment `type` outside the spec's vocabulary is **not** free; an
  `<amount>` that will not parse is **not** zero; and precedence is resolved per QUESTION rather
  than per document, so a narrow priced scope cannot erase a site-wide free `search` grant.

- **The Open Licensing Protocol.** `acquireLicenseToken()` speaks the spec's `/token` endpoint,
  Basic auth, `grant_type=client_credentials`, the `<license>` element **verbatim** and the resource
  pattern it sat under. Every error code stays distinct (`invalid_client` is your secret;
  `invalid_resource` is that publisher not being managed by the server they named), and
  `olpRetryable()` says which two are worth trying again.

  This matters because RSL's `content@server` is not a hint: the spec requires a client to obtain a
  licence from that server *before access, even when the licence is free*. Paying the price printed
  on such a page moves money and licenses nothing.

- **`@naulon/wayfarer` honours all of it.** `spendGate`, the one evaluator both the research run
  and the MCP pay tool call use, refuses a read the publisher prohibits, refuses an **undischarged**
  licence-server obligation (naming which of the two reasons it is: no credentials configured, or
  the server refused these), and turns a quote far above the published price into a human approval
  rather than a payment. `licenceOverchargeTolerance` defaults to 25%, generous enough that a fee
  leg is not an overcharge.

  Terms are cached per origin with in-flight de-duplication, so ten candidates on one host ask
  `robots.txt` once. A licence token reaches the wire in exactly one place: `agentFetch` presents
  `Authorization: License <token>` for any URL the token's resource pattern admits.

- **`gateScope.includeExtensions`**: a whole-site publisher can opt a file extension
  back into the toll. Site mode drops every static extension by default (`.pdf`,
  `.json`, `.csv`, `.txt`, `.xml`), which meant a whole-site toll served exactly the
  files most worth charging for free. Absent or empty is byte-identical to before.

  Control routes and discovery surfaces (`robots.txt`, sitemaps, feeds, `favicon.ico`)
  are refused **before** the allowlist is consulted, so opting into `xml` can never
  toll a sitemap, because tolling discovery would starve the catalog agents buy from.

  `slugFromSitePath` and `deriveSiteSlug` take a third `SiteSlugOpts` argument;
  `normalizeIncludeExtensions` (`@naulon/shared`) is the write-path validator.
  A consumer deriving slugs for a stored catalog MUST pass the same options the gate
  is configured with, or the two planes key the same URL differently.

### Changed

- **`FetchResult` gains `header(name)`** (`@naulon/sdk/crawl`) and `Fetcher`'s init accepts
  `method` / `body`. Both are optional and additive. `header` is a METHOD rather than a `headers`
  record on purpose: a native `Response` already satisfies `Fetcher` structurally, and a property
  named `headers` would collide with `Response.headers` and break every fake that hands `fetch`'s
  own result straight to an adapter.

## v0.7.4

Ships `@naulon/shared` 0.4.1 · `@naulon/enforce` 0.4.1. Both are patches, so every existing
`^0.4.0` range picks them up with no change on your side.

The headline is that `@naulon/enforce` finally exports the observation sink it has shipped
since 0.4.0. The module was built, compiled into `dist` and unit-tested, and no consumer could
reach it, so the documented `/observe` wiring threw at import.

### Fixed

- **`@naulon/enforce`: `httpObservationSink` is importable.** The package barrel re-exported
  three of its four in-app-enforcement modules, and the `exports` map publishes `"."` and
  `"./next"` only, so the sibling barrel that did list the fourth was not a path any consumer
  could take. `import { httpObservationSink } from "@naulon/enforce"` threw
  `does not provide an export named 'httpObservationSink'` on 0.4.0. The same omission left
  `NaulonMiddlewareOptions.observe` as a slot whose type, `ObservationReporter`, could not be
  named, so a custom sink could not be typed either. Both are exported now, along with
  `ObservationReport` and `ReportableVerdict`.

  Every test in that directory imports its subject by relative path, which is why none of them
  saw it. `barrel.test.ts` now asserts reachability rather than behaviour: every runtime export
  of each in-app-enforcement module must appear on the package root, and a new sibling module
  fails the check until it is added.

### Added

- **`@naulon/shared`: `readAllPaged()` and `PAGE_ROWS`.** One paging primitive for PostgREST
  reads. PostgREST caps a response at 1000 rows, so an unpaged `select` silently returns a
  prefix of the truth rather than an error; this walks the pages instead. Additive, with no existing
  export changed signature.

## v0.7.3

Ships `@naulon/shared` 0.4.0 · `@naulon/enforce` 0.4.0 · `@naulon/sdk` 0.3.1 ·
`@naulon/wayfarer` 0.3.1 · `@naulon/wayfarer-mcp` 0.4.2. The two minors are additive, with new
exports and no signature changed, but a caret range on a zero-major is minor-tight, so anything
asking for `^0.3.x` of `shared` or `enforce` must move its range to `^0.4.0` to see them.

The headline is that a STOCK x402 client is now billed for what it actually paid. Such a client
signs only `accepts[0]`, which is the primary author's own share, and the gate had been booking
the whole quote, so a co-author's unpaid cut and the operator fee were both recorded as though
the money had moved.

### Added

- **`@naulon/enforce`: `tollPrice(publisher, kind)`.** The price formula, exported. It was
  inlined in `quote()`, and a second caller now needs the same answer: a control plane verifying a
  self-hosting publisher's quote against its own record before settling it. Copying a money formula
  into a second file is the thing this package refuses to do, so the formula moved out instead.

- **`@naulon/shared`: `ForgoneLeg` and `AttributedEvent.forgone`.** Every leg the quote required
  that the buyer never authorized, one entry each: role, payee, amount. Deliberately per-leg and
  never a sum, because a total cannot say whose money it was, and an operator leg and a co-author leg are
  owed to different people. Deliberately not a `PayoutLeg` either: this records that a payment did
  NOT happen, so branding it would run an address validator over money that never moved.

### Fixed

- **A crawler read charged what the quote asked for, not what settled.** The receipt for a stock
  payer reported the full multi-leg total; it now reports the amount that actually moved.

- **The single-leg payment the gate advertises is honoured, and the fee is booked as uncollected.**
  Refusing a stock payer would have been the other way to close it, and would have broken every
  client that reads x402 the way the spec is written.

### Changed

- **`memoTemplate` is documented as a RAIL CHOICE, not a label**, and the networks that may
  self-relay are pinned by a test. Setting it takes the settle off Circle Gateway's batch and onto
  one on-chain transaction per toll, with our relayer paying that gas, measured at 4.5×–10× the
  operator fee it earns. Harmless on a testnet; a real loss per read on mainnet.

- **The settlement-rail dependencies were refreshed** within their existing ranges.

- **The published packages carry `keywords`, `homepage` and `bugs`**: npm search matched none of
  them before, for any term. `@naulon/shared` gained `engines.node` to match its siblings.

- **Three tripwires** for surfaces that had a rule and nothing executing it: a release tag must
  have a section in this file, a published package must carry the metadata npm renders, and CI
  says on `main` when the registry is behind the branch.

## v0.7.2

WordPress plugin only: `@naulon/*` versions all stood still, so this tag published
nothing to npm. What it shipped is in [`plugins/naulon/readme.txt`](./plugins/naulon/readme.txt),
the changelog WordPress shows a publisher.

## v0.7.1

WordPress plugin only, the same shape as v0.7.2 above: no npm package moved, and the
plugin's own changelog carries the detail.

## v0.7.0

Ships `@naulon/sdk` 0.3.0 · `@naulon/shared` 0.3.1 · `@naulon/enforce` 0.3.1 ·
`@naulon/wayfarer-mcp` 0.4.1. The middle two carry no behaviour change, since their
`@naulon/sdk` range moves with the minor, and the last is a corrected env var name in
its README, which is the page npm shows.

The headline is that the gate image exists and can be pulled. Everything under Fixed
below is what stood between "a workflow that builds an image" and that sentence being
true; the first of them was found by the workflow's own smoke test, on the first build
that ever ran.

### Added

- **`naulon selftest`**: drives one whole toll through your own gate and reports each leg:
  the manifest, a free human read, the 402 quote, the payment, the citation licence that came
  back, that the same payment cannot be replayed, and that a citation costs more than a read.
  Where `naulon doctor` stops at "the gate issues a challenge", this satisfies it. The path
  under test is the prefix your gate advertises in `/.well-known/x402`, so a publisher at
  `/writing/` is tested at `/writing/`; the slug is the first entry in your credits source, or
  `--slug`. It pays with the offline mock signature, so nothing moves. Against a gate already
  in `gateway` mode it reports the facilitator's refusal as expected rather than as a fault.

- **A published gate image, `ghcr.io/naulonapp/naulon`.** `@naulon/tollgate` and
  `@naulon/dashboard` were never on npm because the gate ships as a container; until now
  nothing published one. `docker-compose.yml` pulls it, so a host with Docker needs neither
  this repo nor Node. Contributors build from the working tree with `make docker-build`.

### Fixed

- **The image could not boot the gate: no workspace was ever built.** Five packages
  (`@naulon/{sdk,shared,enforce,wayfarer,wayfarer-mcp}`) resolve through `dist/`, so the gate's
  first import of `@naulon/shared` reads `dist/index.js`, which nothing produced and which the
  single `--omit=dev` stage could not produce, having no typescript. "Runs straight from
  TypeScript via tsx" was true of the entry module only. The build is now two stages: install in
  full, build in dependency order, prune to production, copy the result. A local boot of the
  *console* half hides this entirely: it imports none of the five, which is how the image passed
  a hand check twice before a machine ran the gate.
- **The Docker image could not boot at all.** `tsx` was a root devDependency while the image
  installed `--omit=dev`, so `npm run tollgate` died on a missing binary. `tsx` is now a
  dependency, because nothing in this repo is compiled before it runs, which makes it a runtime need,
  not a dev one.
- **The image build copied five of eight workspace manifests**, which is why its install carried
  a `|| npm install` fallback: `npm ci` could not see the missing workspaces and failed every
  time, silently downgrading a locked install to an unlocked one. All eight are copied and the
  fallback is gone.
- **The build had no `.dockerignore`**, so `COPY . .` swept in `node_modules`, `.git`, any local
  ledger and, on a machine that had one, `.env`. For an image nobody published that was waste;
  for one anybody can pull it would have been a secret in a public layer.
- **A dispatched image build could only ever fail.** Every tag in the publish step is
  conditional and `latest` is gated on a tag ref, so a manual run computed an empty tag list and
  died on a tagless push, at the end of a ~10-minute emulated multi-arch build. `latest` stays
  release-only; a dispatch publishes `edge`, and an empty tag list is refused in a second.
- **The console's theme control rendered a third larger than the rail around it**: 16px/24px
  beside 12px/18px siblings. `font: inherit` reads as "take the page's type" and does the
  opposite: the shorthand also resets font-size to the parent's, overriding the size the
  element's own class set. Three rules styled a `<button>` to read as text and each spelled that
  reset itself; they now share one.

## v0.6.0

Ships `@naulon/sdk` 0.2.0 · `@naulon/shared` 0.3.0 · `@naulon/enforce` 0.3.0 ·
`@naulon/wayfarer` 0.3.0 · `@naulon/wayfarer-mcp` 0.4.0: every published package.

Two things move in this release. The settlement notification a publisher receives is now
a signed webhook and only a signed webhook; the origin-mirror POST is deleted, not
deprecated. And the crawl engine became a seam: a host with its own adapters implements
an interface instead of forking the crawler, and can prove its adapter conforms.

Every version here is a `0.x` minor, so a caret range is minor-tight: `^0.2.0` will not
resolve `0.3.0`. Anything depending on `@naulon/shared` or `@naulon/wayfarer` needs its
range bumped in the same change, not just an `npm update`.

### Breaking

- **`@naulon/sdk`: the settlement receiver is gone; receive a webhook instead.**
  `createSettlementReceiver` (`/next`) and `createExpressSettlementReceiver`
  (`/express`) are replaced by `createWebhookReceiver` and
  `createExpressWebhookReceiver`, which hand you a `WebhookEnvelope` instead of a
  `SettlementBody` and take a different options shape: `secrets` is an ARRAY (one per
  live secret during a rotation overlap), the handler is `onEvent` and sees every event
  type rather than settlements only, and `idempotency` is **required**, because delivery is
  at-least-once, so the receiver dedupes on `eventId` or double-counts.
  `memoryIdempotencyStore()` satisfies the type for dev and is not durable; back it with
  a unique constraint in production. Also removed:
  `signSettlement` / `verifySettlement` / `SignedSettlement` / `VerifyResult` /
  `MAX_SKEW_SECONDS` (now `signPayload` / `verifyPayload` / `WEBHOOK_SIGNATURE_HEADER` /
  `WEBHOOK_MAX_SKEW_SECONDS`), the `contract/settlement.ts` types and schemas
  (`SettlementBody`, `SettlementSplit`, `settlementBodySchema`, `settlementSplitSchema`,
  `CONTRACT_VERSION`), and `makeSignedSettlementFixture` (now
  `makeSignedWebhookFixture`). A publisher who wants to know that money moved subscribes
  a `raw` endpoint to `settlement.completed`; `docs/settlement-notifications.md` is the
  migration. The old path stopped being served by the gate in the same change, so
  leaving the receiver mounted does not keep it working; it goes quiet.
- **`@naulon/shared`: the settlement emit and its whole retry plane are deleted.**
  `buildSettlementBody` and the `settlementEmit` barrel export are gone, as is
  `PublisherConfig.settlementSecret`. Twelve env vars stop being read:
  `CREDITS_SETTLEMENT_SECRET`, `SETTLEMENT_OUTBOX_PATH`, `SETTLEMENT_MAX_ATTEMPTS`,
  `SETTLEMENT_TIMEOUT_MS`, `SETTLEMENT_DRAIN_INTERVAL_MS`, `SETTLEMENT_DELIVERY_BACKEND`,
  `SETTLEMENT_DELIVERY_STATE_PATH`, `SETTLEMENT_MAX_DELIVERY_ATTEMPTS`,
  `SETTLEMENT_RETRY_BASE_MS`, `SETTLEMENT_RETRY_BACKOFF_CAP_MS`, `SETTLEMENT_DRAIN_BATCH`
  and `SUPABASE_SETTLEMENT_DELIVERY_TABLE`. The config schema ignores unknown keys, so a
  deploy that still sets them boots fine: they are inert, not fatal, which means nothing
  will tell you the notifications stopped. Set `NAULON_WEBHOOK_ENDPOINTS` before you
  upgrade, not after.
- **`@naulon/shared` now depends on `@naulon/sdk`.** `signPayload` / `verifyPayload` are
  re-exported from there rather than reimplemented here, so the bytes a publisher
  verifies come from the same function that produced them. Same names, same output; the
  only visible change is one more package in the install graph.

### Added

- **`@naulon/sdk/crawl`: the adapter seam.** A host that crawls sources the built-ins
  don't cover implements `SourceAdapter` and hands it to `selectAdapter`, instead of
  copying the engine to add a source. The subpath exports the port
  (`SourceAdapter`, `AdapterContext`, `ArticleCandidate`), the registry (`ADAPTERS`,
  `adapterById`, `canRun`, `selectAdapter`), the SSRF-guarded fetcher
  (`makeGuardedFetcher`), author→wallet resolution (`resolveAuthorWallet`,
  `validWallet`), and the two decisions every front-door makes before an adapter runs:
  glob matching (`matchGlob`, `passesGlobs`) and the one feed-parser config (`parseXml`,
  `toArray`, `textOf`). `docs/crawl-adapters.md` is the guide.
- **`@naulon/sdk/crawl/testing`: the contract, executable.** `runConformance` supplies
  the network and measures what an adapter actually did; `assertConformance` fails the
  test. It is a separate subpath so a test-only surface never lands in a runtime bundle.
- **Adapters declare what they need, and a host grants it.** `AdapterRequirements` +
  `HostCapabilities`: an adapter requiring a secret or an off-origin fetch is filtered
  out before `detect` on a host that cannot satisfy it: it cannot fetch, log, or
  half-run. The `naulon crawl` CLI grants nothing, so a keyed adapter is inert there by
  construction rather than by convention.
- **Adapters can no longer key an article.** `discover` returns `ArticleCandidate[]`;
  the orchestrator derives the gate key once prefixes are known and reports how many it
  could not key (`CrawlResult.unkeyable`, where a big number usually means the wrong
  `articlePrefixes`). Previously an adapter could emit a key the gate cannot reproduce,
  an article that silently never tolls.
- **`@naulon/sdk/slug`: one owner for the article key.** `deriveSlug`, `deriveSiteSlug`,
  `decodeSlug`, `slugFromPath`, `slugFromSitePath`, at the bottom of the package graph,
  because the key the gate derives from a request path must be byte-identical to the one
  a crawler writes and the one a credits API answers at. `@naulon/sdk/net` is the same
  move for the SSRF blocklist.
- **`@naulon/shared`: `arcPreviewHeaders(chain)` and `ARC_PRIVATE_MAINNET_HEADER`.** The
  Arc private-mainnet opt-in has an owner here because Circle stopped having one (see
  below).
- **`@naulon/wayfarer`: `Fetched.unpaid`.** True when the gate returned a complete
  response and took nothing, so a caller that reserved spend before signing knows it may
  release the reserve. Deliberately absent, never `false`, when a request throws
  mid-flight, because "it never settled" and "it settled and I lost the answer" are the
  same observation from there.

### Fixed

- **`@naulon/wayfarer`: Arc-mainnet funding calls silently stopped opting into the
  preview.** `@circle-fin/x402-batching` 3.3.0 deleted `arcPrivateMainnet` and the
  implicit `config.chain === "arc"` default that came with it, so a client built with
  `{chain, privateKey}` sent no header. Every `GatewayClient` in the package is now built
  through one constructor that passes `headers` explicitly. Visible only on the funding
  half, meaning deposit, withdraw and balances, while settle kept working.
- **`@naulon/wayfarer-mcp`: `naulon_status` no longer offers a wallet nobody can pay
  from.** With no session and no `BUYER_PRIVATE_KEY` it fell back to the derived dev key,
  whose private key is effectively public, and told the operator to fund it. `wallet` is
  now optional and absent is the answer; `ready` is false and `nextStep` says how to get
  one.
- **`@naulon/wayfarer-mcp`: the discovery match evidence described the misleading
  case.** Neither `matchedInBody` nor `matchedSemantic` set means either the strongest
  possible match (your terms hit the title) or no signal at all (the source does not
  search), and the schema had never said which.

### Changed

- **`@naulon/enforce` no longer implements the article-key rule**: `slugFromPath` and
  `slugFromSitePath` are re-exported from `@naulon/sdk/slug`, so its public surface is
  unchanged for anyone importing them from here. The regex compilation and prefix
  escaping moved with them.
- **The `naulon-kit check` CLI prints a signed `settlement.completed` delivery** instead
  of a settlement fixture, for the same reason as before: a money-adjacent path gets no
  public "pretend" mode, so you feed the fixture to your own receiver in your own
  harness.
- **A published package may no longer depend on `@naulon/*` at `*`.**
  `packages/shared/src/releaseRanges.test.ts` used to exempt the string outright, on the
  reasoning that only workspace-internal packages use it; `@naulon/enforce` then acquired
  `"@naulon/sdk": "*"`, which would have shipped a range that resolves whatever is newest
  at install time. The exemption is now on the dependent being private.

## v0.5.0

Ships `@naulon/shared` 0.2.0 · `@naulon/enforce` 0.2.0 · `@naulon/wayfarer` 0.2.0 ·
`@naulon/wayfarer-mcp` 0.3.0. `@naulon/sdk` is unchanged at 0.1.1.

**This is the release that closes a gap, not a normal cadence bump.** The four packages
above accumulated 8 months of fixes, including the two security fixes below, against
versions that had not moved since July, so `npm install` served none of them. The guard
that now prevents a repeat is in `.github/workflows/release.yml`; the reason it did not
exist is recorded in the report dated 2026-08-05.

Because these are `0.x` versions, a caret range is minor-tight: `^0.1.2` will not
resolve `0.2.0`. Anything depending on `@naulon/shared` or `@naulon/wayfarer` needs its
range bumped in the same change, not just an `npm update`.

### Security

- **`@naulon/shared`: the prompt-injection fence could be closed by the text it was
  fencing.** `fenceUntrusted()` wrapped untrusted text in `<<<UNTRUSTED … /UNTRUSTED>>>`
  and did nothing about a body that contained those markers itself. The markers are in
  MIT-licensed source, so they were never a secret. Publisher-controlled text carrying
  `UNTRUSTED>>>` ended the fence early and everything after it reached the model as
  instruction, and in `@naulon/wayfarer` that model answer sets the relevance score
  that decides what gets bought. Closing markers in the body are now neutralised.
- **`@naulon/wayfarer`: a teaser could set its own relevance score.** The appraisal
  read a score out of text the source itself supplied, so a source could rank itself.

### Fixed

- **`@naulon/enforce`: a failed quote lookup no longer throws, and no longer fails
  silently.** A lookup error took the toll off for that request with nothing in the log
  saying so; it now fails open *loudly*, which is a decision an operator can see.
- **`@naulon/shared` and `@naulon/enforce`: Web Bot Auth signed the scheme the socket
  saw, not the one the buyer used.** Behind a TLS-terminating proxy the gate signs over
  `http` while the buyer signed `https`, so verification fails on exactly the deployment
  shape every hosted publisher has.
- **`@naulon/wayfarer`: an unfunded chain read to the agent as a config error**, and a
  Gateway-rail shortfall was classified `origin_error` rather than `needs_topup`. Both
  told a buyer to fix the wrong thing.
- **`@naulon/wayfarer-mcp`: `naulon_status` told buyers to fund a wallet that never
  pays.** It printed the address of a wallet outside the paying path.
- **`@naulon/shared`: the ledger read is paginated**, so money planes stop truncating
  at the first page.
- Payment failures now carry *why* they failed, not only that they did
  (`@naulon/shared` observations), and an attributed event carries the tolled host.

### Added

- **`@naulon/enforce` speaks Cloudflare's pay-per-crawl price vocabulary**:
  `crawler-price`, `crawler-exact-price`, `crawler-max-price` and the charged header,
  so a crawler already trained on it understands the price. Settlement stays x402/USDC.
- **The agent vocabulary covers the tokens the fleet actually sees.** Meta publishes
  five crawler tokens and the list matched one; it now also charges
  `meta-externalfetcher`, `amzn-user` and `mistralai-user`. Pure search indexers
  (`meta-webindexer`, `amzn-searchbot`, …) stay deliberately absent: tolling one
  deindexes the publisher.
- **`@naulon/enforce` reports in-app gating decisions to the audit plane**, so an
  in-app publisher's decisions are visible where DNS-mode ones already were.
- **`@naulon/wayfarer` gained `gatewayWithdraw`** (a thin adapter over
  `GatewayClient.transfer()`), `licenseIdentityFor`, `payHostOf`,
  `resolvedDiscoverySourceUrl`, and an appraisal surface that explains *why* a source
  matched (`buildAppraisePrompt`, `evidenceLine`, `parseRelevance`).
- **`@naulon/shared` publishes the seams the fleet had kept private**: the crawler
  policy file and registry, webhook core and endpoint env, client identity, external
  scheme, rate-limit core, CSV, fleet types, and `untrusted`.

### Changed

- **One appraisal prompt, not one per consumer** (`@naulon/wayfarer`). The prompt now
  has a single owner; consumers that built their own are on the shared one.
- **The settlement registry covers all 14 Circle Gateway chains**, locked to the
  installed `@circle-fin/x402-batching` SDK by a parity test rather than by hand.
