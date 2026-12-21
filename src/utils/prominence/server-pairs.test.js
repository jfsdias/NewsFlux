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

test("records: window ∪ entries, deduped by id, 72 h, newest first, capped at 400", () => {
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
  const many = Array.from({ length: SERVER_PAIRS_RECORD_CAP + 50 }, (_, i) =>
    rec(1000 + i, 1, `Story ${i}`, { published_at: hoursAgo(i / 60) }),
  )
  const capped = buildServerPairRecords([], many, NOW)
  assert.equal(capped.length, SERVER_PAIRS_RECORD_CAP)
  assert.equal(capped[0].id, 1000, "newest first keeps the cap on the newest records")
  // Rows without a usable feed id or title never become records.
  assert.equal(
    buildServerPairRecords([], [{ id: 7, feed_id: 1, published_at: hoursAgo(1) }], NOW).length,
    0,
  )
  assert.equal(serverPairKey([rec(3, 1, "a"), rec(1, 1, "b")]), "1,3")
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

test("store: flag off makes zero requests", async () => {
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [] }
    },
    endpoint: () => null,
    now: () => NOW,
  })
  assert.equal(store.enabled(), false)
  assert.equal(await store.refresh([rec(1, 1, "a"), rec(2, 2, "b")]), null)
  assert.equal(calls, 0)
  assert.equal(store.read("1,2"), null)
})

test("store: 1500 ms deadline aborts the request and yields phase-1 values", async () => {
  let seenSignal = null
  const store = createServerPairsStore({
    getPairs: (records, { signal }) =>
      new Promise((resolve, reject) => {
        seenSignal = signal
        signal.addEventListener("abort", () => reject(new Error("aborted")))
      }),
    endpoint: () => "/api/story-candidates/v1/near-duplicates",
    now: () => NOW,
  })
  const started = Date.now()
  const result = await store.refresh([rec(1, 1, "a"), rec(2, 2, "b")])
  const waited = Date.now() - started
  assert.equal(result, null, "timeout falls back to phase-1 values")
  assert.ok(seenSignal.aborted, "the deadline is an AbortController abort")
  assert.ok(waited >= 1400 && waited < 5000, `waited ~1500 ms (got ${waited} ms)`)
  assert.equal(store.read("1,2"), null)
})

test("store: a response arriving after the deadline is still a timeout", async () => {
  const store = createServerPairsStore({
    getPairs: async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
      return { pairs: [pair(1, 2, 0.99)] }
    },
    endpoint: () => "/api/story-candidates/v1/near-duplicates",
    now: () => NOW,
    timeoutMs: 10,
  })
  const records = [rec(1, 1, "a"), rec(2, 2, "b")]
  assert.equal(await store.refresh(records), null)
  assert.equal(store.read(serverPairKey(records)), null)
})

test("store: cache prevents a second request for the same window within 10 minutes", async () => {
  let now = NOW
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      return { pairs: [pair(1, 2, 0.9)] }
    },
    endpoint: () => "/api/story-candidates/v1/near-duplicates",
    now: () => now,
  })
  const records = [rec(1, 1, "a"), rec(2, 2, "b")]
  const first = await store.refresh(records)
  assert.equal(calls, 1)
  assert.deepEqual([...(first.get(1) ?? [])], [2])
  assert.equal(await store.refresh(records), first, "same window inside the TTL: cached")
  assert.equal(calls, 1)
  assert.deepEqual([...(store.read(serverPairKey(records)).get(2) ?? [])], [1])
  now += 600_001 // past the 10-minute TTL
  await store.refresh(records)
  assert.equal(calls, 2, "the same window may be refreshed again after the TTL")
})

test("store: a failed window is not retried within the TTL, one request in flight", async () => {
  let now = NOW
  let calls = 0
  const store = createServerPairsStore({
    getPairs: async () => {
      calls += 1
      throw new Error("HTTP 429")
    },
    endpoint: () => "/api/story-candidates/v1/near-duplicates",
    now: () => now,
  })
  const recordsA = [rec(1, 1, "a"), rec(2, 2, "b")]
  const recordsB = [rec(1, 1, "a"), rec(2, 2, "b"), rec(3, 3, "c")]
  const [first, second] = await Promise.all([store.refresh(recordsA), store.refresh(recordsB)])
  assert.equal(first, null)
  assert.equal(second, null, "a second window joins the in-flight request instead of starting one")
  assert.equal(calls, 1, "at most one request in flight")
  assert.equal(
    await store.refresh(recordsA),
    null,
    "the failed window is not retried inside the TTL",
  )
  assert.equal(calls, 1)
  now += 600_001
  await store.refresh(recordsA)
  assert.equal(calls, 2, "after the TTL the window may be requested again")
})

test("store: a valid response is filtered and served from the cache", async () => {
  const store = createServerPairsStore({
    getPairs: async () => ({ pairs: [pair(1, 2, 0.9), pair(1, 3, 0.5)] }),
    endpoint: () => "/api/story-candidates/v1/near-duplicates",
    auth: { token: "t", server: "s" },
    now: () => NOW,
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
