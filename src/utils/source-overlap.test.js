import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions */
import {
  countSourceStories,
  measureSourceOverlap,
  OVERLAP_MAX_AGE_MS,
  overlapRows,
} from "./source-overlap.js"
/* eslint-enable import/extensions */

const NOW = Date.parse("2026-12-24T12:00:00Z")
const HOUR = 60 * 60_000

const feedsById = new Map(
  [
    [1, "https://alfa.test"],
    [2, "https://www.beta.test"],
    [3, "https://beta.test/sport"], // the same site as 2
    [4, "https://gama.test"],
  ].map(([id, site_url]) => [String(id), { id, site_url }]),
)

let nextId = 1
const row = (feed_id, title, hoursAgo = 1) => ({
  id: nextId++,
  feed_id,
  title,
  url: `https://x.test/${nextId}`,
  published_at: new Date(NOW - hoursAgo * HOUR).toISOString(),
  status: "unread",
})

const HARBOR = "Harbor authority closes main port after storm damage"
const FERRY = "Ferry fleet adds a third night crossing after the terminal reopens"
const AURORA = "Mountain observatory records the longest aurora in forty winters"
const LIBRARY = "Village library lends garden tools beside the poetry shelves"

const measure = (rows, now = NOW) =>
  Object.fromEntries(measureSourceOverlap(overlapRows({ rows }, { feedsById, now }), { feedsById }))

test("counts the stories of a source that another outlet also ran", () => {
  const rows = [
    row(1, HARBOR),
    row(1, FERRY),
    row(1, LIBRARY),
    row(2, HARBOR, 2),
    row(4, FERRY, 3),
    row(4, HARBOR, 4),
  ]
  // Sources 2 and 4 published too little in the day to say anything about them.
  assert.deepEqual(measure(rows), { 1: { total: 3, repeated: 2 } })
})

test("a source with stories of its own only is told so, not left out", () => {
  const rows = [row(4, HARBOR), row(4, FERRY), row(4, LIBRARY), row(1, AURORA)]
  assert.deepEqual(measure(rows), { 4: { total: 3, repeated: 0 } })
})

test("two feeds of one site are not each other's other source", () => {
  const rows = [
    row(2, HARBOR),
    row(2, FERRY),
    row(2, AURORA),
    row(3, HARBOR, 2),
    row(3, FERRY, 2),
    row(1, AURORA, 2),
  ]
  assert.deepEqual(measure(rows), { 2: { total: 3, repeated: 1 } })
})

test("the same headline twice in one source is not a repeat in another", () => {
  const rows = [row(1, HARBOR), row(1, HARBOR, 2), row(1, HARBOR, 3)]
  assert.deepEqual(measure(rows), { 1: { total: 3, repeated: 0 } })
})

test("only the last day counts, and only sources still in the catalog", () => {
  const rows = [
    row(1, HARBOR),
    row(1, FERRY),
    row(1, LIBRARY),
    row(1, AURORA, 30),
    row(4, AURORA, 30),
    row(99, HARBOR),
  ]
  assert.deepEqual(measure(rows), { 1: { total: 3, repeated: 0 } })
})

test("headlines from an old visit to Home say nothing about the last day", () => {
  const rows = [row(1, HARBOR), row(1, FERRY), row(1, LIBRARY)]
  const newest = NOW - HOUR
  assert.deepEqual(measure(rows, newest + OVERLAP_MAX_AGE_MS), { 1: { total: 3, repeated: 0 } })
  assert.deepEqual(measure(rows, newest + OVERLAP_MAX_AGE_MS + 1), {})
  assert.deepEqual(overlapRows(null, { feedsById, now: NOW }), [])
})

test("for a day after the device kept only part of one, the headlines say nothing", () => {
  const rows = [row(1, HARBOR), row(1, FERRY), row(1, LIBRARY)]
  const kept = (cutAt) => overlapRows({ rows, cutAt }, { feedsById, now: NOW }).length
  assert.equal(kept(NOW), 0)
  assert.equal(kept(NOW - 24 * HOUR + 1), 0)
  assert.equal(kept(NOW - 24 * HOUR), 3)
  assert.equal(kept(null), 3)
})

test("while it counts again, a number stays when its total did not change", () => {
  const rows = [row(1, HARBOR), row(1, FERRY), row(1, LIBRARY), row(2, HARBOR)]
  const known = measureSourceOverlap(rows, { feedsById })
  assert.deepEqual(Object.fromEntries(countSourceStories(rows, known)), {
    1: { total: 3, repeated: 1 },
  })
  assert.deepEqual(Object.fromEntries(countSourceStories([...rows, row(1, AURORA)], known)), {
    1: { total: 4, repeated: null },
  })
})

test("the count alone keeps the place of exactly the sources that get a number", () => {
  const rows = [row(1, HARBOR), row(1, FERRY), row(1, LIBRARY), row(4, HARBOR)]
  assert.deepEqual(Object.fromEntries(countSourceStories(rows)), {
    1: { total: 3, repeated: null },
  })
  assert.deepEqual(
    [...countSourceStories(rows).keys()],
    [...measureSourceOverlap(rows, { feedsById }).keys()],
  )
})
