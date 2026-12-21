/* eslint-disable import/extensions -- Direct Node ESM tests require relative paths with extensions. */
import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/no-relative-parent-imports -- the privacy-contract builder lives one level up
import { createStoryCandidateRequest } from "../story-candidate-request.js"

import {
  buildServerPairRecords,
  createServerPairsStore,
  filterServerPairs,
  mergedCrossFeedFacts,
  SERVER_PAIRS_RECORD_CAP,
  serverPairKey,
} from "./server-pairs.js"
import { buildCrossFeedIndex } from "./title-match.js"

const NOW = Date.parse("2026-12-20T12:00:00.000Z")
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString()

const rec = (id, feed, title, { status = "unread", published_at = hoursAgo(1) } = {}) => ({
  id,
  feed_id: feed,
  feed: { id: feed },
  published_at,
  title,
  status,
})

const pair = (a, b, cosine) => ({ entryAId: Math.min(a, b), entryBId: Math.max(a, b), cosine })

const recordsById = (records) => new Map(records.map((record) => [record.id, record]))

test("records: window ∪ entries, deduped by id, 72 h, newest first, capped at the request limit", () => {
  const windowRows = [
    rec(5, 2, "Window story"),
    rec(1, 1, "Old story", { published_at: hoursAgo(80) }),
  ]
  const entries = [
    rec(5, 2, "Window story"),
    rec(9, 1, "Scored story", { published_at: hoursAgo(0.5) }),
  ]
  const records = buildServerPairRecords(windowRows, entries, NOW)
  assert.deepEqual(
    records.map((r) => r.id),
    [9, 5],
    "deduped, the 80 h-old row dropped, newest first",
  )
  // The payload shape the story-candidate request builder sends: id/feed_id/published_at/title only.
  assert.deepEqual(Object.keys(records[0]).toSorted(), [
    "feed",
    "feed_id",
    "id",
    "published_at",
    "status",
    "title",
  ])
  const request = createStoryCandidateRequest(records)
  assert.ok(
    request.entries.every(
      (entry) =>
        JSON.stringify(Object.keys(entry).toSorted()) === '["feed_id","id","published_at","title"]',
    ),
    "the privacy contract: only id, feed_id, published_at and title leave the device",
  )
  // Rows without a usable feed id or title never become records.
  assert.equal(
    buildServerPairRecords([], [{ id: 7, feed_id: 1, published_at: hoursAgo(1) }], NOW).length,
    0,
  )
  assert.equal(serverPairKey([rec(3, 1, "a"), rec(1, 1, "b")]), "1,3")
})

test("records are capped at the request builder's limit and the key matches the sent ids exactly", () => {
  // 250 candidate records: only the 200 newest may be sent, and the cache key must be built from
  // exactly those ids (the request builder would drop the rest anyway).
  const many = Array.from({ length: 250 }, (_, i) =>
    rec(1000 + i, 1, `Story ${i}`, { published_at: hoursAgo(i / 60) }),
  )
  const records = buildServerPairRecords([], many, NOW)
  assert.equal(records.length, SERVER_PAIRS_RECORD_CAP)
  assert.equal(records[0].id, 1000, "newest first keeps the cap on the newest records")
  const sent = createStoryCandidateRequest(records)
  assert.equal(sent.entries.length, SERVER_PAIRS_RECORD_CAP)
  assert.deepEqual(
    sent.entries.map((entry) => entry.id),
    records.map((record) => record.id),
    "the payload ids are exactly the record ids",
  )
  assert.equal(
    serverPairKey(records),
    records
      .map((record) => record.id)
      .toSorted((a, b) => a - b)
      .join(","),
    "the cache key is built from the sorted ids that are sent",
  )
})

