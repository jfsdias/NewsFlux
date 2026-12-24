import assert from "node:assert/strict"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const apiModule = await import("./story-candidate-api.js")
const { getStoryCandidates, STORY_CANDIDATE_ENDPOINT, storyCandidateRankingEndpoint } = apiModule

const entries = [
  {
    id: 1,
    title: "Headline A",
    published_at: "2026-10-23T12:00:00Z",
    feed: { id: 10 },
  },
  {
    id: 2,
    title: "Headline B",
    published_at: "2026-10-23T13:00:00Z",
    feed: { id: 20 },
  },
]

const auth = { server: "https://miniflux.example", token: "synthetic-key" }
const unavailableFetch = async () => ({ ok: false, status: 503 })

test("ranking is on only when the build flag is exactly 1", () => {
  assert.equal(storyCandidateRankingEndpoint("1"), STORY_CANDIDATE_ENDPOINT)
  for (const configured of [undefined, "", "0", "true", " 1", "1 "]) {
    assert.equal(storyCandidateRankingEndpoint(configured), null, String(configured))
  }
  // Node has no import.meta.env: the default build is off.
  assert.equal(storyCandidateRankingEndpoint(), null)
})

test("posts only minimal article metadata to the same-origin rank endpoint", async () => {
  const calls = []
  const fetchImpl = async (...args) => {
    calls.push(args)
    return {
      ok: true,
      json: async () => ({
        candidates: [
          { entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 },
        ],
        model: {
          candidate_k: 250,
          embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
          reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
        },
      }),
    }
  }

  const result = await getStoryCandidates(entries, { fetchImpl, auth })

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], "/api/story-candidates/v1/rank")
  assert.equal(calls[0][1].method, "POST")
  assert.equal(calls[0][1].credentials, "omit")
  assert.equal(calls[0][1].referrerPolicy, "strict-origin")
  assert.deepEqual(calls[0][1].headers, {
    "content-type": "application/json",
    "X-Miniflux-API-Key": "synthetic-key",
    "X-NewsFlux-Miniflux-Server": "https://miniflux.example",
  })
  assert.deepEqual(JSON.parse(calls[0][1].body), {
    entries: [
      { id: 2, feed_id: 20, published_at: "2026-10-23T13:00:00Z", title: "Headline B" },
      { id: 1, feed_id: 10, published_at: "2026-10-23T12:00:00Z", title: "Headline A" },
    ],
  })
  assert.equal(result.candidates[0].rank, 1)
})

test("throws on service failure so Home can fail open without changing its projection", async () => {
  await assert.rejects(() => getStoryCandidates(entries, { fetchImpl: unavailableFetch, auth }), {
    message: /503/,
    refused: true,
  })
})

const answer =
  (status, headers = {}) =>
  async () =>
    new Response("{}", { status, headers })

const rejection = async (fetchImpl) => {
  try {
    await getStoryCandidates(entries, { fetchImpl, auth })
  } catch (error) {
    return error
  }
  return assert.fail("the request should fail")
}

test("tells a refusal from a request that may be answered later", async () => {
  for (const status of [400, 401, 403, 500, 503]) {
    const error = await rejection(answer(status))
    assert.equal(error.refused, true, `HTTP ${status}`)
  }
  for (const fetchImpl of [
    answer(502),
    answer(504),
    answer(429, { "retry-after": "5" }),
    answer(503, { "retry-after": "5" }),
    async () => {
      throw new TypeError("Load failed")
    },
    // The headers arrived, the body did not.
    async () => ({
      ok: true,
      json: async () => {
        throw new TypeError("network error")
      },
    }),
  ]) {
    const error = await rejection(fetchImpl)
    assert.equal(error.refused, undefined, error.message)
  }
})

test("an answer the app cannot use is a refusal", async () => {
  for (const body of ["<!doctype html>", "{}", '{"candidates":[],"model":{"candidate_k":1}}']) {
    const error = await rejection(async () => new Response(body))
    assert.equal(error.refused, true, body)
  }
})

test("refuses to call the sidecar without the Miniflux credential", async () => {
  let called = false
  const fetchImpl = async () => {
    called = true
    return { ok: true }
  }
  await assert.rejects(() => getStoryCandidates(entries, { fetchImpl }), /Miniflux API key/)
  await assert.rejects(
    () => getStoryCandidates(entries, { fetchImpl, auth: { server: "https://miniflux.example" } }),
    /Miniflux API key/,
  )
  assert.equal(called, false)
})

test("does not need a credential when there is nothing to rank", async () => {
  const result = await getStoryCandidates([], { fetchImpl: unavailableFetch })
  assert.deepEqual(result.candidates, [])
})

test("sends the chosen similarity profile in the rank body only when set", async () => {
  const calls = []
  const fetchImpl = async (...args) => {
    calls.push(args)
    return {
      ok: true,
      json: async () => ({
        candidates: [
          { entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 },
        ],
        model: {
          candidate_k: 250,
          embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
          reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
        },
        profile: "qwen-local",
        thresholds: {
          min_score: 2.125,
          max_rank: 10,
          min_local_similarity: 0.2,
          near_dup_min_cosine: 0.92,
        },
      }),
    }
  }

  const withProfile = await getStoryCandidates(entries, { fetchImpl, auth, profile: "qwen-local" })
  assert.deepEqual(JSON.parse(calls[0][1].body).profile, "qwen-local")
  assert.equal(withProfile.profile, "qwen-local")
  assert.equal(withProfile.thresholds.minScore, 2.125)

  await getStoryCandidates(entries, { fetchImpl, auth })
  assert.equal(JSON.parse(calls[1][1].body).profile, undefined)
  await getStoryCandidates(entries, { fetchImpl, auth, profile: null })
  assert.equal(JSON.parse(calls[2][1].body).profile, undefined)
})

