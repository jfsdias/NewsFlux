import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node ESM tests require the explicit extension. */
import {
  buildDeterministicBriefing,
  resolveBriefingOriginal,
} from "./home-deterministic-briefing.js"
import { buildEssentialItems } from "./home-essentials.js"
/* eslint-enable import/extensions */

const NOW = Date.parse("2026-03-10T12:00:00.000Z")
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const iso = (ms) => new Date(ms).toISOString()

const entry = (id, overrides = {}) => ({
  id,
  title: `Story ${id}`,
  url: `https://example.com/story/${id}`,
  published_at: iso(NOW - HOUR),
  status: "unread",
  feed: { id: 100 + id, title: `Feed ${100 + id}`, category: { id, title: `Category ${id}` } },
  ...overrides,
})

const item = (entryValue, others = []) => ({
  entry: entryValue,
  number: 1,
  others,
  reason: others.length > 0 ? "headline" : null,
})

const resolveSource = (entryValue) => entryValue?.feed?.title ?? null
const resolveCategory = (entryValue) => entryValue?.feed?.category?.title ?? null
const options = { now: NOW, resolveSource, resolveCategory }

const feed = (title, categoryTitle) => ({
  id: title,
  title,
  category: categoryTitle === null ? null : { id: categoryTitle, title: categoryTitle },
})

test("briefing-reuses-essentials-order: stories follow the items order, never re-ranked", () => {
  const e1 = entry(1, { feed: { id: 10, title: "Alpha", category: { id: 1, title: "World" } } })
  const e2 = entry(2, { feed: { id: 11, title: "Beta", category: { id: 2, title: "Tech" } } })
  const e3 = entry(3, { feed: { id: 10, title: "Alpha", category: { id: 1, title: "World" } } })
  const e4 = entry(4, { feed: { id: 12, title: "Gamma", category: { id: 3, title: "Science" } } })
  const e5 = entry(5, { feed: { id: 11, title: "Beta", category: { id: 2, title: "Tech" } } })
  const groups = [
    { entries: [e1, e3], reason: "headline" },
    { entries: [e2, e5], reason: "duplicate" },
  ]
  // Essentials order deliberately not sorted by id, time or score.
  const items = buildEssentialItems([e2, e4, e1], groups)

  const briefing = buildDeterministicBriefing(items, options)

  assert.deepEqual(
    briefing.stories.map((story) => story.entryId),
    [2, 4, 1],
  )
  assert.deepEqual(
    briefing.stories[0].coverage.map((member) => member.entryId),
    [5],
  )
  assert.deepEqual(briefing.stories[1].coverage, [])
  assert.deepEqual(
    briefing.stories[2].coverage.map((member) => member.entryId),
    [3],
  )
  assert.equal(briefing.asOf, NOW)
  assert.equal(briefing.windowStart, NOW - DAY)
  assert.equal(briefing.sourceCount, 3)
  assert.equal(briefing.categoryCount, 3)
})

test("briefing-window-boundaries-and-clock-skew: edges inclusive, 14 min kept, 16 min dropped", () => {
  const story = entry(1, { published_at: iso(NOW - 2 * DAY) }) // outside the window, but stays
  const others = [
    entry(11, { published_at: iso(NOW - DAY - 1) }), // one ms too old
    entry(12, { published_at: iso(NOW - DAY) }), // exact low edge
    entry(13, { published_at: iso(NOW) }),
    entry(14, { published_at: iso(NOW + 15 * MIN) }), // exact future-tolerance edge
    entry(15, { published_at: iso(NOW + 15 * MIN + 1) }), // one ms too far ahead
    entry(16, { published_at: iso(NOW + 14 * MIN) }), // 14 min future: clock skew
    entry(17, { published_at: iso(NOW + 16 * MIN) }), // 16 min future: not yet
  ]

  const briefing = buildDeterministicBriefing([item(story, others)], options)

  assert.deepEqual(
    briefing.stories.map((s) => s.entryId),
    [1],
  )
  assert.deepEqual(
    briefing.stories[0].coverage.map((member) => member.entryId),
    [12, 13, 14, 16],
  )
  assert.equal(briefing.windowStart, NOW - DAY)
  assert.equal(briefing.asOf, NOW)

  const custom = buildDeterministicBriefing(
    [
      item(entry(2), [
        entry(21, { published_at: iso(NOW - HOUR - 1) }),
        entry(22, { published_at: iso(NOW - HOUR) }),
        entry(23, { published_at: iso(NOW + MIN + 1) }),
        entry(24, { published_at: iso(NOW + MIN) }),
      ]),
    ],
    { now: NOW, windowMs: HOUR, futureToleranceMs: MIN, resolveSource, resolveCategory },
  )
  assert.equal(custom.windowStart, NOW - HOUR)
  assert.equal(custom.asOf, NOW)
  assert.deepEqual(
    custom.stories[0].coverage.map((member) => member.entryId),
    [22, 24],
  )
})