test("pair filter: different feeds, cosine floor, headline-conflict veto, direct neighbours only", () => {
  const records = [
    rec(1, 1, "Temporal atinge Petrópolis e deixa feridos"),
    rec(2, 2, "Temporal atinge Petrópolis com feridos e desabrigados"),
    rec(3, 3, "Markets rally after the central bank decision"),
    rec(4, 1, "Same feed as one"),
    rec(5, 4, "Chuva causa 3 mortes em Petrópolis"),
    rec(6, 5, "Chuva causa 5 mortes em Petrópolis"),
  ]
  const byId = recordsById(records)
  const adjacency = filterServerPairs(
    [
      pair(1, 2, 0.85), // kept at exactly the floor
      pair(1, 3, 0.849), // below the floor: ignored
      pair(1, 4, 0.99), // same feed: ignored
      pair(5, 6, 0.95), // number conflict: vetoed
      pair(1, 99, 0.9), // unknown id: ignored
    ],
    byId,
  )
  assert.deepEqual([...(adjacency.get(1) ?? [])], [2])
  assert.deepEqual([...(adjacency.get(2) ?? [])], [1])
  assert.equal(adjacency.has(3), false, "cosine 0.849 is below PROMINENCE_SERVER_MIN_COSINE")
  assert.equal(adjacency.has(4), false, "same-feed pairs are ignored")
  assert.equal(adjacency.has(5), false, "the headline-conflict veto drops the pair")
})

test("no transitive chaining: A~B and B~C leave A without C's feed", () => {
  const records = [
    rec(1, 1, "Temporal atinge Petrópolis e deixa feridos"),
    rec(2, 2, "Temporal atinge Petrópolis com feridos"),
    rec(3, 3, "Temporal em Petrópolis faz desabrigados"),
  ]
  const adjacency = filterServerPairs([pair(1, 2, 0.9), pair(2, 3, 0.9)], recordsById(records))
  const serverPairs = { adjacency, recordsById: recordsById(records) }
  const facts = mergedCrossFeedFacts(records[0], null, serverPairs)
  assert.equal(facts.otherSources, 1, "only B's feed counts for A; C is not transitively linked")
  assert.equal(mergedCrossFeedFacts(records[2], null, serverPairs).otherSources, 1)
})

test("the union merge never lowers coverage and joins read status", () => {
  const entry = {
    id: 1,
    feed_id: 1,
    title: "Storm hits the harbour city",
    published_at: hoursAgo(2),
    url: "https://a.example/s",
  }
  const windowRows = [
    {
      id: 2,
      feed_id: 2,
      title: "Storm hits the harbour city",
      url: "https://a.example/s",
      published_at: hoursAgo(2),
      status: "unread",
    },
    {
      id: 3,
      feed_id: 3,
      title: "Storm hits the harbour city",
      url: "https://a.example/s",
      published_at: hoursAgo(2),
      status: "read",
    },
  ]
  const index = buildCrossFeedIndex(windowRows, NOW)
  const phase1 = mergedCrossFeedFacts(entry, index, null)
  assert.deepEqual(phase1, { otherSources: 2, readElsewhere: true }, "phase-1 facts unchanged")

  // Server partners in feeds 2 (already counted) and 4 (new): the union counts 3, not 4.
  const records = [
    rec(1, 1, entry.title),
    rec(2, 2, "Phase-one partner"),
    rec(3, 3, "Phase-one partner read"),
    rec(7, 2, "Server partner in an already counted feed"),
    rec(8, 4, "Server partner in a new feed"),
  ]
  const adjacency = filterServerPairs([pair(1, 7, 0.9), pair(1, 8, 0.9)], recordsById(records))
  const serverPairs = { adjacency, recordsById: recordsById(records) }
  const merged = mergedCrossFeedFacts(entry, index, serverPairs)
  assert.equal(merged.otherSources, 3, "union of distinct feeds: 2, 3 and 4")
  assert.ok(merged.otherSources >= phase1.otherSources)
  assert.equal(merged.readElsewhere, true)

  // A server neighbour read in another source sets readElsewhere on its own.
  const readPartner = [rec(1, 1, entry.title), rec(9, 6, "Server only partner", { status: "read" })]
  const adjacency2 = filterServerPairs([pair(1, 9, 0.87)], recordsById(readPartner))
  const merged2 = mergedCrossFeedFacts(entry, null, {
    adjacency: adjacency2,
    recordsById: recordsById(readPartner),
  })
  assert.deepEqual(merged2, { otherSources: 1, readElsewhere: true })
  assert.equal(mergedCrossFeedFacts(entry, null, null), null, "no window, no pairs: neutral")
})

