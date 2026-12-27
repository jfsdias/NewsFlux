/* eslint-disable import/extensions -- Node ESM unit tests require explicit extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  getSameStory,
  normalizeSameStoryResponse,
  SAME_STORY_ENDPOINT,
  SAME_STORY_TIMEOUT_MS,
  sameStoryEndpoint,
} from "./api.js"

const AUTH = { token: "tok-1", server: "https://miniflux.example.invalid" }
const VALID_OTHER = {
  id: 202,
  feed_id: 2,
  published_at: "2026-12-26T12:00:00.000Z",
  title: "Harbour library opens",
  score: 6.2,
  cosine: 0.88,
  near: 1,
}

const STORY = {
  feed_id: 1,
  published_at: "2026-12-26T12:00:00Z",
  title: "Library opens",
  near: 0,
  others: [VALID_OTHER],
}

test("endpoint helper obeys VITE_STORY_CANDIDATE_RANKING flag", () => {
  assert.equal(sameStoryEndpoint("1"), SAME_STORY_ENDPOINT)
  assert.equal(sameStoryEndpoint("0"), null)
  assert.equal(sameStoryEndpoint(), null)
  assert.equal(sameStoryEndpoint("true"), null)
  assert.equal(SAME_STORY_TIMEOUT_MS, 4000)
})

test("sends only ids with affinity headers/fetch options and no retries", async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return {
      ok: true,
      json: async () => ({
        available: true,
        complete: true,
        persistent_state: false,
        pending: [],
        stories: {
          101: STORY,
        },
      }),
    }
  }
  const result = await getSameStory([101, 102, 202], { fetchImpl, auth: AUTH })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, SAME_STORY_ENDPOINT)
  assert.equal(calls[0].init.method, "POST")
  assert.equal(calls[0].init.mode, "same-origin")
  assert.equal(calls[0].init.credentials, "omit")
  assert.equal(calls[0].init.cache, "no-store")
  assert.equal(calls[0].init.redirect, "error")
  assert.equal(calls[0].init.referrerPolicy, "strict-origin")
  assert.deepEqual(calls[0].init.headers, {
    "content-type": "application/json",
    "X-Miniflux-API-Key": AUTH.token,
    "X-NewsFlux-Miniflux-Server": AUTH.server,
  })
  assert.deepEqual(JSON.parse(calls[0].init.body), { ids: [101, 102, 202] })
  assert.equal(result.available, true)
  assert.equal(result.stories.get(101).others.length, 1)
})

test("rejects invalid id inputs without calling fetch", async () => {
  let called = 0
  const fetchImpl = async () => {
    called += 1
    return { ok: true, json: async () => ({}) }
  }
  for (const bad of [
    null,
    [],
    [0],
    [-1],
    [1.5],
    ["1"],
    [1, 1],
    Array.from({ length: 501 }, (_, i) => i + 1),
  ]) {
    await assert.rejects(() => getSameStory(bad, { fetchImpl, auth: AUTH }))
  }
  assert.equal(called, 0)
})

test("aborts at 4s deadline and throws without retrying", async () => {
  let calls = 0
  let aborted = false
  const fetchImpl = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      calls += 1
      signal.addEventListener("abort", () => {
        aborted = true
        reject(new DOMException("Aborted", "AbortError"))
      })
    })
  await assert.rejects(() => getSameStory([101], { fetchImpl, auth: AUTH, timeoutMs: 15 }))
  assert.equal(calls, 1)
  assert.equal(aborted, true)
})

test("strictly checks response envelope and drops only bad records", () => {
  // Unavailable responses from sidecar or explicit persistent_state: false
  assert.deepEqual(normalizeSameStoryResponse({ available: false, reason_code: "INDEX_OFF" }), {
    available: false,
    reasonCode: "INDEX_OFF",
  })
  assert.deepEqual(
    normalizeSameStoryResponse({
      available: false,
      reason_code: "INDEX_STARTING",
      persistent_state: false,
    }),
    { available: false, reasonCode: "INDEX_STARTING" },
  )

  // Bad envelopes throw
  for (const bad of [
    null,
    {},
    { available: "yes" },
    { available: false, persistent_state: true },
    { available: true, complete: true, stories: {}, pending: [] }, // missing persistent_state: false
    { available: true, complete: true, persistent_state: true, stories: {}, pending: [] },
    { available: true, complete: "yes", persistent_state: false, stories: {}, pending: [] },
    { available: true, complete: true, persistent_state: false, stories: [], pending: [] },
    { available: true, complete: true, persistent_state: false, stories: {}, pending: null },
    { available: true, complete: true, persistent_state: false, stories: {}, pending: [0] },
  ]) {
    assert.throws(() => normalizeSameStoryResponse(bad), JSON.stringify(bad))
  }

  // Bad story record or bad other record drops only that record
  const normalized = normalizeSameStoryResponse({
    available: true,
    complete: false,
    persistent_state: false,
    pending: [102],
    stories: {
      101: {
        ...STORY,
        others: [
          VALID_OTHER,
          { ...VALID_OTHER, id: 202 }, // duplicate id dropped
          { ...VALID_OTHER, id: 101 }, // self id dropped
          { ...VALID_OTHER, id: 203, cosine: 1.5 }, // out-of-range cosine dropped
          { ...VALID_OTHER, id: 204, near: -1 }, // negative near dropped
          { ...VALID_OTHER, id: 205, score: "5" }, // non-number score dropped
          { ...VALID_OTHER, id: 206, published_at: "bad" }, // invalid date dropped
          { ...VALID_OTHER, id: 207, title: "  " }, // empty title dropped
          { ...VALID_OTHER, id: 208, feed_id: 0 }, // bad feed_id dropped
        ],
      },
      badKey: { title: "Bad", near: 0, others: [] },
      103: { ...STORY, near: -2 },
      104: { ...STORY, feed_id: undefined },
      105: { ...STORY, published_at: "soon" },
    },
  })
  assert.equal(normalized.available, true)
  assert.equal(normalized.complete, false)
  assert.deepEqual(normalized.pending, [102])
  assert.deepEqual([...normalized.stories.keys()], [101])
  assert.deepEqual(
    normalized.stories.get(101).others.map((other) => other.id),
    [202],
  )
})

/** An index with these stories: it answers for the ids it is asked about, and keeps the questions. */
const indexOf = (stories, { failAt = Infinity, offAt = Infinity, pending = [] } = {}) => {
  const asked = []
  const fetchImpl = async (_url, { body }) => {
    const { ids } = JSON.parse(body)
    asked.push(ids)
    if (asked.length > failAt) {
      return { ok: false, status: 503 }
    }
    return {
      ok: true,
      json: async () =>
        asked.length > offAt
          ? { available: false, reason_code: "INDEX_OFF" }
          : {
              available: true,
              complete: pending.length === 0,
              persistent_state: false,
              pending: pending.filter((id) => ids.includes(id)),
              stories: Object.fromEntries(
                ids.filter((id) => stories[id]).map((id) => [id, stories[id]]),
              ),
            },
    }
  }
  return { asked, lookUp: (ids) => getSameStory(ids, { fetchImpl, auth: AUTH }) }
}
const back = (id, feedId = 1) => ({ ...VALID_OTHER, id, feed_id: feedId })
const COPY = { ...STORY, feed_id: 2, others: [back(101), back(102), back(301, 3)] }

