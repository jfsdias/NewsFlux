// Client for the feed-triage LLM review: POST /api/story-candidates/v1/triage-review on the
// story ranker sidecar. Same privacy contract as /v1/near-duplicates — the request carries only
// id/feed_id/kind/title(/pair_title), never bodies or URLs — same auth headers, same build flag
// (VITE_STORY_CANDIDATE_RANKING). The caller treats every failure as fail-open: the groups stay
// exactly as the heuristics left them and nothing is surfaced as an error.

// Node's direct contract tests require explicit sibling extensions.
// eslint-disable-next-line import/no-relative-parent-imports -- the build flag lives in one place only, so the minified bundle keeps a single flag ternary for the release governance bundle check
import { storyCandidateRankingEndpoint } from "../story-candidate-api.js" // eslint-disable-line import/extensions

import { isDupPairReviewId, TRIAGE_REVIEW_MAX_ITEMS } from "./triage.js" // eslint-disable-line import/extensions

export const TRIAGE_REVIEW_ENDPOINT = "/api/story-candidates/v1/triage-review"

// Server-side cap (services/story_ranker/triage_review.py, TRIAGE_REVIEW_TITLE_MAX_CHARS): the
// sidecar rejects a longer title with a 400 (detail title_too_long / pair_title_too_long). The
// cap counts CODE POINTS on both sides (Python len() server-side), so the client measures and
// cuts in code points too — never in UTF-16 units, where slice() can split a surrogate pair and
// send the server a lone surrogate. The client truncates on a word boundary BEFORE sending, so a
// well-behaved client never trips the 400 and the prompt stays inside the provable cost bound.
export const TRIAGE_REVIEW_TITLE_MAX_CHARS = 300

// Grapheme segmenter when the runtime has one, so a cut never splits a multi-code-point emoji
// (ZWJ sequences, flags) either. The cap itself stays in code points, like the server's.
const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null

// How many code points of `text` fit in `cap` without splitting the last grapheme cluster.
const graphemeSafeCut = (text, cap) => {
  if (!graphemeSegmenter) {
    return cap
  }
  let count = 0
  for (const { segment } of graphemeSegmenter.segment(text)) {
    const { length } = [...segment]
    if (count + length > cap) {
      break
    }
    count += length
  }
  return count
}

/**
 * A title clipped to at most TRIAGE_REVIEW_TITLE_MAX_CHARS code points, cut on a word boundary
 * (the last whitespace inside the window) so no word is sliced in half; a title with no boundary
 * in the window is hard-cut at the cap. The cut is made in code points (Array.from), and with
 * Intl.Segmenter when available never inside a grapheme cluster, so no surrogate pair is ever
 * split. Idempotent: an already-short title is returned as is.
 */
export const truncateTitleForReview = (title) => {
  const text = String(title ?? "")
  const points = [...text] // code points: a surrogate pair is one element, never split
  if (points.length <= TRIAGE_REVIEW_TITLE_MAX_CHARS) {
    return text
  }
  const cap = graphemeSafeCut(text, TRIAGE_REVIEW_TITLE_MAX_CHARS)
  const window = points.slice(0, cap)
  // A clean cut ends on a boundary when the next point or the last kept point is whitespace;
  // otherwise the cap sliced a word in half and we cut back to the last whitespace instead.
  const midWord = !/\s/u.test(points[cap] ?? "") && !/\s/u.test(points[cap - 1] ?? "")
  if (!midWord) {
    return window.join("")
  }
  let boundary = 0 // start of the partial word that crosses the cap
  for (let i = cap - 1; i >= 0; i -= 1) {
    if (/\s/u.test(window[i])) {
      boundary = i
      break
    }
  }
  return (boundary > 0 ? window.slice(0, boundary) : window).join("").trimEnd()
}

