/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  assignEditorialLayout,
  createEditorialLayoutSession,
  EDITORIAL_RULES,
  getEditorialDayKey,
  getEditorialDayKind,
  getEditorialImageClass,
  getEditorialModule,
  getEditorialWidth,
} from "./editorial-layout.js"

const STRONG = [{ src: "https://example.com/a.jpg", width: 1200, height: 675 }]
const THUMB = [{ src: "https://example.com/t.jpg", width: 150, height: 150 }]

// Local noon keeps every entry on its intended calendar day in any time zone.
const day = (offset) => new Date(2026, 11, 7 - offset, 12, 0, 0).toISOString()

const entry = (id, { image = "none", status = "unread", offset = 0 } = {}) => ({
  id,
  status,
  published_at: day(offset),
  coverCardCandidates: image === "strong" ? STRONG : image === "thumb" ? THUMB : [],
})

const shape = (result) =>
  result.rows.map((row) =>
    row.type === "section"
      ? `section:${row.dayKey}`
      : row.type === "pair"
        ? `pair:${row.entries.map(({ id }) => id).join("+")}${row.closed ? "!" : ""}`
        : `${row.type}:${row.entry.id}`,
  )

test("image class: strong needs size and an editorial aspect, thumb otherwise, none without one", () => {
  assert.equal(getEditorialImageClass({ coverCardCandidates: STRONG }), "strong")
  assert.equal(getEditorialImageClass({ coverCardCandidates: THUMB }), "thumb")
  assert.equal(getEditorialImageClass({ coverCardCandidates: [] }), "none")
  assert.equal(getEditorialImageClass({}), "none")
  // Tall or extreme crops stay thumbnails.
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", width: 800, height: 1200 }] }),
    "thumb",
  )
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", width: 2000, height: 400 }] }),
    "thumb",
  )
  // Unknown size: a srcset hint, a figure or a feed-preferred image can carry a lead.
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", resolutionHint: 1024 }] }),
    "strong",
  )
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", kind: "figure-image" }] }),
    "strong",
  )
  assert.equal(
    getEditorialImageClass({
      coverCardCandidates: [{ src: "x.jpg", reason: "content-image,feed-specific-primary-image" }],
    }),
    "strong",
  )
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", kind: "content-image" }] }),
    "thumb",
  )
  // Falls back to the legacy cover fields.
  assert.equal(
    getEditorialImageClass({ coverSource: "x.jpg", coverWidth: 900, coverHeight: 500 }),
    "strong",
  )
})

test("day keys and day kinds use the local calendar", () => {
  const now = new Date(2026, 11, 7, 9, 0, 0)
  assert.equal(getEditorialDayKey(day(0)), "2026-12-07")
  assert.equal(getEditorialDayKey("not a date"), "undated")
  assert.equal(getEditorialDayKey(null), "undated")
  assert.equal(getEditorialDayKind("2026-12-07", now), "today")
  assert.equal(getEditorialDayKind("2026-12-06", now), "yesterday")
  assert.equal(getEditorialDayKind("2026-11-30", now), "date")
  assert.equal(getEditorialDayKind("undated", now), "undated")
})

test("width class follows the card-grid column count of the list pane", () => {
  assert.equal(getEditorialWidth(1), "narrow")
  assert.equal(getEditorialWidth(2), "wide")
  assert.equal(getEditorialWidth(3), "wide")
  assert.equal(getEditorialWidth(Number.NaN), "narrow")
})

test("narrow: a section opens with a lead, then rows, with a periodic lead feature", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 6 }, (_, index) => entry(index + 2, { image: "thumb" })),
    entry(8, { image: "strong" }),
    entry(9),
  ]
  const result = assignEditorialLayout(entries, { width: "narrow" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "row:6",
    "row:7",
    "lead:8",
    "row:9",
  ])
  assert.equal(result.rows[2].image, "thumb")
  assert.equal(result.rows.at(-1).image, "none")
})