test("each suggestion brings the other stories of the asking source that it matches too", async () => {
  const { asked, lookUp } = indexOf({ 101: STORY, 202: COPY })
  const { stories } = await lookUp([101])
  assert.deepEqual(asked, [[101], [202]])
  const [other] = stories.get(101).others
  assert.equal(other.id, 202)
  assert.deepEqual(
    other.rivals.map(({ id }) => id),
    [102],
  )
  // Both on screen: one question is enough.
  const both = indexOf({ 101: STORY, 202: { ...COPY, others: [back(101)] } })
  const answer = await both.lookUp([101, 202])
  assert.equal(both.asked.length, 1)
  assert.deepEqual([...answer.stories.keys()], [101, 202])
})

test("asks no more about what cannot pass, and leaves it out", async () => {
  const weak = { ...VALID_OTHER, id: 203, score: 4.99 }
  const crowded = { ...VALID_OTHER, id: 204, near: 10 }
  const { asked, lookUp } = indexOf({
    101: { ...STORY, others: [weak, crowded] },
    103: { ...STORY, near: 10 },
  })
  const { stories } = await lookUp([101, 103])
  assert.equal(asked.length, 1)
  assert.deepEqual(stories.get(101).others, [])
  assert.deepEqual(stories.get(103).others, [])
})

test("a story waits for its suggestions to be compared; a failed second question is a failed lookup", async () => {
  const waiting = await indexOf({ 101: STORY, 202: COPY }, { pending: [202] }).lookUp([101])
  assert.deepEqual(waiting.pending, [101])
  assert.equal(waiting.stories.size, 0)
  const half = await indexOf({ 101: STORY, 202: COPY }, { pending: [101] }).lookUp([101])
  assert.deepEqual([half.pending, [...half.stories]], [[101], []])
  await assert.rejects(() => indexOf({ 101: STORY }, { failAt: 1 }).lookUp([101]))
  const off = await indexOf({ 101: STORY }, { offAt: 1 }).lookUp([101])
  assert.equal(off.available, false)
})

test("a page with more than 500 suggestions asks about them in parts", async () => {
  const stories = Object.fromEntries(
    Array.from({ length: 300 }, (_, index) => [
      index + 1,
      { ...STORY, others: [back(1000 + index, 2), back(2000 + index, 3)] },
    ]),
  )
  const { asked, lookUp } = indexOf(stories)
  const answer = await lookUp(Object.keys(stories).map(Number))
  assert.deepEqual(
    asked.map(({ length }) => length),
    [300, 500, 100],
  )
  assert.equal(answer.stories.size, 300)
})
