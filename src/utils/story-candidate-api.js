// Node's direct contract tests require explicit sibling extensions.
import {
  createStoryCandidateRequest,
  normalizeStoryCandidateResponse,
  normalizeStoryProfilesResponse,
  STORY_CANDIDATE_K,
  STORY_EMBEDDING_DIGEST,
  STORY_RERANKER_REVISION,
} from "./story-candidate-request.js" // eslint-disable-line import/extensions

export const STORY_CANDIDATE_ENDPOINT = "/api/story-candidates/v1/rank"
export const STORY_PROFILES_ENDPOINT = "/api/story-candidates/v1/profiles"

// The rank endpoint when this build enables story candidate ranking, else null. On only when the
// build sets VITE_STORY_CANDIDATE_RANKING to exactly "1". The Reader-only release reads this
// helper's minified shape back from the served bundle (bundle_flags in
// ops/deploy/release-governance/ai-functional-release.sh), so keep the two defaults and the ternary.
export const storyCandidateRankingEndpoint = (
  configured = import.meta.env?.VITE_STORY_CANDIDATE_RANKING,
  endpoint = STORY_CANDIDATE_ENDPOINT,
) => (configured === "1" ? endpoint : null)

// `refused` marks a failure that the same list would meet again. Without it the ranker did not get to
// answer: the connection was lost, a proxy did not hear from it (502, 504), there were too many
// requests (429), or it says itself that a later one helps (Retry-After).
const PASSING_STATUSES = new Set([429, 502, 504])
const refusal = (error) => Object.assign(error, { refused: true })

const httpError = (response) => {
  const error = new Error(
    `Story candidate ranking failed with HTTP ${response?.status ?? "unknown"}`,
  )
  const passes = PASSING_STATUSES.has(response?.status) || response?.headers?.has("retry-after")
  return passes ? error : refusal(error)
}

const readCandidates = async (response) => {
  let body
  try {
    body = await response.json()
  } catch (error) {
    // Not JSON is an answer; a body that broke off on the way is a lost connection.
    throw error instanceof SyntaxError ? refusal(error) : error
  }
  try {
    return normalizeStoryCandidateResponse(body)
  } catch (error) {
    throw refusal(error)
  }
}

const emptyResponse = () =>
  normalizeStoryCandidateResponse({
    candidates: [],
    model: {
      candidate_k: STORY_CANDIDATE_K,
      embedding_digest: STORY_EMBEDDING_DIGEST,
      reranker_revision: STORY_RERANKER_REVISION,
    },
  })

// The sidecar authenticates the caller's Miniflux API key, like the reading-signals sidecar.
// A real Origin header is required: under the page's no-referrer policy browsers send
// `Origin: null` for POST, which the service refuses, so the referrer policy is relaxed here.
const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Story candidate ranking requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

/**
 * @param {Array<Object>} entries
 * @param {{ fetchImpl?: Function, signal?: AbortSignal, auth?: Object,
 *   profile?: string | null }} [options]
 */
export const getStoryCandidates = async (
  entries,
  { fetchImpl = globalThis.fetch, signal, auth, profile = null } = {},
) => {
  const request = createStoryCandidateRequest(entries, undefined, profile)
  if (request.entries.length < 2) {
    return emptyResponse()
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Story candidate ranking requires fetch")
  }

  const headers = { "content-type": "application/json", ...authHeaders(auth) }
  // `profile` is optional: absent means the server default, so an old server keeps working.
  const body = { entries: request.entries }
  if (typeof profile === "string" && profile) {
    body.profile = profile
  }
  const response = await fetchImpl(STORY_CANDIDATE_ENDPOINT, {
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

  if (!response?.ok) {
    // A chosen profile the server does not know or cannot run answers 400 PROFILE_UNAVAILABLE:
    // fall back to the server default once and report it, so Home keeps grouping with the default.
    if (response?.status === 400 && typeof profile === "string" && profile) {
      let errorBody = /** @type {{ code?: string } | null} */ (null)
      try {
        errorBody = await response.json()
      } catch {
        errorBody = null
      }
      if (errorBody?.code === "PROFILE_UNAVAILABLE") {
        const fallbackResponse = await fetchImpl(STORY_CANDIDATE_ENDPOINT, {
          method: "POST",
          mode: "same-origin",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "strict-origin",
          headers,
          body: JSON.stringify({ entries: request.entries }),
          signal,
        })
        if (!fallbackResponse?.ok) {
          throw httpError(fallbackResponse)
        }
        return {
          ...(await readCandidates(fallbackResponse)),
          profileFallback: true,
        }
      }
    }
    throw httpError(response)
  }

  return readCandidates(response)
}

/**
 * The similarity profiles the server declares (GET /v1/profiles). Same authentication and same
 * fail-open rule as ranking: on any error the caller keeps the server default.
 *
 * @param {{ fetchImpl?: Function, signal?: AbortSignal, auth?: Object }} [options]
 */
export const getStoryProfiles = async ({ fetchImpl = globalThis.fetch, signal, auth } = {}) => {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Story profile listing requires fetch")
  }
  const response = await fetchImpl(STORY_PROFILES_ENDPOINT, {
    method: "GET",
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "strict-origin",
    headers: authHeaders(auth),
    signal,
  })

  if (!response?.ok) {
    throw new Error(`Story profile listing failed with HTTP ${response?.status ?? "unknown"}`)
  }

  return normalizeStoryProfilesResponse(await response.json())
}