test("the lead window only looks at the first entries of a section", () => {
  const lateEntries = [entry(1), entry(2), entry(3), entry(4, { image: "strong" })]
  // Past the window the first strong image is still featured: a pair on wide, a lead on narrow.
  assert.deepEqual(shape(assignEditorialLayout(lateEntries, { width: "wide" })), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "row:3",
    "pair:4",
  ])
  assert.deepEqual(shape(assignEditorialLayout(lateEntries, { width: "narrow" })).at(-1), "lead:4")

  const early = assignEditorialLayout([entry(1), entry(2, { image: "strong" })], {
    width: "narrow",
  })
  assert.deepEqual(shape(early), ["section:2026-12-07", "row:1", "lead:2"])
})

test("read entries are demoted to briefs and never lead", () => {
  const result = assignEditorialLayout(
    [
      entry(1, { image: "strong", status: "read" }),
      entry(2, { image: "strong" }),
      entry(3, {
        status: "read",
      }),
    ],
    { width: "narrow" },
  )
  assert.deepEqual(shape(result), ["section:2026-12-07", "brief:1", "lead:2", "brief:3"])
})

test("day sections reset the lead and close an open pair", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 4 }, (_, index) => entry(index + 2)),
    entry(6, { image: "strong" }),
    entry(7, { image: "strong", offset: 1 }),
    entry(8, { offset: 1 }),
  ]
  const result = assignEditorialLayout(entries, { width: "wide" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "pair:6!",
    "section:2026-12-06",
    "lead:7",
    "row:8",
  ])
})

test("wide: features open a pair that takes the next entry whatever its image or read state", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2),
    entry(3),
    entry(4),
    entry(5),
    entry(6, { image: "strong" }),
    entry(7, { status: "read" }),
    entry(8),
  ]
  const result = assignEditorialLayout(entries, { width: "wide" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "pair:6+7",
    "row:8",
  ])
  assert.equal(getEditorialModule(result, 7), "pair")
  assert.equal(result.rowIndexByEntryId.get(6), 6)
  assert.equal(result.rowIndexByEntryId.get(7), 6)
  assert.equal(result.rowIndexByEntryId.get(8), 7)
})

test("pagination never changes earlier modules (prefix stability)", () => {
  const all = Array.from({ length: 60 }, (_, index) =>
    entry(index + 1, {
      image: index % 3 === 0 ? "strong" : index % 3 === 1 ? "thumb" : "none",
      status: index % 5 === 4 ? "read" : "unread",
      offset: Math.floor(index / 25),
    }),
  )
  for (const width of ["narrow", "wide"]) {
    const firstPage = assignEditorialLayout(all.slice(0, 20), { width })
    const withoutPrevious = assignEditorialLayout(all, { width })
    const withPrevious = assignEditorialLayout(all, { width, previous: firstPage })
    for (const { id } of all.slice(0, 20)) {
      assert.deepEqual(withoutPrevious.decisions.get(id), firstPage.decisions.get(id), `${width}`)
      assert.deepEqual(withPrevious.decisions.get(id), firstPage.decisions.get(id), `${width}`)
    }
    assert.deepEqual(shape(withPrevious), shape(withoutPrevious))
  }
})

test("only the trailing pair may receive its second tile when the next page arrives", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2),
    entry(3),
    entry(4),
    entry(5),
    entry(6, { image: "strong" }),
  ]
  const firstPage = assignEditorialLayout(entries, { width: "wide" })
  assert.deepEqual(shape(firstPage).at(-1), "pair:6")
  const nextPage = assignEditorialLayout([...entries, entry(7)], {
    width: "wide",
    previous: firstPage,
  })
  assert.deepEqual(shape(nextPage).at(-1), "pair:6+7")
  assert.deepEqual(shape(nextPage).slice(0, -1), shape(firstPage).slice(0, -1))
})

