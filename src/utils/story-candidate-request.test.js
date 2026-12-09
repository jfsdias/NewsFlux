import assert from "node:assert/strict"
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