// A controllable clock + timers and a deferred fetch: no test relies on a real pending timer
// keeping the event loop alive (the CI Node 22 runner flags that), so the store gets them injected.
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

// A few microtask ticks: lets a settled request's continuation (cache write, follow-up start) run.
const tick = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve()
  }
}

const ENDPOINT = "/api/story-candidates/v1/near-duplicates"

test("store: flag off makes zero requests", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [] }
    },
    endpoint: () => null,
    now: clock.now,
    timers: clock.timers,
  })
  assert.equal(store.enabled(), false)
  assert.equal(await store.refresh([rec(1, 1, "a"), rec(2, 2, "b")]), null)
  assert.equal(calls, 0)
  assert.equal(store.read("1,2"), null)
})

test("store: 1500 ms deadline aborts the request and yields phase-1 values", async () => {
  const clock = createFakeClock()
  let seenSignal = null
  let abortedAt = null
  const store = createServerPairsStore({
    getPairs: (records, { signal }) =>
      new Promise((resolve, reject) => {
        seenSignal = signal
        signal.addEventListener("abort", () => {
          abortedAt = clock.now()
          reject(new Error("aborted"))
        })
      }),
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const pending = store.refresh([rec(1, 1, "a"), rec(2, 2, "b")])
  clock.advance(1500)
  const result = await pending
  assert.equal(result, null, "timeout falls back to phase-1 values")
  assert.ok(seenSignal.aborted, "the deadline is an AbortController abort")
  assert.equal(abortedAt, 1500, "the abort fired exactly at the 1500 ms deadline")
  assert.equal(store.read("1,2"), null)
})

test("store: a response arriving after the deadline is still a timeout", async () => {
  const clock = createFakeClock()
  const response = deferred()
  const store = createServerPairsStore({
    getPairs: () => response.promise,
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
    timeoutMs: 10,
  })
  const records = [rec(1, 1, "a"), rec(2, 2, "b")]
  const pending = store.refresh(records)
  clock.advance(10) // deadline fires first
  response.resolve({ pairs: [pair(1, 2, 0.99)] }) // the fetch ignores the abort and answers late
  assert.equal(await pending, null)
  assert.equal(store.read(serverPairKey(records)), null)
})

test("store: cache prevents a second request for the same window within 10 minutes", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [pair(1, 2, 0.9)] }
    },
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const records = [rec(1, 1, "a"), rec(2, 2, "b")]
  const first = await store.refresh(records)
  assert.equal(calls, 1)
  assert.deepEqual([...(first.get(1) ?? [])], [2])
  assert.equal(await store.refresh(records), first, "same window inside the TTL: cached")
  assert.equal(calls, 1)
  assert.deepEqual([...(store.read(serverPairKey(records)).get(2) ?? [])], [1])
  clock.advance(600_001) // past the 10-minute TTL
  await store.refresh(records)
  assert.equal(calls, 2, "the same window may be refreshed again after the TTL")
})