// The items exactly as they go on the wire: only dup_pair items, titles truncated to the cap.
const wireItems = (items) =>
  items.map((item) => {
    if (item?.kind !== "dup_pair") {
      throw new TypeError("Invalid triage-review item")
    }
    return {
      ...item,
      title: truncateTitleForReview(item?.title),
      ...("pair_title" in (item ?? {})
        ? { pair_title: truncateTitleForReview(item.pair_title) }
        : {}),
    }
  })

// The triage-review endpoint when this build enables story candidate ranking, else null (same
// flag as /v1/rank and /v1/near-duplicates, read through storyCandidateRankingEndpoint so the
// release governance bundle check still finds exactly one flag ternary in the minified bundle).
export const triageReviewEndpoint = (configured, endpoint = TRIAGE_REVIEW_ENDPOINT) =>
  storyCandidateRankingEndpoint(configured, endpoint)

const REVIEW_KINDS = Object.freeze(["dup_pair"])
const REVIEW_VERDICTS = Object.freeze(["confirm", "clear"])

const normalizeVerdict = (verdict) => {
  const rawId = verdict?.id
  const kind = verdict?.kind
  const value = verdict?.verdict
  // A dup_pair item id is the deterministic `pair:<min>:<max>` string (or a positive int).
  const id = kind === "dup_pair" && isDupPairReviewId(rawId) ? rawId : Number(rawId)
  if (
    !(typeof id === "string" || (Number.isSafeInteger(id) && id > 0)) ||
    !REVIEW_KINDS.includes(kind) ||
    !REVIEW_VERDICTS.includes(value)
  ) {
    throw new TypeError("Invalid triage-review verdict")
  }
  const signals = Array.isArray(verdict?.signals)
    ? verdict.signals.filter((signal) => typeof signal === "string").slice(0, 8)
    : []
  return Object.freeze({ id, kind, verdict: value, signals: Object.freeze(signals) })
}

export const normalizeTriageReviewResponse = (response) => {
  if (typeof response?.available !== "boolean") {
    throw new TypeError("Invalid triage-review response")
  }
  if (response?.persistent_state !== false) {
    throw new TypeError("Triage-review contract mismatch")
  }
  if (!Array.isArray(response?.verdicts)) {
    throw new TypeError("Invalid triage-review verdicts")
  }
  const verdicts = response.verdicts.map((verdict) => normalizeVerdict(verdict))
  const reasonCode =
    typeof response?.reason_code === "string" && response.reason_code ? response.reason_code : null
  return Object.freeze({
    available: response.available,
    verdicts: Object.freeze(verdicts),
    reasonCode,
  })
}

// Same sidecar auth as the rank and near-duplicates calls: the caller's Miniflux API key. A real
// Origin header is required by the service, so the referrer policy is relaxed here too.
const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Triage review requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

/**
 * Ask the sidecar to confirm or clear the uncertain triage pairs (at most 40 items). Throws on
 * HTTP errors so the caller can fail open; an {available: false} body is a normal answer, not an
 * error.
 */
/**
 * @param {Array<Object>} items
 * @param {{ fetchImpl?: Function, signal?: AbortSignal, auth?: Object }} [options]
 */
export const getTriageReview = async (
  items,
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  if (!Array.isArray(items) || items.length === 0) {
    return normalizeTriageReviewResponse({
      available: false,
      verdicts: [],
      reason_code: null,
      persistent_state: false,
    })
  }
  if (items.length > TRIAGE_REVIEW_MAX_ITEMS) {
    throw new RangeError("Triage review accepts at most 40 items per view")
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Triage review requires fetch")
  }

  const response = await fetchImpl(TRIAGE_REVIEW_ENDPOINT, {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "strict-origin",
    headers: { "content-type": "application/json", ...authHeaders(auth) },
    body: JSON.stringify({ items: wireItems(items) }),
    signal,
  })

  if (!response?.ok) {
    throw new Error(`Triage review failed with HTTP ${response?.status ?? "unknown"}`)
  }

  return normalizeTriageReviewResponse(await response.json())
}
