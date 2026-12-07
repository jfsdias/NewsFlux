import assert from "node:assert/strict"
import { test } from "node:test"

// Node tests require the explicit extension.
import {
  buildBriefing,
  getEditorialTitle,
  groupHomeStories,
  projectFocus,
  // eslint-disable-next-line import/extensions
} from "./home-editorial-intelligence.js"

const entry = (id, feed, title, date = "2026-01-01T00:00:00Z") => ({
  id,
  feed_id: feed,
  title,
  published_at: date,
  status: "unread",
})
test("the same headline from two sources within the window is one story", () => {
  const a = entry(1, 1, "Major climate agreement reaches global summit")
  const b = entry(2, 2, "Global summit reaches major climate agreement today")
  assert.deepEqual(groupHomeStories([a, b]), [{ entries: [a, b], reason: "headline" }])
  assert.deepEqual(groupHomeStories([b, a]), [{ entries: [a, b], reason: "headline" }])
})

test("focus and briefing preserve order and do not mutate input", () => {
  const entries = [entry(1, 1, "one"), entry(2, 2, "two"), entry(3, 1, "three")]
  const snapshot = structuredClone(entries)
  assert.deepEqual(
    projectFocus(entries, "1").map((e) => e.id),
    [1, 3],
  )
  assert.deepEqual(
    projectFocus(entries, "").map((e) => e.id),
    [1, 2, 3],
  )
  // Two sources cannot fill five places, so source 1 repeats after every source had one.
  assert.deepEqual(buildBriefing(entries, { now: Date.parse("2026-01-01T12:00:00Z") }), {
    entries: [entries[1], entries[0], entries[2]],
    recentCount: 3,
    sourceCount: 2,
    unreadCount: 3,
  })
  assert.equal(
    buildBriefing(entries, { now: Date.parse("2026-01-04T00:00:00Z") }).entries.length,
    0,
  )
  assert.deepEqual(entries, snapshot)
})

test("briefing shows one entry per story and the preferred source represents it", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const entries = [
    entry(1, 1, "Major climate agreement reaches global summit"),
    entry(2, 2, "Global summit reaches major climate agreement today"),
    entry(3, 3, "Independent technology report"),
    entry(4, 3, "Another technology report"),
  ]
  const groups = groupHomeStories(entries)
  assert.deepEqual(
    buildBriefing(entries, { now, groups, preferences: { 2: 1 } }).entries.map((item) => item.id),
    [2, 3, 4],
  )
  // A story covered by another source outranks a single-source item of the same age.
  assert.deepEqual(
    buildBriefing(entries, { now, groups }).entries.map((item) => item.id),
    [1, 3, 4],
  )
  // Without groups (the kill switch) every entry stands alone.
  assert.deepEqual(
    buildBriefing(entries, { now }).entries.map((item) => item.id),
    [1, 2, 3, 4],
  )
})

test("Focus on one source and few-source accounts still fill five Essentials", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const hour = (h) => new Date(now - h * 3_600_000).toISOString()
  const single = Array.from({ length: 8 }, (_, index) =>
    entry(index + 1, 7, `Distinct report number ${index}`, hour(index)),
  )
  assert.deepEqual(
    buildBriefing(projectFocus(single, "7"), { now }).entries.map((item) => item.id),
    [1, 2, 3, 4, 5],
  )
  // Two copies of one story from the same source still appear once.
  const copies = [
    { ...entry(20, 8, "Wire story", hour(0)), url: "https://wire.example.com/a" },
    { ...entry(21, 8, "Wire story", hour(1)), url: "https://wire.example.com/a" },
    entry(22, 8, "Other report", hour(2)),
  ]
  const groups = groupHomeStories(copies, { duplicateOption: "url" })
  assert.deepEqual(
    buildBriefing(copies, { now, groups }).entries.map((item) => item.id),
    [20, 22],
  )
})

test("with five or more sources every Essential comes from a different source", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const entries = Array.from({ length: 12 }, (_, index) =>
    entry(index + 1, 1 + (index % 6), `Report ${index} on subject ${index}`),
  )
  const sources = buildBriefing(entries, { now }).entries.map((item) => item.feed_id)
  assert.equal(sources.length, 5)
  assert.equal(new Set(sources).size, 5)
})

test("entries dated a few minutes ahead count as new; further ahead they wait", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const at = (minutes) => new Date(now + minutes * 60_000).toISOString()
  const entries = [
    entry(1, 1, "Slightly ahead of the device clock", at(10)),
    entry(2, 2, "Hours ahead because of a wrong time zone", at(180)),
    entry(3, 3, "An hour old", at(-60)),
  ]
  assert.deepEqual(
    buildBriefing(entries, { now }).entries.map((item) => item.id),
    [1, 3],
  )
})