test("store: scrolling adds older entries without changing the key or sending a new request", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [pair(1, 2, 0.9)] }
    },
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  // 200 newest records first, then 30 older ones "load more" while scrolling.
  const base = Array.from({ length: 200 }, (_, i) =>
    rec(1000 + i, 1, `Story ${i}`, { published_at: hoursAgo(i / 60) }),
  )
  const older = Array.from({ length: 30 }, (_, i) =>
    rec(2000 + i, 1, `Old story ${i}`, { published_at: hoursAgo(10 + i) }),
  )
  const recordsA = buildServerPairRecords([], base, NOW)
  await store.refresh(recordsA)
  assert.equal(calls, 1)
  const recordsB = buildServerPairRecords([], [...base, ...older], NOW)
  assert.deepEqual(
    recordsB.map((r) => r.id),
    recordsA.map((r) => r.id),
    "the cap keeps the 200 newest: older entries never enter the record set",
  )
  assert.equal(serverPairKey(recordsB), serverPairKey(recordsA))
  await store.refresh(recordsB)
  assert.equal(calls, 1, "same key inside the TTL: no new request")
})

test("store: a failed window is not retried within the TTL; the latest pending window follows the in-flight one", async () => {
  const clock = createFakeClock()
  let calls = 0
  let concurrent = 0
  let maxConcurrent = 0
  const responses = []
  const store = createServerPairsStore({
    getPairs: (records, { signal }) => {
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
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  const recordsA = [rec(1, 1, "a"), rec(2, 2, "b")]
  const recordsB = [rec(1, 1, "a"), rec(2, 2, "b"), rec(3, 3, "c")]
  const pendingA = store.refresh(recordsA)
  const pendingB = store.refresh(recordsB) // joins the in-flight request, queues window B
  assert.equal(calls, 1, "at most one request in flight")
  responses[0].reject(new Error("HTTP 429")) // window A fails
  assert.equal(await pendingA, null)
  assert.equal(await pendingB, null, "the joiner resolves against its own (still uncached) window")
  // The in-flight settle started exactly one follow-up request for the latest pending window B.
  await tick()
  assert.equal(calls, 2, "the latest distinct pending window gets one follow-up request")
  assert.equal(maxConcurrent, 1, "never more than one request in flight")
  responses[1].resolve({ pairs: [pair(1, 3, 0.9)] })
  await tick()
  assert.deepEqual([...(store.read(serverPairKey(recordsB)).get(1) ?? [])], [3])
  assert.equal(
    await store.refresh(recordsA),
    null,
    "the failed window is not retried inside the TTL",
  )
  assert.equal(calls, 2)
  clock.advance(600_001)
  const retry = store.refresh(recordsA)
  assert.equal(calls, 3, "after the TTL the window may be requested again")
  clock.advance(1500) // the retry's own deadline aborts it
  assert.equal(await retry, null)
})

test("store: expired cache entries are pruned on each refresh", async () => {
  const clock = createFakeClock()
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [] }
    },
    endpoint: () => ENDPOINT,
    now: clock.now,
    timers: clock.timers,
  })
  await store.refresh([rec(1, 1, "a"), rec(2, 2, "b")])
  await store.refresh([rec(3, 3, "c"), rec(4, 4, "d")])
  assert.equal(store.cacheSize(), 2)
  clock.advance(600_001) // both windows expire
  await store.refresh([rec(5, 5, "e"), rec(6, 6, "f")])
  assert.equal(store.cacheSize(), 1, "expired entries are pruned, the fresh one stays")
})

test("store: a valid response is filtered and served from the cache", async () => {
  const clock = createFakeClock()
  const store = createServerPairsStore({
    getPairs: async () => ({ pairs: [pair(1, 2, 0.9), pair(1, 3, 0.5)] }),
    endpoint: () => ENDPOINT,
    auth: { token: "t", server: "s" },
    now: clock.now,
    timers: clock.timers,
  })
  const records = [
    rec(1, 1, "Temporal atinge Petrópolis"),
    rec(2, 2, "Temporal em Petrópolis"),
    rec(3, 3, "Other"),
  ]
  const adjacency = await store.refresh(records)
  assert.deepEqual([...(adjacency.get(1) ?? [])], [2], "the 0.5 pair is filtered out")
  assert.deepEqual([...(store.read(serverPairKey(records)).get(1) ?? [])], [2])
})
