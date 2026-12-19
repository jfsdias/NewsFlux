import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const requestModule = await import("./story-candidate-request.js")
const {
  STORY_CANDIDATE_ENTRY_LIMIT,
  STORY_EMBEDDING_DIGEST,
  createStoryCandidateRequest,
  normalizeStoryCandidateResponse,
} = requestModule

const MODEL = {
  candidate_k: 250,
  embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
  reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
}

const entry = (overrides = {}) => ({
  id: 10,
  title: "  Example headline  ",
  published_at: "2026-10-23T12:00:00Z",
  feed: { id: 3 },
  ...overrides,
})

test("normalizes Home entries to the minimal story-ranking contract", () => {
  const request = createStoryCandidateRequest([
    entry({ id: 11, published_at: "2026-10-23T12:00:00Z" }),
    entry({ id: 9, published_at: "2026-10-24T12:00:00Z", feed: { id: 7 } }),
    entry({ id: 10, title: "Duplicate ignored" }),
    entry(),
    entry({ id: null }),
  ])

  assert.equal(STORY_CANDIDATE_ENTRY_LIMIT, 200)
  assert.equal(STORY_EMBEDDING_DIGEST, MODEL.embedding_digest)
  assert.deepEqual(request.entries, [
    {
      id: 9,
      feed_id: 7,
      published_at: "2026-10-24T12:00:00Z",
      title: "Example headline",
    },
    {
      id: 10,
      feed_id: 3,
      published_at: "2026-10-23T12:00:00Z",
      title: "Example headline",
    },
    {
      id: 11,
      feed_id: 3,
      published_at: "2026-10-23T12:00:00Z",
      title: "Example headline",
    },
  ])
  assert.match(request.requestKey, /^story-candidates:/)
})

test("caps the candidate snapshot at the 200 newest valid entries", () => {
  const entries = Array.from({ length: 205 }, (_, index) =>
    entry({
      id: index + 1,
      published_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }),
  )

  const request = createStoryCandidateRequest(entries)

  assert.equal(request.entries.length, 200)
  assert.equal(request.entries[0].id, 205)
  assert.equal(request.entries.at(-1).id, 6)
})

test("rejects response fields that could silently turn ranking into identity decisions", () => {
  assert.throws(
    () =>
      normalizeStoryCandidateResponse({
        candidates: [
          {
            entry_a_id: 10,
            entry_b_id: 11,
            rank: 1,
            qwen_score: 0.7,
            reranker_score: 2.1,
            same_story: true,
          },
        ],
        model: MODEL,
      }),
    /identity decision/i,
  )
})

test("rejects model provenance drift", () => {
  assert.throws(
    () =>
      normalizeStoryCandidateResponse({
        candidates: [],
        model: { ...MODEL, embedding_digest: "different" },
      }),
    /model contract mismatch/i,
  )
})

test("accepts a LiteLLM-served embedding only with the baseline dimension and no digest", () => {
  const litellm = {
    ...MODEL,
    embedding_backend: "litellm",
    embedding_digest: null,
    embedding_dimension: 1024,
  }
  const normalized = normalizeStoryCandidateResponse({ candidates: [], model: litellm })
  assert.equal(normalized.model.embeddingBackend, "litellm")
  assert.equal(normalized.model.embeddingDigest, null)
  for (const model of [
    { ...litellm, embedding_dimension: 768 },
    { ...litellm, embedding_dimension: undefined },
    { ...litellm, embedding_digest: "claimed" },
    { ...litellm, embedding_backend: "openai" },
    { ...MODEL, embedding_backend: "ollama", embedding_digest: null, embedding_dimension: 1024 },
  ]) {
    assert.throws(
      () => normalizeStoryCandidateResponse({ candidates: [], model }),
      /model contract mismatch/i,
    )
  }
})

test("accepts a LiteLLM chat reranker only by alias and without a revision", () => {
  const chat = {
    ...MODEL,
    embedding_backend: "litellm",
    embedding_digest: null,
    embedding_dimension: 1024,
    reranker_backend: "litellm",
    reranker: "mistral/mistral-small-2603",
    reranker_revision: null,
  }
  const normalized = normalizeStoryCandidateResponse({ candidates: [], model: chat })
  assert.equal(normalized.model.rerankerBackend, "litellm")
  assert.equal(normalized.model.reranker, "mistral/mistral-small-2603")
  assert.equal(normalized.model.rerankerRevision, null)
  for (const model of [
    { ...chat, reranker_revision: "claimed" },
    { ...chat, reranker: "" },
    { ...chat, reranker: "bad alias; rm" },
    { ...chat, reranker_backend: "cohere" },
    { ...MODEL, reranker_backend: "qwen", reranker_revision: null },
  ]) {
    assert.throws(
      () => normalizeStoryCandidateResponse({ candidates: [], model }),
      /model contract mismatch/i,
    )
  }
})