const markRead = (item) => ({ ...item, status: "read" })

test("a read story still shows when it is clearly best; a close unread story comes first", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const hour = (h) => new Date(now - h * 3_600_000).toISOString()
  const entries = [
    markRead(entry(1, 1, "Fresh report already read", hour(0.2))),
    markRead(entry(2, 2, "Read report three hours old", hour(3))),
    entry(3, 3, "Unread report a bit older", hour(3.5)),
    entry(4, 4, "Unread report from yesterday evening", hour(20)),
  ]
  const ids = (options = {}) =>
    buildBriefing(entries, { now, ...options }).entries.map((item) => item.id)
  // Entry 1 is far fresher than anything unread; entry 3 is close to entry 2, so it goes first.
  assert.deepEqual(ids(), [1, 3, 2, 4])
  // Ranking can use the status each entry had when it loaded instead of its live status.
  assert.deepEqual(ids({ readEntryIds: new Set() }), [1, 2, 3, 4])
})

test("headlines that only share vocabulary never group or chain", () => {
  const entries = [
    // 1 and 2 open alike and then differ; 2 and 3 share two plain words, short of three.
    entry(1, 1, "alpha bravo charlie delta"),
    entry(2, 2, "alpha bravo charlie echo"),
    entry(3, 3, "charlie echo foxtrot golf"),
  ]
  assert.deepEqual(groupHomeStories(entries), [])
  assert.deepEqual(groupHomeStories(entries.toReversed()), [])
})

test("category preference changes within-category choice without changing entries or source state", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const entries = [
    { ...entry(1, 1, "First report"), feed: { category: { id: 1 } } },
    { ...entry(2, 2, "Second report"), feed: { category: { id: 2 } } },
    { ...entry(3, 3, "Third report"), feed: { category: { id: 2 } } },
  ]
  const before = structuredClone(entries)
  const result = buildBriefing(entries, { now, categoryPreferences: { 2: 1 } })
  assert.equal(result.entries[0].id, 2)
  assert.deepEqual(entries, before)
  assert.equal(buildBriefing(entries, { now, categoryPreferences: { 2: -1 } }).entries[0].id, 1)
})

// eslint-disable-next-line import/extensions
const { projectHomePersonalization } = await import("./home-personalization-projection.js")

test("briefing preserves distinct sources with matching hashes and surfaces a rarer source", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const entries = [
    { ...entry(1, 1, "Dominant one"), hash: "same", feed: { id: 1, category: { id: 1 } } },
    { ...entry(2, 1, "Dominant two"), feed: { id: 1, category: { id: 1 } } },
    { ...entry(3, 1, "Dominant three"), feed: { id: 1, category: { id: 1 } } },
    { ...entry(4, 2, "Rare source"), feed: { id: 2, category: { id: 1 } } },
    {
      ...entry(5, 3, "Copy from another source"),
      hash: "same",
      feed: { id: 3, category: { id: 1 } },
    },
  ]
  const result = buildBriefing(entries, { now })
  assert.equal(result.entries[0].id, 4)
  assert.equal(result.entries.filter((item) => item.hash === "same").length, 2)
  const v1 = projectHomePersonalization({
    entries,
    baselineHighlightIds: [1, 2, 3],
    baselineRecentIds: [4, 5],
    freshnessWindow: 3_600_000,
  })
  assert.equal(v1.highlightIds[0], 1)
  assert.equal(result.entries[0].id, 4)
})

test("blank or missing titles get an accessible fallback", () => {
  assert.equal(getEditorialTitle({ title: "  " }, "Untitled article"), "Untitled article")
  assert.equal(getEditorialTitle({ title: null }, "Untitled article"), "Untitled article")
  assert.equal(getEditorialTitle({ title: "Named" }, "Untitled article"), "Named")
})

test("an entry matching two others that do not match each other joins one, in every order", () => {
  const short = entry(1, 1, "Harbor storm closes main port terminal")
  const left = entry(2, 2, "Harbor storm closes main port terminal tonight")
  const right = entry(3, 3, "Harbor storm closes main port terminal indefinitely")
  const orders = [
    [short, left, right],
    [short, right, left],
    [left, short, right],
    [left, right, short],
    [right, short, left],
    [right, left, short],
  ]
  for (const order of orders) {
    assert.deepEqual(
      groupHomeStories(order).map((group) => group.entries.map(({ id }) => id)),
      [[1, 2]],
    )
  }
})