test("briefing-filters-out-of-window-coverage: only in-window members stay, the story stays", () => {
  const inWindow = entry(11, { published_at: iso(NOW - HOUR) })
  const tooOld = entry(12, { published_at: iso(NOW - 25 * HOUR) })
  const tooFarAhead = entry(13, { published_at: iso(NOW + 30 * MIN) })
  const unparseable = entry(14, { published_at: "not-a-date" })
  const noDate = entry(15, { published_at: undefined })
  const oldStory = entry(1, { published_at: iso(NOW - 30 * HOUR) })
  const k2 = entry(21, { published_at: iso(NOW - 3 * HOUR) })
  const k3 = entry(22, { published_at: iso(NOW + 10 * MIN) })
  const recentStory = entry(2, { published_at: iso(NOW - 2 * HOUR) })

  const briefing = buildDeterministicBriefing(
    [
      item(oldStory, [inWindow, tooOld, tooFarAhead, unparseable, noDate]),
      item(recentStory, [k2, k3]),
    ],
    options,
  )

  assert.deepEqual(
    briefing.stories.map((story) => story.entryId),
    [1, 2],
  )
  assert.deepEqual(
    briefing.stories[0].coverage.map((member) => member.entryId),
    [11],
  )
  assert.deepEqual(
    briefing.stories[1].coverage.map((member) => member.entryId),
    [21, 22],
  )
})

test("briefing-distinct-sources-and-categories: stories plus kept coverage, dropped members excluded", () => {
  const m1 = entry(11, { published_at: iso(NOW - HOUR), feed: feed("B", "Y") })
  const dropped = entry(12, { published_at: iso(NOW - 25 * HOUR), feed: feed("E", "Z") })
  const m3 = entry(13, { published_at: iso(NOW - 2 * HOUR), feed: feed("C", "X") })
  const m4 = entry(14, { published_at: iso(NOW - 30 * MIN), feed: feed("D", "Y") })
  const story1 = entry(1, { feed: feed("A", "X") })
  const story2 = entry(2, { feed: feed("A", "W") })
  const story3 = entry(3, { feed: null })

  const briefing = buildDeterministicBriefing(
    [item(story1, [m1, dropped]), item(story2, [m3]), item(story3, [m4])],
    options,
  )

  // Sources: A, B, C, D — E only appears on the dropped member. Categories: X, W, Y — Z dropped.
  assert.equal(briefing.sourceCount, 4)
  assert.equal(briefing.categoryCount, 3)
})

test("briefing-rejects-invalid-original-urls: only absolute http(s) URLs, never synthesized", () => {
  assert.equal(
    resolveBriefingOriginal({ url: "https://example.com/story?a=1#frag" }),
    "https://example.com/story?a=1#frag",
  )
  // eslint-disable-next-line unicorn/prefer-https -- plain http is a valid absolute URL too.
  assert.equal(resolveBriefingOriginal({ url: "http://example.com" }), "http://example.com/")
  assert.equal(
    resolveBriefingOriginal({ url: "  https://example.com/padded  " }),
    "https://example.com/padded",
  )
  assert.equal(resolveBriefingOriginal({ url: "javascript:alert(1)" }), null)
  assert.equal(resolveBriefingOriginal({ url: "data:text/html;base64,AAAA" }), null)
  assert.equal(resolveBriefingOriginal({ url: "/relative/path" }), null)
  assert.equal(resolveBriefingOriginal({ url: "example.com/no-scheme" }), null)
  assert.equal(resolveBriefingOriginal({ url: "ftp://example.com/f" }), null)
  assert.equal(resolveBriefingOriginal({ url: "mailto:a@b.c" }), null)
  assert.equal(resolveBriefingOriginal({ url: "" }), null)
  assert.equal(resolveBriefingOriginal({ url: " ".repeat(3) }), null)
  assert.equal(resolveBriefingOriginal({ url: 42 }), null)
  assert.equal(resolveBriefingOriginal({ url: null }), null)
  assert.equal(resolveBriefingOriginal({}), null)
  assert.equal(resolveBriefingOriginal(null), null)

  const story = entry(1, { url: "javascript:alert(1)" })
  const member = entry(11, { url: "/relative" })
  const briefing = buildDeterministicBriefing([item(story, [member])], options)
  assert.equal(briefing.stories[0].originalUrl, null)
  assert.equal(briefing.stories[0].coverage[0].originalUrl, null)
  assert.equal(briefing.stories[0].entryId, 1)
})