test("accepts ranked pairs only and freezes the normalized response", () => {
  const normalized = normalizeStoryCandidateResponse({
    candidates: [
      {
        entry_a_id: 10,
        entry_b_id: 11,
        rank: 1,
        qwen_score: 0.7,
        reranker_score: 2.1,
      },
    ],
    model: MODEL,
  })

  assert.deepEqual(normalized.candidates, [
    {
      entryAId: 10,
      entryBId: 11,
      rank: 1,
      qwenScore: 0.7,
      rerankerScore: 2.1,
    },
  ])
  assert.deepEqual(normalized.model, {
    candidateK: 250,
    rerankerBackend: "qwen",
    rerankerRevision: MODEL.reranker_revision,
    reranker: null,
    embeddingBackend: "ollama",
    embeddingDigest: MODEL.embedding_digest,
  })
  assert.equal(Object.isFrozen(normalized), true)
  assert.equal(Object.isFrozen(normalized.candidates), true)
})

test("the profile id is part of the request key, so switching profiles invalidates the cache", () => {
  const base = createStoryCandidateRequest([entry(), entry({ id: 11 })])
  const alpha = createStoryCandidateRequest([entry(), entry({ id: 11 })], undefined, "qwen-local")
  const beta = createStoryCandidateRequest(
    [entry(), entry({ id: 11 })],
    undefined,
    "mistral-hosted",
  )
  assert.match(alpha.requestKey, /^story-candidates:qwen-local:/)
  assert.match(beta.requestKey, /^story-candidates:mistral-hosted:/)
  assert.notEqual(alpha.requestKey, beta.requestKey)
  assert.notEqual(alpha.requestKey, base.requestKey)
  assert.equal(
    createStoryCandidateRequest([entry(), entry({ id: 11 })], undefined, null).requestKey,
    base.requestKey,
  )
  assert.equal(
    createStoryCandidateRequest([entry(), entry({ id: 11 })], undefined, "").requestKey,
    base.requestKey,
  )
})

test("normalizes the profile and thresholds the rank response reports", () => {
  const response = normalizeStoryCandidateResponse({
    candidates: [{ entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 }],
    model: MODEL,
    profile: "qwen-local",
    thresholds: {
      min_score: 2.5,
      max_rank: 8,
      min_local_similarity: 0.3,
      near_dup_min_cosine: 0.9,
    },
  })
  assert.equal(response.profile, "qwen-local")
  assert.deepEqual(response.thresholds, {
    minScore: 2.5,
    maxRank: 8,
    minLocalSimilarity: 0.3,
    nearDupMinCosine: 0.9,
  })
})

test("an older sidecar without profile or thresholds falls back to nulls", () => {
  const response = normalizeStoryCandidateResponse({
    candidates: [{ entry_a_id: 1, entry_b_id: 2, rank: 1, qwen_score: 0.8, reranker_score: 4.2 }],
    model: MODEL,
  })
  assert.equal(response.profile, null)
  assert.equal(response.thresholds, null)
  assert.equal(
    normalizeStoryCandidateResponse({
      candidates: [],
      model: MODEL,
      profile: "",
      thresholds: { min_score: "high" },
    }).thresholds,
    null,
  )
})

