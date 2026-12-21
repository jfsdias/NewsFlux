/* eslint-disable import/extensions -- Direct Node ESM tests require relative paths with extensions. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { readRecordsForLearning } from "./affinity.js"
import { scoreProminence } from "./score.js"
import {
  AFFINITY_ENDPOINT,
  affinityEndpoint,
  buildAffinityCandidates,
  buildAffinityHistory,
  createServerAffinityStore,
  defaultGetAffinity,
  normalizeAffinityResponse,
  SERVER_AFFINITY_CANDIDATE_CAP,
  SERVER_AFFINITY_HISTORY_CAP,
  SERVER_AFFINITY_TITLE_MAX_CHARS,
  serverAffinityById,
  serverAffinityFromCosine,
  serverAffinityKey,
  truncateTitle,
} from "./server-affinity.js"

const NOW = Date.parse("2026-12-20T12:00:00.000Z")
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString()
const daysAgo = (d) => NOW - d * 86_400_000

const entry = (id, title, { published_at = hoursAgo(1) } = {}) => ({
  id,
  feed_id: 1,
  published_at,
  title,
})

const candidate = (id, title) => ({ id, title })
const historyRow = (id, title) => (id === undefined ? { title } : { id, title })

// A controllable clock + timers and a deferred fetch: same pattern as server-pairs.test.js.
const createFakeClock = () => {
  let now = 0
  let nextId = 1
  const pending = new Map()
  return {
    now: () => now,
    advance: (ms) => {
      now += ms
      for (const [id, timer] of pending) {
        if (timer.at <= now) {
          pending.delete(id)
          timer.fn()
        }
      }
    },
    timers: {
      setTimeout: (fn, ms) => {
        const id = nextId++
        pending.set(id, { at: now + ms, fn })
        return id
      },
      clearTimeout: (id) => pending.delete(id),
    },
  }
}

const deferred = () => {
  let resolvePromise
  let rejectPromise
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return { promise, resolve: resolvePromise, reject: rejectPromise }
}

const tick = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve()
  }
}

test("endpoint: same build flag as near-duplicates, null when off", () => {
  assert.equal(AFFINITY_ENDPOINT, "/api/story-candidates/v1/affinity")
  assert.equal(affinityEndpoint("1"), AFFINITY_ENDPOINT)
  assert.equal(affinityEndpoint("0"), null)
  assert.equal(affinityEndpoint(undefined, AFFINITY_ENDPOINT), null)
  assert.equal(affinityEndpoint("1", AFFINITY_ENDPOINT), AFFINITY_ENDPOINT)
})

test("titles are truncated to 300 code points (not UTF-16 units)", () => {
  const emoji = `${"\u{1F680}".repeat(305)} tail`
  const truncated = truncateTitle(emoji)
  assert.equal([...truncated].length, SERVER_AFFINITY_TITLE_MAX_CHARS, "code points")
  assert.equal(truncated.length, 2 * SERVER_AFFINITY_TITLE_MAX_CHARS, "UTF-16 units: 2 per emoji")
  assert.equal(truncateTitle("short"), "short")
  assert.equal(SERVER_AFFINITY_TITLE_MAX_CHARS, 300)
})

test("candidates: the entries being scored, deduped, newest first, capped at 200, titles only and truncated", () => {
  const longTitle = `${"\u{1F680}".repeat(305)} harbour ferry timetable update announced`
  const entries = [
    entry(3, "Old story", { published_at: hoursAgo(50) }),
    entry(1, "Newest story", { published_at: hoursAgo(0.5) }),
    entry(2, longTitle, { published_at: hoursAgo(10) }),
    entry(3, "Old story duplicate"),
    { id: 4, title: " ".repeat(3) }, // no usable title: dropped
    { id: 0, title: "bad id" }, // not a positive id: dropped
  ]
  const candidates = buildAffinityCandidates(entries, NOW)
  assert.deepEqual(
    candidates.map((c) => c.id),
    [1, 2, 3],
    "deduped by id, newest first",
  )
  assert.equal(
    [...candidates[1].title].length,
    300,
    "the long title is truncated to 300 code points",
  )
  assert.ok(
    candidates.every((c) => JSON.stringify(Object.keys(c).toSorted()) === '["id","title"]'),
    "only id and title are sent",
  )
  const many = Array.from({ length: 250 }, (_, i) =>
    entry(1000 + i, `Story ${i}`, { published_at: hoursAgo(i / 60) }),
  )
  const capped = buildAffinityCandidates(many, NOW)
  assert.equal(capped.length, SERVER_AFFINITY_CANDIDATE_CAP)
  assert.equal(capped[0].id, 1000, "newest first keeps the cap on the newest entries")
})

test("history: starred keeps its real id, read-to-end rows carry no id, consent, 30 days, newest first, cap 100, dedupe", () => {
  const data = {}
  const storage = {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value
    },
  }
  data["nf-prominence-read-v1"] = JSON.stringify([
    { title: "Read to end recent", at: daysAgo(2) },
    { title: "  READ TO END   RECENT ", at: daysAgo(1) }, // same normalized title: deduped
    { title: "Read to end old", at: daysAgo(40) }, // outside the 30-day window
    { title: `${"\u{1F4F0}".repeat(310)} long read`, at: daysAgo(3) }, // truncated to 300 code points
  ])
  const starred = [
    { id: 11, title: "Starred recent", at: daysAgo(1) },
    { id: 12, title: "Starred old", at: daysAgo(31) }, // outside the window
    { id: 11, title: "Starred recent duplicate id", at: daysAgo(0.5) }, // same id: deduped
  ]

  // Consent ON (the exact phase-1 check): read-to-end rows join the starred ones, WITHOUT an id.
  const withLearning = buildAffinityHistory(
    { starred, readRecords: readRecordsForLearning(true, storage) },
    NOW,
  )
  assert.deepEqual(
    withLearning.map((row) => row.title),
    ["Starred recent", "Read to end recent", "\u{1F4F0}".repeat(300)],
    "newest first by at; the 40-day-old records and the duplicate id/normalized title are dropped",
  )
  assert.deepEqual(
    withLearning.map((row) => Object.keys(row).toSorted()),
    [["id", "title"], ["title"], ["title"]],
    "read-to-end rows carry no id; starred rows keep theirs",
  )
  assert.equal(withLearning[0].id, 11)
  assert.equal([...withLearning[2].title].length, 300, "history titles are truncated too")

  // Consent OFF: read-to-end rows are never sent, starred still are.
  const withoutLearning = buildAffinityHistory(
    { starred, readRecords: readRecordsForLearning(false, storage) },
    NOW,
  )
  assert.deepEqual(
    withoutLearning.map((row) => row.title),
    ["Starred recent"],
    "consent off: no read-to-end rows, the starred row is still sent",
  )
  assert.equal(readRecordsForLearning(false, storage).length, 0)

  // Cap: 100 newest history rows.
  const manyStarred = Array.from({ length: 120 }, (_, i) => ({
    id: 100 + i,
    title: `Star ${i}`,
    at: daysAgo(i / 10),
  }))
  const capped = buildAffinityHistory({ starred: manyStarred, readRecords: [] }, NOW)
  assert.equal(capped.length, SERVER_AFFINITY_HISTORY_CAP)
  assert.equal(capped[0].title, "Star 0", "newest first keeps the cap on the newest rows")
})

test("key: sorted sent candidate ids + sorted sent history keys (id or t:<normalized title>)", () => {
  const candidates = [candidate(3, "c"), candidate(1, "a"), candidate(2, "b")]
  const history = [historyRow(11, "Starred"), historyRow(undefined, "Read to end")]
  assert.equal(
    serverAffinityKey(candidates, history),
    "1,2,3|11,t:read to end",
    "id-less rows are keyed by their normalized title",
  )
  assert.equal(
    serverAffinityKey([candidate(2, "b"), candidate(1, "a")], [historyRow(11, "s")]),
    "1,2|11",
    "order-independent",
  )
})

test("shared fixture: the builders reproduce tests/aux/prominence-affinity-payload-v1.json exactly", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../../../tests/aux/prominence-affinity-payload-v1.json", import.meta.url),
      "utf8",
    ),
  )
  const candidates = buildAffinityCandidates(fixture.input.entries, fixture.now)
  const history = buildAffinityHistory(
    { starred: fixture.input.starred, readRecords: fixture.input.readRecords },
    fixture.now,
  )
  assert.deepEqual(candidates, fixture.candidates)
  assert.deepEqual(history, fixture.history)
  assert.equal(serverAffinityKey(candidates, history), fixture.cacheKey)
  // The astral-plane title proves code-point truncation on both sides of the contract.
  const emojiCandidate = candidates.find((c) => c.id === 8001)
  assert.equal([...emojiCandidate.title].length, 300)
  assert.equal(emojiCandidate.title.length, 600)
})

test("cosine band: 0.55 -> 0, 0.675 -> 0.5, 0.80 -> 1, clamped outside", () => {
  assert.equal(serverAffinityFromCosine(0.55), 0)
  assert.equal(serverAffinityFromCosine(0.675), 0.5)
  assert.equal(serverAffinityFromCosine(0.8), 1)
  assert.equal(serverAffinityFromCosine(0.54), 0)
  assert.equal(serverAffinityFromCosine(0.99), 1)
  assert.equal(serverAffinityFromCosine(0), 0)
  assert.equal(serverAffinityFromCosine(Number.NaN), 0)
  assert.equal(serverAffinityFromCosine(), 0)
  const byId = serverAffinityById(
    new Map([
      [1, 0.8],
      [2, 0.55],
      [3, 0.675],
    ]),
  )
  assert.deepEqual(
    [...byId],
    [
      [1, 1],
      [2, 0],
      [3, 0.5],
    ],
  )
})

test("max never lowers phase-1; affinityFromServer only when the server term is larger", () => {
  const base = { now: NOW, published_at: hoursAgo(1) }
  const phase1 = scoreProminence({ ...base, title: "x" }, { affinity: 0.2 })
  assert.equal(phase1.components.affinity, 0.2)
  assert.equal(phase1.affinityFromServer, false, "default: no server term")

  const raised = scoreProminence({ ...base, title: "x" }, { affinity: 0.2, serverAffinity: 0.9 })
  assert.equal(raised.components.affinity, 0.9, "max(0.2, 0.9)")
  assert.equal(raised.affinityFromServer, true)

  const lowered = scoreProminence({ ...base, title: "x" }, { affinity: 0.2, serverAffinity: 0.1 })
  assert.equal(lowered.components.affinity, 0.2, "max never lowers phase-1")
  assert.equal(lowered.affinityFromServer, false)

  const tie = scoreProminence({ ...base, title: "x" }, { affinity: 0.2, serverAffinity: 0.2 })
  assert.equal(tie.components.affinity, 0.2)
  assert.equal(tie.affinityFromServer, false, "only strictly larger counts as the server term")

  const noPhase1 = scoreProminence({ ...base, title: "x" }, { affinity: 0, serverAffinity: 0.5 })
  assert.equal(noPhase1.components.affinity, 0.5)
  assert.equal(noPhase1.affinityFromServer, true)
})

test("response normalization: scores map, invalid shapes throw", () => {
  const scores = normalizeAffinityResponse({
    scores: [
      { id: 1, max_cosine: 0.9 },
      { id: 2, max_cosine: -0.2 },
    ],
    persistent_state: false,
  })
  assert.deepEqual(
    [...scores],
    [
      [1, 0.9],
      [2, -0.2],
    ],
  )
  assert.throws(
    () => normalizeAffinityResponse({ scores: [] }),
    TypeError,
    "missing persistent_state",
  )
  assert.throws(() => normalizeAffinityResponse({ scores: [], persistent_state: true }), TypeError)
  assert.throws(
    () => normalizeAffinityResponse({ scores: [{ id: 1 }], persistent_state: false }),
    TypeError,
  )
  assert.throws(
    () =>
      normalizeAffinityResponse({ scores: [{ id: 0, max_cosine: 0.5 }], persistent_state: false }),
    TypeError,
  )
  assert.throws(
    () =>
      normalizeAffinityResponse({
        scores: [
          { id: 1, max_cosine: 0.5 },
          { id: 1, max_cosine: 0.6 },
        ],
        persistent_state: false,
      }),
    TypeError,
    "duplicate ids",
  )
  assert.throws(() => normalizeAffinityResponse({}), TypeError)
})

test("store: flag off makes zero requests", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerAffinityStore({
    getAffinity: async () => {
      calls += 1
      return new Map()
    },
    endpoint: () => null,
    now: clock.now,
    timers: clock.timers,
  })
  assert.equal(store.enabled(), false)
  assert.equal(await store.refresh([candidate(1, "a")], [historyRow(2, "h")]), null)
  assert.equal(calls, 0)
  assert.equal(store.read("1|2"), null)
})

test("store: empty history or empty candidates never send a request and clear the queue", async () => {
  const clock = createFakeClock()
  let calls = 0
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: async (_payload, { signal }) => {
      calls += 1
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const pendingA = store.refresh([candidate(1, "a")], [historyRow(2, "h")])
  assert.equal(calls, 1)
  // A window queued while A is in flight...
  const pendingB = store.refresh([candidate(1, "a"), candidate(3, "c")], [historyRow(2, "h")])
  assert.equal(calls, 1)
  // ...and an empty-history refresh: no request, and the queue is cleared.
  assert.equal(await store.refresh([candidate(9, "z")], []), null, "empty history: no request")
  assert.equal(await store.refresh([], [historyRow(2, "h")]), null, "no candidates: no request")
  assert.equal(calls, 1)
  responses[0].resolve(new Map([[1, 0.9]]))
  await pendingA
  await pendingB
  await tick()
  assert.equal(calls, 1, "the queued window was dropped with the empty-history early return")
  assert.equal(store.cacheSize(), 1)
})

test("store: 1500 ms deadline aborts the request and yields phase-1 values", async () => {
  const clock = createFakeClock()
  let seenSignal = null
  let abortedAt = null
  const store = createServerAffinityStore({
    getAffinity: (_payload, { signal }) =>
      new Promise((resolve, reject) => {
        seenSignal = signal
        signal.addEventListener("abort", () => {
          abortedAt = clock.now()
          reject(new Error("aborted"))
        })
      }),
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const pending = store.refresh([candidate(1, "a")], [historyRow(2, "h")])
  clock.advance(1500)
  const result = await pending
  assert.equal(result, null, "timeout falls back to phase-1 values")
  assert.ok(seenSignal.aborted, "the deadline is an AbortController abort")
  assert.equal(abortedAt, 1500, "the abort fired exactly at the 1500 ms deadline")
  assert.equal(store.read(serverAffinityKey([candidate(1, "a")], [historyRow(2, "h")])), null)
})

test("store: a response arriving after the deadline is still a timeout", async () => {
  const clock = createFakeClock()
  const response = deferred()
  const store = createServerAffinityStore({
    getAffinity: () => response.promise,
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
    timeoutMs: 10,
  })
  const candidates = [candidate(1, "a")]
  const history = [historyRow(2, "h")]
  const pending = store.refresh(candidates, history)
  clock.advance(10) // deadline fires first
  response.resolve(new Map([[1, 0.99]])) // the fetch ignores the abort and answers late
  assert.equal(await pending, null)
  assert.equal(store.read(serverAffinityKey(candidates, history)), null)
})

test("store: a 429 answer is a silent failure cached for the TTL", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerAffinityStore({
    getAffinity: async () => {
      calls += 1
      throw new Error("Server affinity failed with HTTP 429")
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const candidates = [candidate(1, "a")]
  const history = [historyRow(2, "h")]
  assert.equal(await store.refresh(candidates, history), null)
  assert.equal(
    await store.refresh(candidates, history),
    null,
    "cached failure: no retry inside the TTL",
  )
  assert.equal(calls, 1)
  clock.advance(600_001)
  await store.refresh(candidates, history)
  assert.equal(calls, 2, "after the TTL the window may be requested again")
})

test("store: cache prevents a second request for the same window within 10 minutes", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerAffinityStore({
    getAffinity: async () => {
      calls += 1
      return new Map([[1, 0.9]])
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const candidates = [candidate(1, "a")]
  const history = [historyRow(2, "h")]
  const first = await store.refresh(candidates, history)
  assert.equal(calls, 1)
  assert.deepEqual([...first], [[1, 0.9]])
  assert.equal(
    await store.refresh(candidates, history),
    first,
    "same window inside the TTL: cached",
  )
  assert.equal(calls, 1)
  assert.deepEqual([...store.read(serverAffinityKey(candidates, history))], [[1, 0.9]])
  clock.advance(600_001)
  await store.refresh(candidates, history)
  assert.equal(calls, 2, "the same window may be refreshed after the TTL")
})

test("store: scrolling changes the candidates and therefore the key and the request", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerAffinityStore({
    getAffinity: async () => {
      calls += 1
      return new Map()
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const history = [historyRow(2, "h")]
  await store.refresh([candidate(1, "a")], history)
  assert.equal(calls, 1)
  await store.refresh([candidate(1, "a"), candidate(2, "b")], history)
  assert.equal(calls, 2, "a new candidate set is a new window: one request")
  await store.refresh([candidate(2, "b"), candidate(1, "a")], history)
  assert.equal(calls, 2, "the same sent ids in another order are the same cached window")
})

test("store: the latest pending window follows the in-flight one, never more than one in flight", async () => {
  const clock = createFakeClock()
  let calls = 0
  let concurrent = 0
  let maxConcurrent = 0
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: (_payload, { signal }) => {
      calls += 1
      concurrent += 1
      maxConcurrent = Math.max(maxConcurrent, concurrent)
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise.finally(() => {
        concurrent -= 1
      })
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const history = [historyRow(2, "h")]
  const windowA = [candidate(1, "a")]
  const windowB = [candidate(1, "a"), candidate(3, "c")]
  const pendingA = store.refresh(windowA, history)
  const pendingB = store.refresh(windowB, history) // joins the in-flight request, queues window B
  assert.equal(calls, 1, "at most one request in flight")
  responses[0].reject(new Error("HTTP 429")) // window A fails
  assert.equal(await pendingA, null)
  assert.equal(await pendingB, null, "the joiner resolves against its own (still uncached) window")
  await tick()
  assert.equal(calls, 2, "the latest distinct pending window gets one follow-up request")
  assert.equal(maxConcurrent, 1, "never more than one request in flight")
  responses[1].resolve(
    new Map([
      [1, 0.9],
      [3, 0.7],
    ]),
  )
  await tick()
  assert.deepEqual(
    [...store.read(serverAffinityKey(windowB, history))],
    [
      [1, 0.9],
      [3, 0.7],
    ],
  )
  assert.equal(
    await store.refresh(windowA, history),
    null,
    "the failed window is not retried inside the TTL",
  )
  assert.equal(calls, 2)
})

test("store: expired cache entries are pruned on each refresh", async () => {
  const clock = createFakeClock()
  const store = createServerAffinityStore({
    getAffinity: async () => new Map(),
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  await store.refresh([candidate(1, "a")], [historyRow(2, "h")])
  await store.refresh([candidate(3, "c")], [historyRow(4, "h2")])
  assert.equal(store.cacheSize(), 2)
  clock.advance(600_001) // both windows expire
  await store.refresh([candidate(5, "e")], [historyRow(6, "h3")])
  assert.equal(store.cacheSize(), 1, "expired entries are pruned, the fresh one stays")
})

test("store: an invalid response is a silent failure cached for the TTL; auth is passed through", async () => {
  const clock = createFakeClock()
  let calls = 0
  let seenAuth = null
  let seenSignal = null
  const store = createServerAffinityStore({
    getAffinity: async (_payload, { auth, signal }) => {
      calls += 1
      seenAuth = auth
      seenSignal = signal
      return { scores: "not-an-array" } // not a normalized Map: invalid
    },
    endpoint: () => AFFINITY_ENDPOINT,
    auth: () => ({ token: "t", server: "s" }),
    now: clock.now,
    timers: clock.timers,
  })
  const candidates = [candidate(1, "a")]
  const history = [historyRow(2, "h")]
  assert.equal(await store.refresh(candidates, history), null, "invalid response: silent fallback")
  assert.deepEqual(seenAuth, { token: "t", server: "s" }, "the auth value reaches the request")
  assert.ok(seenSignal instanceof AbortSignal)
  assert.equal(store.read(serverAffinityKey(candidates, history)), null)
  assert.equal(store.cacheSize(), 1, "the invalid response is cached as a failure")
  assert.equal(await store.refresh(candidates, history), null)
  assert.equal(calls, 1, "a failed window is not retried within the TTL")
})

test("store: consent revoked while A is in flight and B is queued -> B is sent rebuilt without read-to-end titles", async () => {
  const clock = createFakeClock()
  let consent = true
  const calls = []
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: async (payload, { signal }) => {
      calls.push(payload)
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise
    },
    endpoint: () => AFFINITY_ENDPOINT,
    getConsent: () => consent,
    now: clock.now,
    timers: clock.timers,
  })
  const starred = [historyRow(9, "star title")]
  const read = [historyRow(undefined, "read title")]
  const historyWithRead = () => [...read, ...starred]
  const historyStarredOnly = () => [...starred]
  let provider = historyWithRead
  const windowA = [candidate(1, "a")]
  const windowB = [candidate(1, "a"), candidate(3, "c")]
  const pendingA = store.refresh(windowA, () => provider())
  const pendingB = store.refresh(windowB, () => provider()) // queued behind A
  assert.equal(calls.length, 1)
  assert.deepEqual(
    calls[0].history,
    [...read, ...starred],
    "A is sent with the read-to-end titles while consent is on",
  )
  // The user turns "learn from reading" off: consent is re-read at every send.
  consent = false
  provider = historyStarredOnly
  responses[0].resolve(new Map([[1, 0.9]]))
  await pendingA
  await pendingB
  await tick()
  assert.equal(calls.length, 2, "the queued window still gets its one follow-up request")
  assert.deepEqual(
    calls[1].history,
    starred,
    "B is sent with the history rebuilt at send time: no read-to-end titles after revocation",
  )
  assert.deepEqual(calls[1].candidates, windowB)
  // The window cached with read titles was swept on consent off.
  assert.equal(store.read(serverAffinityKey(windowA, [...read, ...starred])), null)
})

test("store: consent revoked and the rebuilt history is empty -> the queued follow-up is not sent", async () => {
  const clock = createFakeClock()
  let consent = true
  let historyRows = [historyRow(undefined, "read title")]
  const provider = () => historyRows
  const calls = []
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: async (payload, { signal }) => {
      calls.push(payload)
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise
    },
    endpoint: () => AFFINITY_ENDPOINT,
    getConsent: () => consent,
    now: clock.now,
    timers: clock.timers,
  })
  const pendingA = store.refresh([candidate(1, "a")], () => provider())
  const pendingB = store.refresh([candidate(1, "a"), candidate(2, "b")], () => provider())
  assert.equal(calls.length, 1)
  consent = false
  historyRows = [] // no stars either: the rebuilt history is empty
  responses[0].resolve(new Map())
  await pendingA
  await pendingB
  await tick()
  assert.equal(calls.length, 1, "nothing is sent after the history rebuilt to empty")
})

test("store: consent off sweeps cached windows that contained read-to-end titles", async () => {
  const clock = createFakeClock()
  let consent = true
  const store = createServerAffinityStore({
    getAffinity: async () => new Map([[1, 0.9]]),
    endpoint: () => AFFINITY_ENDPOINT,
    getConsent: () => consent,
    now: clock.now,
    timers: clock.timers,
  })
  const readHistory = [historyRow(undefined, "read title"), historyRow(9, "star")]
  const starredOnly = [historyRow(9, "star")]
  const candidates = [candidate(1, "a")]
  await store.refresh(candidates, readHistory)
  assert.equal(store.cacheSize(), 1)
  assert.ok(
    store.read(serverAffinityKey(candidates, readHistory)),
    "the read-title window is cached while consent is on",
  )
  consent = false
  await store.refresh(candidates, starredOnly) // consent off: sweep + a new starred-only window
  assert.equal(
    store.read(serverAffinityKey(candidates, readHistory)),
    null,
    "the read-title window was swept",
  )
  assert.ok(
    store.read(serverAffinityKey(candidates, starredOnly)),
    "the starred-only window is cached",
  )
})

test("store: a disposed scope's provider resolves to empty and sends nothing (unmount guard)", async () => {
  const clock = createFakeClock()
  let disposed = false
  const calls = []
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: async (payload, { signal }) => {
      calls.push(payload)
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise
    },
    endpoint: () => AFFINITY_ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const history = [historyRow(9, "star")]
  const provider = () => (disposed ? [] : history)
  const pendingA = store.refresh([candidate(1, "a")], provider)
  const pendingB = store.refresh([candidate(1, "a"), candidate(2, "b")], provider)
  assert.equal(calls.length, 1)
  disposed = true // unmount / replaced scope
  responses[0].resolve(new Map())
  await pendingA
  await pendingB
  await tick()
  assert.equal(calls.length, 1, "after unmount nothing is sent")
})

test("default getAffinity: marker header, auth headers, POST body with titles only (id optional in history)", async () => {
  let seen = null
  const fetchImpl = async (url, init) => {
    seen = { url, init }
    return {
      ok: true,
      json: async () => ({ scores: [{ id: 1, max_cosine: 0.9 }], persistent_state: false }),
    }
  }
  const scores = await defaultGetAffinity(
    {
      candidates: [candidate(1, "a")],
      history: [historyRow(2, "star"), historyRow(undefined, "read")],
    },
    { fetchImpl, auth: { token: "t", server: "s" } },
  )
  assert.equal(seen.url, AFFINITY_ENDPOINT)
  assert.equal(seen.init.method, "POST")
  assert.equal(
    seen.init.headers["x-newsflux-prominence-affinity"],
    "1",
    "the prominence marker header",
  )
  assert.equal(seen.init.headers["X-Miniflux-API-Key"], "t")
  assert.equal(seen.init.headers["X-NewsFlux-Miniflux-Server"], "s")
  const body = JSON.parse(seen.init.body)
  assert.deepEqual(Object.keys(body).toSorted(), ["candidates", "history"])
  assert.ok(
    body.candidates.every(
      (row) => JSON.stringify(Object.keys(row).toSorted()) === '["id","title"]',
    ),
    "candidates always carry id + title",
  )
  assert.deepEqual(body.history[0], { id: 2, title: "star" })
  assert.deepEqual(body.history[1], { title: "read" }, "read-to-end rows carry no id")
  assert.deepEqual([...scores], [[1, 0.9]])
})
