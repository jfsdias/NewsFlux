/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  getNearDuplicates,
  NEAR_DUPLICATES_ENDPOINT,
  nearDuplicatesEndpoint,
  normalizeNearDuplicatesResponse,
} from "./api.js"

const ENTRIES = [
  { id: 2, feed: { id: 10 }, title: "B", published_at: "2026-12-18T11:00:00Z" },
  { id: 1, feed: { id: 10 }, title: "A", published_at: "2026-12-18T12:00:00Z" },
]

const okResponse = (pairs) => ({
  ok: true,
  status: 200,
  json: async () => ({
    pairs,
    model: { candidate_k: 250 },
    persistent_state: false,
  }),
})

test("the endpoint is gated by the same build flag as /v1/rank", () => {
  assert.equal(nearDuplicatesEndpoint("1"), NEAR_DUPLICATES_ENDPOINT)
  assert.equal(nearDuplicatesEndpoint("0"), null)
  assert.equal(nearDuplicatesEndpoint(), null)
  assert.equal(nearDuplicatesEndpoint("1", "/custom"), "/custom")
})

test("the request carries only id, feed_id, published_at and title", async () => {
  let sentBody = null
  let sentUrl = null
  const fetchImpl = async (url, init) => {
    sentUrl = url
    sentBody = JSON.parse(init.body)
    return okResponse([{ entry_a_id: 1, entry_b_id: 2, cosine: 0.95 }])
  }
  const result = await getNearDuplicates(
    [
      {
        id: 1,
        feed: { id: 10, title: "Portal" },
        title: "A",
        url: "https://x.invalid/a",
        content: "<p>secret body</p>",
        published_at: "2026-12-18T12:00:00Z",
        status: "unread",
      },
      { id: 2, feed: { id: 10 }, title: "B", published_at: "2026-12-18T11:00:00Z" },
    ],
    { fetchImpl, auth: { token: "k", server: "https://miniflux.example" } },
  )
  assert.equal(sentUrl, NEAR_DUPLICATES_ENDPOINT)
  assert.deepEqual(sentBody, {
    entries: [
      { id: 1, feed_id: 10, published_at: "2026-12-18T12:00:00Z", title: "A" },
      { id: 2, feed_id: 10, published_at: "2026-12-18T11:00:00Z", title: "B" },
    ],
  })
  assert.deepEqual(result.pairs, [{ entryAId: 1, entryBId: 2, cosine: 0.95 }])
})

test("pairs are normalized: a < b, duplicates and bad shapes rejected", () => {
  const normalized = normalizeNearDuplicatesResponse({
    pairs: [{ entry_a_id: 9, entry_b_id: 3, cosine: 0.93 }],
    model: { candidate_k: 250 },
    persistent_state: false,
  })
  assert.deepEqual(normalized.pairs, [{ entryAId: 3, entryBId: 9, cosine: 0.93 }])

  for (const bad of [
    {
      pairs: [{ entry_a_id: 1, entry_b_id: 1, cosine: 0.9 }],
      model: { candidate_k: 250 },
      persistent_state: false,
    },
    {
      pairs: [{ entry_a_id: 1, entry_b_id: 2, cosine: 2 }],
      model: { candidate_k: 250 },
      persistent_state: false,
    },
    {
      pairs: [
        { entry_a_id: 1, entry_b_id: 2, cosine: 0.9 },
        { entry_a_id: 2, entry_b_id: 1, cosine: 0.8 },
      ],
      model: { candidate_k: 250 },
      persistent_state: false,
    },
    { pairs: [], model: { candidate_k: 999 }, persistent_state: false },
    { pairs: [], model: { candidate_k: 250 }, persistent_state: true },
    { nope: true },
  ]) {
    assert.throws(() => normalizeNearDuplicatesResponse(bad), TypeError)
  }
})

test("fewer than two entries never hits the network", async () => {
  let called = false
  const result = await getNearDuplicates([ENTRIES[0]], {
    fetchImpl: async () => {
      called = true
      return okResponse([])
    },
    auth: { token: "k", server: "https://m.example" },
  })
  assert.equal(called, false)
  assert.deepEqual(result.pairs, [])
})

test("HTTP errors and missing auth throw so the caller can fail open", async () => {
  await assert.rejects(
    () =>
      getNearDuplicates(ENTRIES, {
        fetchImpl: async () => ({ ok: false, status: 429 }),
        auth: { token: "k", server: "https://m.example" },
      }),
    /HTTP 429/,
  )
  await assert.rejects(
    () => getNearDuplicates(ENTRIES, { fetchImpl: async () => okResponse([]) }),
    /API key/,
  )
})