test("briefing-empty-and-sparse-inputs: empty list and items with missing fields", () => {
  const empty = buildDeterministicBriefing([], options)
  assert.deepEqual(empty, {
    stories: [],
    sourceCount: 0,
    categoryCount: 0,
    windowStart: NOW - DAY,
    asOf: NOW,
  })
  assert.deepEqual(buildDeterministicBriefing(null, options), empty)
  assert.deepEqual(buildDeterministicBriefing(undefined, options), empty)

  const sparse = buildDeterministicBriefing(
    [{ entry: { id: 7, title: "Sparse" } }, { entry: entry(8), others: undefined }],
    options,
  )
  assert.equal(sparse.stories.length, 2)
  assert.equal(sparse.stories[0].entryId, 7)
  assert.equal(sparse.stories[0].title, "Sparse")
  assert.equal(sparse.stories[0].originalUrl, null)
  assert.equal(sparse.stories[0].publishedAt, undefined)
  assert.equal(sparse.stories[0].sourceLabel, null)
  assert.equal(sparse.stories[0].categoryLabel, null)
  assert.deepEqual(sparse.stories[0].coverage, [])
  assert.deepEqual(sparse.stories[1].coverage, [])
  assert.equal(sparse.sourceCount, 1)
  assert.equal(sparse.categoryCount, 1)
})

test("briefing-no-generated-content: every output title is === an input title, shape exact", () => {
  const longTitle = `Long ${"x".repeat(300)}` // never truncated
  const story = entry(1, { title: "  padded  " })
  const m1 = entry(11, { title: longTitle })
  const m2 = entry(12, { title: "" })
  const m3 = entry(13, { title: "<b>markup stays</b>" })
  const story2 = entry(2, { title: "Ünïcödé — em dash" })

  const briefing = buildDeterministicBriefing([item(story, [m1, m2, m3]), item(story2)], options)

  assert.strictEqual(briefing.stories[0].title, story.title)
  assert.strictEqual(briefing.stories[0].coverage[0].title, longTitle)
  assert.strictEqual(briefing.stories[0].coverage[1].title, "")
  assert.strictEqual(briefing.stories[0].coverage[2].title, "<b>markup stays</b>")
  assert.strictEqual(briefing.stories[1].title, story2.title)
  assert.equal(briefing.stories[0].coverage[0].title.length, 305)
  assert.deepEqual(Object.keys(briefing).toSorted(), [
    "asOf",
    "categoryCount",
    "sourceCount",
    "stories",
    "windowStart",
  ])
  for (const s of briefing.stories) {
    assert.deepEqual(Object.keys(s).toSorted(), [
      "categoryLabel",
      "coverage",
      "entryId",
      "originalUrl",
      "publishedAt",
      "sourceLabel",
      "title",
    ])
    for (const member of s.coverage) {
      assert.deepEqual(Object.keys(member).toSorted(), [
        "entryId",
        "originalUrl",
        "publishedAt",
        "sourceLabel",
        "title",
      ])
    }
  }
})

test("briefing-does-not-mutate-input: frozen items and entries pass through untouched", () => {
  const deepFreeze = (value) => {
    if (value !== null && typeof value === "object") {
      for (const key of Object.keys(value)) {
        deepFreeze(value[key])
      }
      Object.freeze(value)
    }
    return value
  }
  const story = entry(1)
  const member = entry(11)
  const items = deepFreeze([item(story, [member]), item(entry(2))])
  const before = JSON.stringify(items)

  const briefing = buildDeterministicBriefing(items, options)

  assert.equal(JSON.stringify(items), before)
  assert.notEqual(briefing.stories, items)
  assert.notEqual(briefing.stories[0], items[0])
  assert.deepEqual(
    briefing.stories.map((s) => s.entryId),
    [1, 2],
  )
  assert.deepEqual(
    briefing.stories[0].coverage.map((m) => m.entryId),
    [11],
  )
})
