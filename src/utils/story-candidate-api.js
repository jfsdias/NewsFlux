// Node's direct contract tests require explicit sibling extensions.
import {
  createStoryCandidateRequest,
  normalizeStoryCandidateResponse,
  STORY_CANDIDATE_K,
  STORY_EMBEDDING_DIGEST,
  STORY_RERANKER_REVISION,
} from "./story-candidate-request.js" // eslint-disable-line import/extensions

export const STORY_CANDIDATE_ENDPOINT = "/api/story-candidates/v1/rank"

// The rank endpoint when this build enables story candidate ranking, else null. On only when the
// build sets VITE_STORY_CANDIDATE_RANKING to exactly "1". The Reader-only release reads this
// helper's minified shape back from the served bundle (bundle_flags in
// ops/deploy/release-governance/ai-functional-release.sh), so keep the two defaults and the ternary.
export const storyCandidateRankingEndpoint = (
  configured = import.meta.env?.VITE_STORY_CANDIDATE_RANKING,
  endpoint = STORY_CANDIDATE_ENDPOINT,
) => (configured === "1" ? endpoint : null)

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

export const getStoryCandidates = async (
  entries,
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  const request = createStoryCandidateRequest(entries)
  if (request.entries.length < 2) {
    return emptyResponse()
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Story candidate ranking requires fetch")
  }

  const headers = { "content-type": "application/json", ...authHeaders(auth) }
  const response = await fetchImpl(STORY_CANDIDATE_ENDPOINT, {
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

  if (!response?.ok) {
    throw new Error(`Story candidate ranking failed with HTTP ${response?.status ?? "unknown"}`)
  }

  return normalizeStoryCandidateResponse(await response.json())
}
