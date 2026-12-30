/**
 * `@naulon/enforce` — the runtime-agnostic toll-decision kernel + the in-app
 * enforcement middleware. The neutral low-level core that both `@naulon/tollgate`
 * (the gate shell) and `@naulon/sdk` (the publisher SDK) sit ABOVE, with no
 * dependency cycle. Depends only on `@naulon/shared` (+ `viem` for PoP).
 *
 * The Next.js middleware adapter is the separate `@naulon/enforce/next` subpath
 * (it imports `next/server`, so it must not be pulled into the core barrel).
 */

// The decision surface + its wire re-exports (PAYMENT_* headers, PaymentRequirements,
// SettlementLegReq, PAYMENT_LINK_HEADER, Quote, TollKind).
export * from "./decide.ts";
export * from "./content-exits.ts";

// Classification, Web Bot Auth, nonce replay guard, holder-of-key proof.
export * from "./agentDetect.ts";
export * from "./identity.ts";
export * from "./arming.ts";
export * from "./botAuth.ts";
export * from "./nonce.ts";
export * from "./pop.ts";

// x402 BUILD side — the symbols `decide.ts` does NOT already re-export (avoids the
// wildcard-merge ambiguity that would otherwise drop the shared PAYMENT_*/type names).
export { build402, buildRequirements, bindingOf, MAX_TIMEOUT_SECONDS } from "./build402.ts";

// Cloudflare pay-per-crawl interop — advertise the price in the vocabulary a
// CF-trained crawler already speaks, while settlement stays x402/USDC. Exported from
// `enforce` (not `tollgate`) so a self-hosting publisher using the SDK gets it too.
export {
  askMicroOf,
  CRAWLER_CHARGED_HEADER,
  CRAWLER_EXACT_PRICE_HEADER,
  CRAWLER_MAX_PRICE_HEADER,
  CRAWLER_PRICE_HEADER,
  crawlerBudgetVerdict,
  declaredCrawlerBudget,
  formatCrawlerPrice,
  parseCrawlerPrice,
  settledChargedMicro,
  totalChargedMicro,
} from "./crawlerPrice.ts";

// The 402's BODY — the advertisement half, in the vendor-neutral shape `@crawlertoll/core`
// established, so a buyer written against that library can price a naulon origin with no
// naulon code. The signed obligation stays in the PAYMENT-REQUIRED header.
export {
  agentGuide,
  URL_INLINE_MAX,
  CIRCLE_GATEWAY_DOCS,
  FOR_YOUR_USER_MAX,
  guideLinks,
  guideSteps,
  HEADER_ERROR_MAX,
  headerError,
  networkLabel,
  networkPhrase,
  quoteGuideUrl,
  type AgentGuide,
  type AgentGuideInput,
  type AgentGuideLinks,
  type GuideStep,
} from "./agentGuide.ts";
export { FAILURE_DETAIL_MAX, paymentFailureDetail, type PaymentFailureDetail } from "./paymentRemedy.ts";
export { negotiate402Format, render402, type Body402Format } from "./render402.ts";
export {
  PAYMENT_BODY_CONTENT_TYPE,
  paymentRequiredBody,
  paymentRequiredBodyText,
  type PaymentBodyInput,
  type PaymentOffer,
  type PaymentOfferMetadata,
  type PaymentRequiredBody,
} from "./paymentBody.ts";

// Header hygiene for the verdict header both emitters set.
export { headerSafe } from "./headerSafe.ts";

// Pricing (the `quote` value; the `Quote` type comes through `./decide.ts`).
export { quote, tollPrice, type BuyerLinks } from "./pricing.ts";

// Revocation, discoverability manifest. The licence signing key lives in `@naulon/tollgate`.
export { revocations, type RevocationStore } from "./revocation.ts";
export { X402_MANIFEST_PATH, buildX402Manifest, manifestUrl, paymentLinkHeader, type MachineUrlBase, type X402Manifest, type PriceLeg, type BuyerTotal } from "./discoverability.ts";

// In-app enforcement middleware (framework-agnostic). The Next adapter is `./next`.
// `observation-sink` is the fourth of the four `./enforce/*` modules and was the one
// missing here until 2026-09-01 — the sibling barrel `./enforce/index.ts` had it, but
// nothing reaches that barrel (package `exports` publishes "." and "./next" only). So the
// import the public docs hand a publisher, `import { httpObservationSink } from
// "@naulon/enforce"`, threw at module load; and `NaulonMiddlewareOptions.observe` was a
// slot whose type (`ObservationReporter`) no consumer could name.
export * from "./enforce/quote-source.ts";
export * from "./enforce/config-source.ts";
export * from "./enforce/observation-sink.ts";
export * from "./enforce/middleware.ts";
export * from "./enforce/fetch-handler.ts";
export * from "./enforce/clientIp.ts";
export { publicRequest } from "./publicRequest.ts";
export * from "./enforce/rangesSource.ts";
export * from "./enforce/sites.ts";
export * from "./enforce/node.ts";
export * from "./enforce/jwks-cache.ts";
// Connect: how a site gets its credential from its gate without anyone copying a secret.
export * from "./connect/connect.ts";
