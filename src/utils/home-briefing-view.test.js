import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node ESM tests require the explicit extension. */
import {
  buildHomeBriefingView,
  indexEntriesById,
  resolveBriefingCategoryLabel,
} from "./home-briefing-view.js"
import { buildEssentialItems } from "./home-essentials.js"
/* eslint-enable import/extensions */

/*
 * The wiring the "View briefing" sheet uses: the Essentials items (buildEssentialItems output)
 * projected with Home's own label resolvers and the snapshot's `now`. Pure, like the projection
 * itself: no store, no fetch, no clock.
 */

const NOW = Date.parse("2026-03-10T12:00:00.000Z")
const HOUR = 60 * 60 * 1000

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

// Home's source-name resolver shape (useHomeSourceNames): the label is the feed's display name.
const resolveSourceName = (entryValue) => entryValue?.feed?.title ?? ""

test("briefing-view-wiring: items project with Home labels, snapshot now and safe URLs", () => {
  const e1 = entry(1, {
    feed: { id: 10, title: "Alpha", category: { id: 1, title: "World" } },
  })
  const e2 = entry(2, {
    url: "javascript:alert(1)",
    feed: { id: 11, title: "Beta", category: { id: 2, title: "Tech" } },
  })
  const e3 = entry(3, {
    feed: { id: 10, title: "Alpha", category: { id: 1, title: "World" } },
  })
  const e4 = entry(4, {
    title: " ".repeat(3),
    feed: { id: 12, title: "Gamma", category: { id: 3, title: "  " } },
  })
  const groups = [{ entries: [e1, e3], reason: "headline" }]
  const items = buildEssentialItems([e2, e1, e4], groups)

  const briefing = buildHomeBriefingView(items, { now: NOW, resolveSourceName })

  // Same order as Essentials, never re-ranked.
  assert.deepEqual(
    briefing.stories.map((story) => story.entryId),
    [2, 1, 4],
  )
  assert.deepEqual(briefing.stories[0], {
    entryId: 2,
    title: "Story 2",
    sourceLabel: "Beta",
    categoryLabel: "Tech",
    publishedAt: e2.published_at,
    // A javascript: URL is rejected: no "Open original" for it.
    originalUrl: null,
    coverage: [],
  })
  assert.equal(briefing.stories[1].originalUrl, "https://example.com/story/1")
  assert.equal(briefing.stories[1].sourceLabel, "Alpha")
  assert.equal(briefing.stories[1].categoryLabel, "World")
  assert.deepEqual(
    briefing.stories[1].coverage.map((member) => member.entryId),
    [3],
  )
  // Blank titles pass through unchanged (the view falls back at render); blank category labels
  // are not counted.
  assert.equal(briefing.stories[2].title, " ".repeat(3))
  assert.equal(briefing.stories[2].categoryLabel, null)
  assert.equal(briefing.sourceCount, 3)
  assert.equal(briefing.categoryCount, 2)
  assert.equal(briefing.asOf, NOW)
  assert.equal(briefing.windowStart, NOW - 24 * HOUR)
})

test("briefing-view-wiring: indexEntriesById covers stories and coverage members", () => {
  const e1 = entry(1)
  const e2 = entry(2)
  const items = buildEssentialItems([e1], [{ entries: [e1, e2], reason: "duplicate" }])

  const byId = indexEntriesById(items)

  assert.equal(byId.get("1"), e1)
  assert.equal(byId.get("2"), e2)
  assert.equal(byId.size, 2)
  assert.deepEqual(indexEntriesById(), new Map())
})

test("briefing-view-wiring: resolveBriefingCategoryLabel trims and nulls absent titles", () => {
  assert.equal(resolveBriefingCategoryLabel(entry(1)), "Category 1")
  assert.equal(
    resolveBriefingCategoryLabel(entry(2, { feed: { id: 2, title: "F", category: null } })),
    null,
  )
  assert.equal(
    resolveBriefingCategoryLabel(
      entry(3, { feed: { id: 3, title: "F", category: { id: 3, title: "  " } } }),
    ),
    null,
  )
  assert.equal(resolveBriefingCategoryLabel({}), null)
})
