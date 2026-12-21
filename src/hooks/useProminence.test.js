/* eslint-disable import/extensions, import/no-relative-parent-imports -- Native Node tests. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  buildServerPairRecords,
  filterServerPairs,
  serverPairKey,
} from "../utils/prominence/server-pairs.js"
import { buildCrossFeedIndex } from "../utils/prominence/title-match.js"

import { createPageSession, createTitleWindow, prominenceForPage } from "./useProminence.js"
const entries = [
  {
    id: 1,
    feed_id: 2,
    title: "Science news",
    published_at: "2026-12-20",
    status: "unread",
    content: "private",
  },
]
test("excluded routes, missing window and sealed scores", () => {
  for (const routeKind of ["search", "history"]) {
    assert.equal(prominenceForPage(entries, { routeKind }).size, 0)
  }
  const frozen = prominenceForPage(entries, { routeKind: "feed", crossFeed: null })
  assert.ok(Number.isFinite(frozen.get(1).score))
  assert.equal(
    prominenceForPage([{ ...entries[0], status: "read" }], { frozen }).get(1),
    frozen.get(1),
  )
})
test("owner marks are the ownerMark input: clickbait disqualifies, not-clickbait overrides the model", () => {
  const bait = [
    {
      id: 1,
      feed_id: 2,
      title: "Você não vai acreditar no que este cachorro fez",
      published_at: "2026-12-20",
      status: "unread",
      content: "<p>Autoridades informaram que os detalhes serão divulgados em breve.</p>",
    },
  ]
  // The model alone already flags this title at the base threshold.
  assert.equal(prominenceForPage(bait, { routeKind: "feed" }).get(1).disqualified, true)
  const marked = prominenceForPage(bait, {
    routeKind: "feed",
    ownerMarks: new Map([[1, "clickbait"]]),
  })
  assert.equal(marked.get(1).disqualified, true)
  assert.equal(marked.get(1).components.clickbait, 1)
  // "not clickbait" overrides the model: not disqualified, zero clickbait component.
  const override = prominenceForPage(bait, {
    routeKind: "feed",
    ownerMarks: new Map([[1, "not-clickbait"]]),
  })
  assert.equal(override.get(1).disqualified, false)
  assert.equal(override.get(1).components.clickbait, 0)
  // An entry-level ownerMark (future server input) keeps precedence over the local map.
  const both = prominenceForPage([{ ...bait[0], ownerMark: "not-clickbait" }], {
    routeKind: "feed",
    ownerMarks: new Map([[1, "clickbait"]]),
  })
  assert.equal(both.get(1).disqualified, false)
  // Per-feed mark counts feed the threshold: 3 clickbait marks lower it by 0.05.
  const lowered = prominenceForPage(bait, {
    routeKind: "feed",
    markCounts: { 2: { clickbait: 3 } },
  })
  assert.equal(lowered.get(1).disqualified, true)
})

test("window strips bodies and throttles failures", async () => {
  const cache = createTitleWindow()
  let requests = 0
  const fetchWindow = async () => {
    requests++
    return { entries }
  }
  await cache.refresh(fetchWindow, 0)
  assert.equal(cache.read(1)[0].content, undefined)
  await cache.refresh(fetchWindow, 1)
  assert.equal(requests, 1)
  await cache.refresh(async () => {
    throw new Error("offline")
  }, 600_001)
  assert.equal(cache.read(600_002), null)
  await cache.refresh(fetchWindow, 600_003)
  assert.equal(requests, 1)
})

test("a sealed page is frozen: mark changes and a late cross-feed window never rescore it", () => {
  const session = createPageSession(true)
  const page = [1, 2, 3].map((id) => ({
    id,
    feed_id: 2,
    title: `Story ${id}`,
    published_at: "2026-12-20",
    status: "unread",
    content: "<p>Body.</p>",
  }))
  const sealed = session.score(page, 1, false, "feed", new Map(), {})
  assert.ok(sealed.size >= 3)

  // A mark change on a sealed entry (same entries) returns the frozen map verbatim.
  const marked = session.score(page, 1, false, "feed", new Map([[1, "clickbait"]]), {})
  assert.equal(marked, sealed, "no reseal: the same map object comes back")
  for (const [id, record] of sealed) {
    assert.equal(marked.get(id), record, `entry ${id} record untouched by the mark`)
  }

  // A late cross-feed window arrives: only the new entries are scored on top of the frozen ones.
  const late = [
    {
      id: 99,
      feed_id: 3,
      title: "Late cross-feed story",
      published_at: "2026-12-20",
      status: "unread",
      content: "<p>Late.</p>",
    },
  ]
  const withLate = session.score(
    [...page, ...late],
    1,
    false,
    "feed",
    new Map([[1, "clickbait"]]),
    {},
  )
  for (const [id, record] of sealed) {
    assert.equal(withLate.get(id), record, "the sealed records survive the late window")
  }
  assert.ok(Number.isFinite(withLate.get(99).score), "the late entry is scored")

  // Undoing the mark changes nothing either: still the same frozen records.
  const undone = session.score([...page, ...late], 1, false, "feed", new Map(), {})
  assert.equal(undone, withLate)
  for (const [id, record] of withLate) {
    assert.equal(undone.get(id), record)
  }
})

test("server pairs reinforce coverage on later pages only; the sealed page never re-scores", () => {
  const now = Date.parse("2026-12-20T12:00:00.000Z")
  const page = [1, 2, 3].map((id) => ({
    id,
    feed_id: 2,
    title: `Story ${id} about the harbour`,
    published_at: "2026-12-20T10:00:00.000Z",
    status: "unread",
    content: "<p>Body.</p>",
  }))
  // A fake pairs store whose cache starts empty and is filled "later" (after the first seal).
  const cache = new Map()
  const pairs = {
    enabled: () => true,
    read: (key) => cache.get(key) ?? null,
    refresh: async () => null,
  }
  const session = createPageSession(true, pairs)
  const sealed = session.score(page, 1, false, "feed", new Map(), {})
  assert.equal(sealed.get(1).otherSources, 0, "sealed before any server response: phase-1 values")

  // The server answered: partner 91 in feed 7 pairs with entry 1.
  const records = buildServerPairRecords(
    [
      {
        id: 91,
        feed_id: 7,
        title: "Harbour story from another source",
        published_at: "2026-12-20T09:00:00.000Z",
        status: "unread",
      },
      ...page,
    ],
    page,
    now,
  )
  const adjacency = filterServerPairs(
    [{ entryAId: 1, entryBId: 91, cosine: 0.9 }],
    new Map(records.map((r) => [r.id, r])),
  )
  cache.set(serverPairKey(records), adjacency)

  // The sealed page is untouched: same records come back verbatim.
  const again = session.score(page, 1, false, "feed", new Map(), {})
  assert.equal(again, sealed)
  assert.equal(again.get(1).otherSources, 0)

  // A later page (new entries) is sealed with the merged facts: coverage raised, never lowered.
  const late = [
    {
      id: 99,
      feed_id: 2,
      title: "Story 99 about the harbour",
      published_at: "2026-12-20T10:00:00.000Z",
      status: "unread",
      content: "<p>Late.</p>",
    },
  ]
  const withLate = session.score([...page, ...late], 1, false, "feed", new Map(), {})
  for (const [id, record] of sealed) {
    assert.equal(withLate.get(id), record, "sealed records survive the server response")
  }
  assert.equal(
    withLate.get(99).otherSources,
    0,
    "99 has no pair; the window has no phase-1 match either",
  )
  // A later page in another scope (the /all list scores the partner entry too) is sealed with the
  // merged facts: coverage raised, never lowered.
  const partner = {
    id: 91,
    feed_id: 7,
    title: "Harbour story from another source",
    published_at: "2026-12-20T09:00:00.000Z",
    status: "unread",
    content: "<p>Partner.</p>",
  }
  const session2 = createPageSession(true, pairs)
  const rescored = session2.score([...page, partner], 1, false, "feed", new Map(), {})
  assert.equal(rescored.get(1).otherSources, 1, "the merged otherSources reaches the score")
  assert.equal(rescored.get(1).components.coverage, 1 / 3)
  assert.equal(rescored.get(91).otherSources, 1, "the pair is symmetric")
})
