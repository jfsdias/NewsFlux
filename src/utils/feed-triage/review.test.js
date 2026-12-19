/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  getTriageReview,
  normalizeTriageReviewResponse,
  TRIAGE_REVIEW_ENDPOINT,
  triageReviewEndpoint,
} from "./review.js"

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body })

test("the endpoint is gated by the same build flag as /v1/rank and /v1/near-duplicates", () => {
  assert.equal(triageReviewEndpoint("1"), TRIAGE_REVIEW_ENDPOINT)
  assert.equal(triageReviewEndpoint("0"), null)
  assert.equal(triageReviewEndpoint(), null)
  assert.equal(triageReviewEndpoint("1", "/custom"), "/custom")
})

test("the request carries only id, feed_id, kind, title and pair_title", async () => {
  let sent = null
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers }
    return okResponse({ available: true, verdicts: [], reason_code: null, persistent_state: false })
  }
  const items = [
    { id: 1, feed_id: 10, kind: "clickbait", title: "You won't believe this" },
    { id: 2, feed_id: 10, kind: "dup_pair", title: "Rate held", pair_title: "Rate held again" },
  ]
  const result = await getTriageReview(items, {
    fetchImpl,
    auth: { token: "k", server: "https://m.example" },
  })
  assert.equal(sent.url, TRIAGE_REVIEW_ENDPOINT)
  assert.deepEqual(sent.body, { items })
  assert.equal(sent.headers["X-Miniflux-API-Key"], "k")
  assert.equal(sent.headers["X-NewsFlux-Miniflux-Server"], "https://m.example")
  assert.equal(result.available, true)
  assert.deepEqual(result.verdicts, [])
  assert.equal(result.reasonCode, null)
})

test("verdicts are normalized and strict about shapes", () => {
  const normalized = normalizeTriageReviewResponse({
    available: true,
    verdicts: [
      { id: 3, kind: "clickbait", verdict: "confirm", signals: ["curiosity_gap", 7] },
      { id: "pair:5:9", kind: "dup_pair", verdict: "confirm", signals: ["same_event"] },
    ],
    reason_code: "GATEWAY_UNREACHABLE",
    persistent_state: false,
  })
  assert.deepEqual(normalized.verdicts, [
    { id: 3, kind: "clickbait", verdict: "confirm", signals: ["curiosity_gap"] },
    { id: "pair:5:9", kind: "dup_pair", verdict: "confirm", signals: ["same_event"] },
  ])
  assert.equal(normalized.reasonCode, "GATEWAY_UNREACHABLE")

  for (const bad of [
    {
      available: true,
      verdicts: [{ id: 1, kind: "clickbait", verdict: "maybe" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: 1, kind: "other", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: -1, kind: "clickbait", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: "pair:5:9", kind: "clickbait", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: "pair:5:5", kind: "dup_pair", verdict: "confirm" }],
      persistent_state: false,
    },
    { available: true, verdicts: [], persistent_state: true },
    { nope: true },
  ]) {
    assert.throws(() => normalizeTriageReviewResponse(bad), TypeError)
  }
})

test("available:false is a normal answer, HTTP errors throw, >40 items throw", async () => {
  const unavailable = await getTriageReview(
    [{ id: 1, feed_id: 1, kind: "clickbait", title: "T" }],
    {
      fetchImpl: async () =>
        okResponse({
          available: false,
          verdicts: [],
          reason_code: "TRIAGE_LLM_NOT_CONFIGURED",
          persistent_state: false,
        }),
      auth: { token: "k", server: "https://m.example" },
    },
  )
  assert.equal(unavailable.available, false)
  assert.equal(unavailable.reasonCode, "TRIAGE_LLM_NOT_CONFIGURED")

  await assert.rejects(
    () =>
      getTriageReview([{ id: 1, feed_id: 1, kind: "clickbait", title: "T" }], {
        fetchImpl: async () => ({ ok: false, status: 503 }),
        auth: { token: "k", server: "https://m.example" },
      }),
    /HTTP 503/,
  )
  await assert.rejects(
    () =>
      getTriageReview(
        Array.from({ length: 41 }, (_, i) => ({
          id: i + 1,
          feed_id: 1,
          kind: "clickbait",
          title: "T",
        })),
        {
          fetchImpl: async () => okResponse({}),
          auth: { token: "k", server: "https://m.example" },
        },
      ),
    /40/,
  )
  await assert.rejects(
    () =>
      getTriageReview([{ id: 1, feed_id: 1, kind: "clickbait", title: "T" }], {
        fetchImpl: async () => okResponse({}),
      }),
    /API key/,
  )
})

test("an empty item list never hits the network", async () => {
  let called = false
  const result = await getTriageReview([], {
    fetchImpl: async () => {
      called = true
      return okResponse({})
    },
    auth: { token: "k", server: "https://m.example" },
  })
  assert.equal(called, false)
  assert.equal(result.available, false)
})
