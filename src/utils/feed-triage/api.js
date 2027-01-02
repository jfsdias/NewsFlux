// Client for the feed-triage L2 endpoint: POST /api/story-candidates/v1/near-duplicates on the
// story ranker sidecar. Same privacy contract as /v1/rank — the request carries only
// id/feed_id/published_at/title (createStoryCandidateRequest enforces exactly that) — same
// auth headers, same build flag (VITE_STORY_CANDIDATE_RANKING). The caller treats every failure
// as fail-open: error/429/flag off means L1+L3 still run without L2.

// Node's direct contract tests require explicit sibling extensions.
// eslint-disable-next-line import/no-relative-parent-imports -- the build flag lives in one place only, so the minified bundle keeps a single flag ternary for the release governance bundle check
import { storyCandidateRankingEndpoint } from "../story-candidate-api.js" // eslint-disable-line import/extensions
import {
  createStoryCandidateRequest,
  STORY_CANDIDATE_K,
  // eslint-disable-next-line import/no-relative-parent-imports -- reuses the rank request builder (privacy contract) one level up
} from "../story-candidate-request.js" // eslint-disable-line import/extensions

export const NEAR_DUPLICATES_ENDPOINT = "/api/story-candidates/v1/near-duplicates"

// The near-duplicates endpoint when this build enables story candidate ranking, else null (same
// flag as /v1/rank, read through storyCandidateRankingEndpoint so the release governance bundle
// check still finds exactly one flag ternary in the minified bundle).
export const nearDuplicatesEndpoint = (configured, endpoint = NEAR_DUPLICATES_ENDPOINT) =>
  storyCandidateRankingEndpoint(configured, endpoint)

const normalizePositiveInteger = (value) => {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
}

const normalizePair = (pair) => {
  const entryAId = normalizePositiveInteger(pair?.entry_a_id)
  const entryBId = normalizePositiveInteger(pair?.entry_b_id)
  const cosine = pair?.cosine
  if (
    entryAId === null ||
    entryBId === null ||
    entryAId === entryBId ||
    !Number.isFinite(cosine) ||
    Math.abs(cosine) > 1 + 1e-6
  ) {
    return null
  }
  return Object.freeze({
    entryAId: Math.min(entryAId, entryBId),
    entryBId: Math.max(entryAId, entryBId),
    cosine: Math.max(-1, Math.min(1, cosine)),
  })
}

export const normalizeNearDuplicatesResponse = (response) => {
  if (!Array.isArray(response?.pairs)) {
    throw new TypeError("Invalid near-duplicates response")
  }
  if (
    Number(response?.model?.candidate_k) !== STORY_CANDIDATE_K ||
    response?.persistent_state !== false
  ) {
    throw new TypeError("Near-duplicates model contract mismatch")
  }
  const seen = new Set()
  const pairs = response.pairs.map((pair) => normalizePair(pair)).filter(Boolean)
  for (const pair of pairs) {
    const key = `${pair.entryAId}:${pair.entryBId}`
    if (seen.has(key)) {
      throw new TypeError("Near-duplicates response contains duplicate pairs")
    }
    seen.add(key)
  }
  // The cosine floor the server actually used (the active profile's near_dup_min_cosine, or the
  // STORY_RANKER_NEAR_DUP_MIN_COSINE fallback). An older sidecar does not send it: null, and the
  // caller keeps its frozen constant.
  const rawMinCosine = Number(response?.near_dup_min_cosine)
  const nearDupMinCosine =
    Number.isFinite(rawMinCosine) && rawMinCosine >= 0 && rawMinCosine <= 1 ? rawMinCosine : null
  return Object.freeze({ pairs: Object.freeze(pairs), nearDupMinCosine })
}

// Same sidecar auth as the rank call: the caller's Miniflux API key. A real Origin header is
// required by the service (see story-candidate-api.js), so the referrer policy is relaxed here too.
const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Near-duplicate detection requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

/**
 * @param {Array<Object>} entries
 * @param {{ fetchImpl?: Function, signal?: AbortSignal, auth?: Object,
 *   profile?: string | null }} [options]
 */
export const getNearDuplicates = async (
  entries,
  { fetchImpl = globalThis.fetch, signal, auth, profile = null } = {},
) => {
  const request = createStoryCandidateRequest(entries)
  if (request.entries.length < 2) {
    return normalizeNearDuplicatesResponse({
      pairs: [],
      model: { candidate_k: STORY_CANDIDATE_K },
      persistent_state: false,
    })
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Near-duplicate detection requires fetch")
  }

  const headers = { "content-type": "application/json", ...authHeaders(auth) }
  const post = async (body) =>
    fetchImpl(NEAR_DUPLICATES_ENDPOINT, {
      method: "POST",
      mode: "same-origin",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "strict-origin",
      headers,
      body: JSON.stringify(body),
      signal,
    })

  // `profile` is the similarity profile chosen in Settings (null = the server default), sent along
  // so the sidecar reads near_dup_min_cosine from that profile.
  const body = { entries: request.entries }
  if (typeof profile === "string" && profile) {
    body.profile = profile
  }
  const response = await post(body)

  if (!response?.ok) {
    // A chosen profile the server does not know or cannot run answers 400 PROFILE_UNAVAILABLE:
    // fall back to the server default exactly once and report it (same rule as /v1/rank).
    if (response?.status === 400 && typeof profile === "string" && profile) {
      let errorBody = /** @type {{ code?: string } | null} */ (null)
      try {
        errorBody = await response.json()
      } catch {
        errorBody = null
      }
      if (errorBody?.code === "PROFILE_UNAVAILABLE") {
        const fallbackResponse = await post({ entries: request.entries })
        if (!fallbackResponse?.ok) {
          throw new Error(
            `Near-duplicate detection failed with HTTP ${fallbackResponse?.status ?? "unknown"}`,
          )
        }
        return {
          ...normalizeNearDuplicatesResponse(await fallbackResponse.json()),
          profileFallback: true,
        }
      }
    }
    throw new Error(`Near-duplicate detection failed with HTTP ${response?.status ?? "unknown"}`)
  }

  return normalizeNearDuplicatesResponse(await response.json())
}