test("frozen scope: marking read or removing an entry does not reshuffle the others", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2, { image: "thumb" }),
    entry(3),
    entry(4, { image: "strong" }),
    entry(5),
  ]
  const first = assignEditorialLayout(entries, { width: "narrow" })
  const markedRead = entries.map((item) => ({ ...item, status: "read" }))
  const afterRead = assignEditorialLayout(markedRead, { width: "narrow", previous: first })
  assert.deepEqual(shape(afterRead), shape(first))
  assert.equal(afterRead.rows[1].entry.status, "read")

  const afterMute = assignEditorialLayout(
    entries.filter(({ id }) => id !== 1),
    { width: "narrow", previous: first },
  )
  assert.deepEqual(shape(afterMute), ["section:2026-12-07", "row:2", "row:3", "row:4", "row:5"])

  // A fresh scope (no previous) reassigns from the current state.
  assert.deepEqual(shape(assignEditorialLayout(markedRead, { width: "narrow" })), [
    "section:2026-12-07",
    "brief:1",
    "brief:2",
    "brief:3",
    "brief:4",
    "brief:5",
  ])
})

test("a pair keeps its tiles alone when its partner or opener is removed", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2),
    entry(3),
    entry(4),
    entry(5),
    entry(6, { image: "strong" }),
    entry(7),
    entry(8),
  ]
  const first = assignEditorialLayout(entries, { width: "wide" })
  assert.ok(shape(first).includes("pair:6+7"))

  const withoutPartner = assignEditorialLayout(
    entries.filter(({ id }) => id !== 7),
    { width: "wide", previous: first },
  )
  assert.deepEqual(shape(withoutPartner).slice(-2), ["pair:6!", "row:8"])

  const withoutOpener = assignEditorialLayout(
    entries.filter(({ id }) => id !== 6),
    { width: "wide", previous: first },
  )
  assert.deepEqual(shape(withoutOpener).slice(-2), ["pair:7!", "row:8"])
})

test("a previous result for another width or date field is ignored", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 8 }, (_, i) => entry(i + 2)),
  ]
  const narrow = assignEditorialLayout(entries, { width: "narrow" })
  const wide = assignEditorialLayout(entries, { width: "wide", previous: narrow })
  assert.equal(wide.width, "wide")
  assert.deepEqual(shape(wide), shape(assignEditorialLayout(entries, { width: "wide" })))

  const byCreated = assignEditorialLayout(entries, { dateField: "created_at", previous: narrow })
  assert.equal(byCreated.dateField, "created_at")
})

test("sections use the active sort field and fall back to published_at", () => {
  const entries = [
    { ...entry(1), created_at: day(2) },
    { ...entry(2), created_at: day(2) },
    entry(3, { offset: 1 }),
  ]
  assert.deepEqual(
    shape(assignEditorialLayout(entries, { dateField: "created_at" })).filter((row) =>
      row.startsWith("section"),
    ),
    ["section:2026-12-05", "section:2026-12-06"],
  )
})

test("invalid input and repeated IDs are safe", () => {
  assert.deepEqual(assignEditorialLayout(null).rows, [])
  const result = assignEditorialLayout([entry(1), null, { status: "unread" }, entry(1)])
  assert.deepEqual(shape(result), ["section:2026-12-07", "row:1"])
  assert.equal(getEditorialModule(result, 99), null)
})

test("rules are frozen and tunable through the options", () => {
  assert.ok(Object.isFrozen(EDITORIAL_RULES))
  const rules = { ...EDITORIAL_RULES, featureInterval: { narrow: 1, wide: 1 } }
  const result = assignEditorialLayout(
    [entry(1, { image: "strong" }), entry(2), entry(3, { image: "strong" })],
    { width: "narrow", rules },
  )
  assert.deepEqual(shape(result), ["section:2026-12-07", "lead:1", "row:2", "lead:3"])
})

test("a layout session freezes decisions within a scope and starts over on a new one", () => {
  const assign = createEditorialLayoutSession()
  const entries = [entry(1, { image: "strong" }), entry(2)]
  assert.deepEqual(shape(assign(entries, { scopeKey: "a" })), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
  ])
  const read = entries.map((item) => ({ ...item, status: "read" }))
  assert.deepEqual(shape(assign(read, { scopeKey: "a" })), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
  ])
  assert.deepEqual(shape(assign(read, { scopeKey: "b" })), [
    "section:2026-12-07",
    "brief:1",
    "brief:2",
  ])
})
