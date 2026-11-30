/**
 * The two calls the plugin makes to naulon (the plugin API a reference manager uses):
 *
 *   check: one sentence against one work, with the passage the writer pinned, graded as the
 *          Manuscripts editor grades it. Costs one research credit, from the person's own credits.
 *   seal:  the item's pinned sentences as a Manuscripts draft, sealed into a lockfile.
 *
 * Every outcome is a value, never a throw: `{ ok: true, … }` or `{ ok: false, reason }`, where the
 * reason names what the person can do (reconnect, allow checks, add credits, wait).
 *
 * `session` supplies `fetch`, the API origin, the current access token and a way to renew it.
 */
export const CHECK_PATH = "/_naulon/v1/plugin/check-sentence";
export const SEAL_PATH = "/_naulon/v1/plugin/lockfile";

const retryAfter = (res, body) => {
  const n = Number(res.headers.get("retry-after") ?? body?.retryAfterSec);
  return Number.isFinite(n) && n > 0 ? n : 60;
};

async function post(session, path, payload) {
  const send = async (token) =>
    session.fetch(`${session.api}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  let res;
  try {
    const token = await session.access();
    if (!token) return { status: 0, reason: "reconnect" };
    res = await send(token);
    if (res.status === 401) {
      const renewed = await session.renew();
      if (!renewed) return { status: 0, reason: "reconnect" };
      res = await send(renewed);
    }
  } catch {
    return { status: 0, reason: "offline" };
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, res, body };
}

/**
 * What a refusal means to the person, by status. `scopeReason` names what a 403 for a missing scope
 * asks of them: checks are allowed in naulon, a seal needs the connection made again with draft access.
 */
function refusal({ status, res, body, reason }, scopeReason) {
  if (reason) return { ok: false, reason };
  switch (status) {
    case 401:
      return { ok: false, reason: "reconnect" };
    case 403:
      return { ok: false, reason: /insufficient_scope/.test(res.headers.get("www-authenticate") ?? "") ? scopeReason : "reconnect" };
    case 402:
      return { ok: false, reason: "no_credits" };
    case 429:
      return { ok: false, reason: "rate_limited", retryAfterSec: retryAfter(res, body) };
    case 409:
    case 503:
      return { ok: false, reason: "busy", retryAfterSec: retryAfter(res, body) };
    case 404:
      return { ok: false, reason: "not_offered" };
    case 400:
      return { ok: false, reason: "invalid" };
    case 413:
      return { ok: false, reason: "too_large" };
    default:
      return { ok: false, reason: "unavailable" };
  }
}

/** The grade of `sentence` against `work`, read at the pinned passage. */
export async function check(session, { work, sentence, pin }) {
  const r = await post(session, CHECK_PATH, { work, sentence, ...(pin ? { pin } : {}) });
  if (r.status === 200 && r.body && typeof r.body.grade === "object" && r.body.grade) return { ok: true, grade: r.body.grade };
  return refusal(r, "allow_checks");
}

/**
 * The document sealed as a lockfile. A draft someone edited in naulon is not overwritten: the server
 * answers 202 with the changes held for review, reported here as `in_review` with the draft's address.
 */
export async function seal(session, doc) {
  const r = await post(session, SEAL_PATH, doc);
  if (r.status === 200 && r.body && typeof r.body.hash === "string") return { ok: true, hash: r.body.hash, draft: r.body.draft };
  if (r.status === 202 && r.body) return { ok: false, reason: "in_review", changes: r.body.changes, draft: r.body.draft };
  return refusal(r, "allow_drafts");
}
