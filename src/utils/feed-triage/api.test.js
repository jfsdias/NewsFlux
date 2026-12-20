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

test("the selected similarity profile is sent and echoed near_dup_min_cosine is normalized", async () => {
  const bodies = []
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body))
    return {
      ok: true,
      status: 200,
      json: async () => ({
        pairs: [{ entry_a_id: 1, entry_b_id: 2, cosine: 0.95 }],
        model: { candidate_k: 250 },
        near_dup_min_cosine: 0.9,
        persistent_state: false,
      }),
    }
  }
  const result = await getNearDuplicates(ENTRIES, {
    fetchImpl,
    auth: { token: "k", server: "https://m.example" },
    profile: "homebrain",
  })
  assert.deepEqual(bodies, [{ entries: bodies[0].entries, profile: "homebrain" }])
  assert.equal(result.nearDupMinCosine, 0.9)
  assert.equal(result.profileFallback, undefined)
})

test("an unknown profile answers 400 PROFILE_UNAVAILABLE and the client falls back once to the default", async () => {
  const bodies = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body)
    bodies.push(body)
    if (body.profile) {
      return {
        ok: false,
        status: 400,
        json: async () => ({
          error: "profile_unavailable",
          code: "PROFILE_UNAVAILABLE",
          profile: body.profile,
          reason_code: "UNKNOWN_PROFILE",
        }),
      }
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        pairs: [{ entry_a_id: 1, entry_b_id: 2, cosine: 0.95 }],
        model: { candidate_k: 250 },
        near_dup_min_cosine: 0.92,
        persistent_state: false,
      }),
    }
  }
  const result = await getNearDuplicates(ENTRIES, {
    fetchImpl,
    auth: { token: "k", server: "https://m.example" },
    profile: "no-such-profile",
  })
  assert.equal(bodies.length, 2, "exactly one fallback request")
  assert.equal(bodies[0].profile, "no-such-profile")
  assert.equal("profile" in bodies[1], false, "the fallback request carries no profile")
  assert.equal(result.profileFallback, true)
  assert.equal(result.nearDupMinCosine, 0.92)
  assert.equal(result.pairs.length, 1)
})

test("a 400 without PROFILE_UNAVAILABLE (or without a profile) does not fall back", async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return {
      ok: false,
      status: 400,
      json: async () => ({ error: "invalid_entries" }),
    }
  }
  await assert.rejects(
    () =>
      getNearDuplicates(ENTRIES, {
        fetchImpl,
        auth: { token: "k", server: "https://m.example" },
        profile: "homebrain",
      }),
    /HTTP 400/,
  )
  assert.equal(calls, 1)
})

test("identical-vector overshoot clamps and bad pairs are isolated", async () => {
  const result = normalizeNearDuplicatesResponse(
    await okResponse([
      ...[1.0000000000000002, -1.000001, 1.000002, Number.NaN].map((cosine, i) => ({
        entry_a_id: 1,
        entry_b_id: i + 2,
        cosine,
      })),
      { entry_a_id: 1, entry_b_id: 1, cosine: 1 },
    ]).json(),
  )
  assert.deepEqual(
    result.pairs.map((p) => p.cosine),
    [1, -1],
  )
})
