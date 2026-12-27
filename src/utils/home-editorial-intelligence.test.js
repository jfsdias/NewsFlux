import assert from "node:assert/strict"
import { test } from "node:test"

// Node tests require the explicit extension.
import {
  buildBriefing,
  createStoryIndex,
  getEditorialTitle,
  groupHomeStories,
  projectFocus,
  projectStoryGroups,
  selectBriefing,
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
  const entries = [entry(1, 1, "Alpha one"), entry(2, 2, "Bravo two"), entry(3, 1, "Charlie three")]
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
    { ...entry(20, 8, "Wire report", hour(0)), url: "https://wire.example.com/a" },
    { ...entry(21, 8, "Wire report", hour(1)), url: "https://wire.example.com/a" },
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

test("digest and live-page headlines with no event are left out of Essentials", () => {
  const now = Date.parse("2026-01-01T12:00:00Z")
  const hour = (h) => new Date(now - h * 3_600_000).toISOString()
  const entries = [
    entry(1, 1, "Here's the latest.", hour(0.1)),
    entry(2, 2, "Harbor authority closes main port after storm", hour(2)),
    entry(3, 3, "The Morning", hour(0.2)),
    entry(4, 4, "Ao vivo", hour(0.3)),
    entry(5, 5, "Senate passes harbor funding bill", hour(3)),
  ]
  const briefing = buildBriefing(entries, { now })
  assert.deepEqual(
    briefing.entries.map((item) => item.id),
    [2, 5],
  )
  // They still count as loaded and recent; only the ranking skips them.
  assert.equal(briefing.recentCount, 5)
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
    { ...entry(1, 1, "Early report"), feed: { category: { id: 1 } } },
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
  const left = entry(2, 2, "Harbor storm closes main port terminal in Easton")
  const right = entry(3, 3, "Harbor storm closes main port terminal in Riverland")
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

const at = (hour) => `2026-01-01T${String(hour).padStart(2, "0")}:00:00Z`

test("later entries join the snapshot's stories without regrouping them, and mutes only hide", () => {
  const first = entry(1, 1, "Kessel council approves new harbor budget", at(8))
  const lone = entry(2, 2, "Orbit unveils its first foldable phone", at(9))
  const other = entry(3, 3, "Storm warning issued for Northport coast", at(10))
  const snapshot = [first, lone, other]
  const index = createStoryIndex(snapshot)
  assert.deepEqual(projectStoryGroups(index, snapshot), [])
  const later = [
    entry(4, 4, "Harbor budget approved by Kessel council", at(11)),
    entry(5, 5, "Orbit's first foldable phone is here", at(7)),
  ]
  const groups = projectStoryGroups(index, [...snapshot, ...later])
  assert.deepEqual(
    groups.map((group) => group.entries.map(({ id }) => id)),
    [
      [1, 4],
      [2, 5],
    ],
  )
  // The snapshot's index is unchanged, and the same ids give the same groups, read or not.
  assert.deepEqual(projectStoryGroups(index, snapshot), [])
  const read = [...snapshot, ...later].map((item) => ({ ...item, status: "read" }))
  assert.equal(projectStoryGroups(index, read.toReversed()), groups)
  // A muted member leaves its story; a story left with one entry is no group.
  assert.deepEqual(
    projectStoryGroups(index, [first, lone, other, later[0]]).map((group) =>
      group.entries.map(({ id }) => id),
    ),
    [[1, 4]],
  )
})

test("with Group stories off only copies of one article are grouped", () => {
  const url = "https://example.com/wire"
  const entries = [
    { ...entry(1, 1, "Major climate agreement reaches global summit"), url },
    { ...entry(2, 2, "Global summit reaches major climate agreement today"), url: "x" },
    { ...entry(3, 3, "Wire copy"), url },
  ]
  const off = createStoryIndex(entries, { duplicateOption: "url", headlines: false })
  assert.deepEqual(projectStoryGroups(off, entries), [
    { entries: [entries[0], entries[2]], reason: "duplicate" },
  ])
  assert.deepEqual(projectStoryGroups(createStoryIndex(entries, { headlines: false }), entries), [])
})

const sample = [1, 2, 3, 4, 5, 6].map((id) => entry(id, id, "New ferry route opens"))
const snapshotTime = Date.parse(sample[0].published_at)
const selectWithWeights = (weights, homeQuietSourceDiversity = false) =>
  selectBriefing(true, sample, {
    now: snapshotTime,
    learnedAffinity: new Map(weights),
    homeQuietSourceDiversity,
  })

test("learned reasons include an entry that moved up and one outside the original five", () => {
  const result = selectWithWeights([
    ["3", 1],
    ["6", 0.5],
  ])
  assert.deepEqual(
    result.entries.map(({ id }) => id),
    [3, 6, 1, 2, 4],
  )
  assert.deepEqual(result.lifted, new Set([3, 6]))
})

test("a positive weight without a move does not explain a card", () => {
  assert.deepEqual(selectWithWeights([["1", 1]]).lifted, new Set())
})

test("a negative weight cannot explain a rise caused by a larger penalty elsewhere", () => {
  const result = selectWithWeights([
    ["1", -1],
    ["2", -0.9],
    ["3", -0.8],
    ["4", -0.7],
    ["5", -0.1],
    ["6", 1],
  ])
  assert.equal(result.entries[1].id, 5)
  assert.deepEqual(result.lifted, new Set([6]))
  assert.deepEqual(
    selectWithWeights([["1", -1]]),
    buildBriefing(sample, {
      now: snapshotTime,
      learnedAffinity: new Map([["1", -1]]),
    }),
  )
})

test("empty and absent learning preserve the whole briefing with or without balancing", () => {
  for (const homeQuietSourceDiversity of [true, false]) {
    const options = { now: snapshotTime, homeQuietSourceDiversity }
    for (const learnedAffinity of [null, new Map()]) {
      assert.deepEqual(
        selectBriefing(true, sample, { ...options, learnedAffinity }),
        buildBriefing(sample, options),
      )
    }
  }
})

test("a lifted card keeps its balancing reason", () => {
  const result = selectWithWeights([["6", 1]], true)
  assert.deepEqual(result.lifted, new Set([6]))
  assert.equal(result.reasons.get(6), "balance_one")
})