test("lists the server-declared similarity profiles with the same key authentication", async () => {
  const { getStoryProfiles, STORY_PROFILES_ENDPOINT } = apiModule
  assert.equal(STORY_PROFILES_ENDPOINT, "/api/story-candidates/v1/profiles")
  const calls = []
  const fetchImpl = async (...args) => {
    calls.push(args)
    return {
      ok: true,
      json: async () => ({
        default: "qwen-local",
        profiles: [
          {
            id: "qwen-local",
            label: "Qwen (local)",
            locality: "local",
            available: true,
            calibration: {
              status: "calibrated",
              dataset: "R3C",
              date: "2026-10-24",
              precision_at_10: 0.9,
              precision_at_20: 0.6,
            },
            thresholds: {
              min_score: 2.125,
              max_rank: 10,
              min_local_similarity: 0.2,
              near_dup_min_cosine: 0.92,
            },
          },
        ],
      }),
    }
  }
  const result = await getStoryProfiles({ fetchImpl, auth })
  assert.equal(calls[0][0], "/api/story-candidates/v1/profiles")
  assert.equal(calls[0][1].method, "GET")
  assert.equal(calls[0][1].headers["X-Miniflux-API-Key"], "synthetic-key")
  assert.equal(result.default, "qwen-local")
  assert.equal(result.profiles[0].available, true)

  await assert.rejects(() => getStoryProfiles({ fetchImpl: unavailableFetch, auth }), /503/)
  await assert.rejects(() => getStoryProfiles({ fetchImpl }), /Miniflux API key/)
})

test("a 400 PROFILE_UNAVAILABLE for the chosen profile falls back to the server default once", async () => {
  const { getStoryCandidates } = apiModule
  const bodies = []
  const fetchImpl = async (url, options) => {
    bodies.push(JSON.parse(options.body))
    if (bodies.length === 1) {
      return {
        ok: false,
        status: 400,
        json: async () => ({
          error: "profile_unavailable",
          code: "PROFILE_UNAVAILABLE",
          profile: "ghost",
          reason_code: "UNKNOWN_PROFILE",
        }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [
          { entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 },
        ],
        model: {
          candidate_k: 250,
          embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
          reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
        },
        profile: "qwen-local",
        thresholds: {
          min_score: 2.125,
          max_rank: 10,
          min_local_similarity: 0.2,
          near_dup_min_cosine: 0.92,
        },
      }),
    }
  }
  const result = await getStoryCandidates(entries, { fetchImpl, auth, profile: "ghost" })
  assert.equal(bodies.length, 2)
  assert.equal(bodies[0].profile, "ghost")
  assert.equal(bodies[1].profile, undefined, "the retry omits the profile (server default)")
  assert.equal(result.profileFallback, true)
  assert.equal(result.profile, "qwen-local")

  // Without a chosen profile a 400 is a plain failure (no retry).
  let calls = 0
  await assert.rejects(
    () =>
      getStoryCandidates(entries, {
        fetchImpl: async () => {
          calls += 1
          return { ok: false, status: 400, json: async () => ({ code: "PROFILE_UNAVAILABLE" }) }
        },
        auth,
      }),
    { message: /400/, refused: true },
  )
  assert.equal(calls, 1)
})

test("an INFERENCE_FAILED transport failure of the chosen profile also falls back exactly once", async () => {
  // The sidecar answers 400 PROFILE_UNAVAILABLE with reason_code INFERENCE_FAILED when a profile's
  // backend dies mid-ranking (URLError, timeout, ...): the client retries once without `profile`.
  const { getStoryCandidates } = apiModule
  const bodies = []
  const fetchImpl = async (url, options) => {
    bodies.push(JSON.parse(options.body))
    if (bodies.length === 1) {
      return {
        ok: false,
        status: 400,
        json: async () => ({
          error: "profile_unavailable",
          code: "PROFILE_UNAVAILABLE",
          profile: "homebrain-local",
          reason_code: "INFERENCE_FAILED",
        }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [
          { entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 },
        ],
        model: {
          candidate_k: 250,
          embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
          reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
        },
        profile: "qwen-local",
        thresholds: {
          min_score: 2.125,
          max_rank: 10,
          min_local_similarity: 0.2,
          near_dup_min_cosine: 0.92,
        },
      }),
    }
  }
  const result = await getStoryCandidates(entries, { fetchImpl, auth, profile: "homebrain-local" })
  assert.equal(bodies.length, 2, "exactly one fallback request")
  assert.equal(bodies[0].profile, "homebrain-local")
  assert.equal(bodies[1].profile, undefined, "the retry omits the profile (server default)")
  assert.equal(result.profileFallback, true)
  assert.equal(result.profile, "qwen-local")
})