const PROFILE_DOC = {
  default: "qwen-local",
  profiles: [
    {
      id: "qwen-local",
      label: "Qwen (local)",
      locality: "local",
      available: true,
      calibration: {
        status: "calibrated",
        dataset: "R3C holdout",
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
    {
      id: "mistral-hosted",
      label: "Mistral (hosted)",
      locality: "hosted",
      available: false,
      reason_code: "LITELLM_KEY_MISSING",
      calibration: {
        status: "provisional",
        dataset: "R3C holdout",
        date: "2026-12-18",
        precision_at_10: null,
        precision_at_20: null,
      },
      thresholds: {
        min_score: 2.125,
        max_rank: 10,
        min_local_similarity: 0.2,
        near_dup_min_cosine: 0.92,
      },
    },
  ],
}

test("normalizes the /v1/profiles document, keeping the unavailable reason code only", () => {
  const { default: defaultId, profiles } = requestModule.normalizeStoryProfilesResponse(PROFILE_DOC)
  assert.equal(defaultId, "qwen-local")
  assert.equal(profiles.length, 2)
  const [local, hosted] = profiles
  assert.equal(local.locality, "local")
  assert.equal(local.available, true)
  assert.equal(local.reasonCode, null)
  assert.equal(local.calibration.status, "calibrated")
  assert.equal(local.calibration.precisionAt10, 0.9)
  assert.deepEqual(local.thresholds, {
    minScore: 2.125,
    maxRank: 10,
    minLocalSimilarity: 0.2,
    nearDupMinCosine: 0.92,
  })
  assert.equal(hosted.available, false)
  assert.equal(hosted.reasonCode, "LITELLM_KEY_MISSING")
  assert.equal("reason" in hosted, false, "free-text server reasons are dropped, never rendered")
  assert.equal(hosted.calibration.status, "provisional")
  assert.equal(hosted.calibration.precisionAt10, null)
})

test("reason codes are classified: known codes map to locale strings, anything else is generic", () => {
  assert.equal(requestModule.isKnownProfileReasonCode("LITELLM_KEY_MISSING"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("GATEWAY_UNREACHABLE"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("OLLAMA_UNREACHABLE"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("LITELLM_NOT_CONFIGURED"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("GATEWAY_KEY_REJECTED"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("LOCAL_RERANKER_MISSING"), true)
  // The server sends INFERENCE_FAILED when a profile's backend fails mid-ranking (transport
  // errors included): it must be a known code so the UI can show a localized string.
  assert.equal(requestModule.isKnownProfileReasonCode("INFERENCE_FAILED"), true)
  assert.equal(requestModule.isKnownProfileReasonCode("SOMETHING_NEW"), false)
  assert.equal(requestModule.isKnownProfileReasonCode(undefined), false)
})

test("every localized reason code in en-US.json is a known code, and every known code has a string", () => {
  const phrases = JSON.parse(
    readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"),
  )
  const { reasons } = phrases.similarity_profile
  // The server's reason codes each map to a plain-language string here (never raw server text),
  // and the sets match exactly: no known code without a string, no string for an unknown code.
  assert.deepEqual(Object.keys(reasons).toSorted(), [
    "GATEWAY_KEY_REJECTED",
    "GATEWAY_UNREACHABLE",
    "INFERENCE_FAILED",
    "LITELLM_KEY_MISSING",
    "LITELLM_NOT_CONFIGURED",
    "LOCAL_RERANKER_MISSING",
    "OLLAMA_UNREACHABLE",
  ])
  for (const [code, text] of Object.entries(reasons)) {
    assert.equal(requestModule.isKnownProfileReasonCode(code), true, code)
    assert.equal(typeof text, "string")
    assert.ok(text.trim().length > 0, code)
  }
  assert.ok(reasons.INFERENCE_FAILED, "INFERENCE_FAILED must have an en-US message")
})

test("rejects malformed /v1/profiles documents", () => {
  const { normalizeStoryProfilesResponse } = requestModule
  for (const bad of [
    {},
    { default: "x", profiles: [] },
    { default: "missing", profiles: PROFILE_DOC.profiles },
    { default: "qwen-local", profiles: [...PROFILE_DOC.profiles, PROFILE_DOC.profiles[0]] },
    { default: "qwen-local", profiles: [{ ...PROFILE_DOC.profiles[0], locality: "cloud" }] },
    {
      default: "qwen-local",
      profiles: [{ ...PROFILE_DOC.profiles[1], available: false, reason_code: undefined }],
    },
    // A free-text reason without a code is not enough: codes only, never server text.
    {
      default: "qwen-local",
      profiles: [
        { ...PROFILE_DOC.profiles[1], available: false, reason_code: undefined, reason: "motivo" },
      ],
    },
    {
      default: "qwen-local",
      profiles: [{ ...PROFILE_DOC.profiles[0], calibration: { status: "guessed" } }],
    },
  ]) {
    assert.throws(
      () => normalizeStoryProfilesResponse(bad),
      TypeError,
      JSON.stringify(bad).slice(0, 80),
    )
  }
})
