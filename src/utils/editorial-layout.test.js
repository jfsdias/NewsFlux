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
  getUrlSizeHint,
} from "./editorial-layout.js"
import golden from "./fixtures/prominence-golden-v1.json" with { type: "json" }
import { notNewsVerdict } from "./not-news/verdict.js"
import { PROMINENCE_WEIGHTS, scoreProminence } from "./prominence/score.js"
import { buildCrossFeedIndex, crossFeedFacts } from "./prominence/title-match.js"

const ranked = (...ids) => new Map(ids.map((id, i) => [id, { score: ids.length - i, gate: null }]))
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
  // An unsized primary image is trusted with a lead; an unsized image of another kind is not.
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", kind: "content-image" }] }),
    "strong",
  )
  assert.equal(
    getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg", kind: "video-poster" }] }),
    "thumb",
  )
  assert.equal(getEditorialImageClass({ coverCardCandidates: [{ src: "x.jpg" }] }), "thumb")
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

test("narrow: only scored entries can be promoted", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 6 }, (_, index) => entry(index + 2, { image: "thumb" })),
    entry(8, { image: "strong" }),
    entry(9),
  ]
  const result = assignEditorialLayout(entries, { prominence: ranked(1, 8), width: "narrow" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "row:6",
    "row:7",
    "medium:8",
    "row:9",
  ])
  assert.equal(result.rows[2].image, "thumb")
  assert.equal(result.rows.at(-1).image, "none")
})

test("a section's lead is its first unread entry, when it has the only score", () => {
  // Read entries before it stay briefs; the first unread one leads.
  const entries = [
    entry(1, { status: "read" }),
    entry(2, { status: "read" }),
    entry(3, { status: "read" }),
    entry(4, { image: "strong" }),
    entry(5, { image: "strong" }),
  ]
  for (const width of ["narrow", "wide"]) {
    assert.deepEqual(shape(assignEditorialLayout(entries, { width, prominence: ranked(4) })), [
      "section:2026-12-07",
      "brief:1",
      "brief:2",
      "brief:3",
      "lead:4",
      "row:5",
    ])
  }
  // A section with only read entries has no lead.
  assert.deepEqual(shape(assignEditorialLayout([entry(1, { status: "read" })])), [
    "section:2026-12-07",
    "brief:1",
  ])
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
    { prominence: ranked(1, 2, 3), width: "narrow" },
  )
  assert.deepEqual(shape(result), ["section:2026-12-07", "brief:1", "lead:2", "brief:3"])
})

test("day sections reset the lead and prevent pairing across days", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 4 }, (_, index) => entry(index + 2)),
    entry(6, { image: "strong" }),
    entry(7, { image: "strong", offset: 1 }),
    entry(8, { offset: 1 }),
  ]
  const result = assignEditorialLayout(entries, { prominence: ranked(1, 6, 7), width: "wide" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "medium:6",
    "section:2026-12-06",
    "lead:7",
    "row:8",
  ])
})

test("wide: read entries cannot complete a pair", () => {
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
  const result = assignEditorialLayout(entries, { prominence: ranked(1, 6, 7), width: "wide" })
  assert.deepEqual(shape(result), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
    "row:3",
    "row:4",
    "row:5",
    "medium:6",
    "brief:7",
    "row:8",
  ])
  assert.equal(getEditorialModule(result, 7), "brief")
  assert.equal(result.rowIndexByEntryId.get(6), 6)
  assert.equal(result.rowIndexByEntryId.get(7), 7)
  assert.equal(result.rowIndexByEntryId.get(8), 8)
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

test("a trailing medium stays sealed on append", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2),
    entry(3),
    entry(4),
    entry(5),
    entry(6, { image: "strong" }),
  ]
  const firstPage = assignEditorialLayout(entries, { prominence: ranked(1, 6), width: "wide" })
  assert.deepEqual(shape(firstPage).at(-1), "medium:6")
  const nextPage = assignEditorialLayout([...entries, entry(7)], {
    width: "wide",
    previous: firstPage,
  })
  assert.deepEqual(shape(nextPage).at(-1), "row:7")
  assert.deepEqual(shape(nextPage).slice(0, -1), shape(firstPage))
})

test("frozen scope: marking read or removing an entry does not reshuffle the others", () => {
  const entries = [
    entry(1, { image: "strong" }),
    entry(2, { image: "thumb" }),
    entry(3),
    entry(4, { image: "strong" }),
    entry(5),
  ]
  const first = assignEditorialLayout(entries, { prominence: ranked(1), width: "narrow" })
  const markedRead = entries.map((item) => ({ ...item, status: "read" }))
  const afterRead = assignEditorialLayout(markedRead, {
    prominence: ranked(1),
    width: "narrow",
    previous: first,
  })
  assert.deepEqual(shape(afterRead), shape(first))
  assert.equal(afterRead.rows[1].entry.status, "read")

  const afterMute = assignEditorialLayout(
    entries.filter(({ id }) => id !== 1),
    { prominence: ranked(1), width: "narrow", previous: first },
  )
  assert.deepEqual(shape(afterMute), ["section:2026-12-07", "row:2", "row:3", "row:4", "row:5"])

  // Restored, it is what it was, whatever would be chosen now.
  const restored = assignEditorialLayout(entries, {
    prominence: ranked(4),
    width: "narrow",
    previous: afterMute,
  })
  assert.deepEqual(shape(restored), shape(first))

  // A fresh scope (no previous) reassigns from the current state.
  assert.deepEqual(
    shape(assignEditorialLayout(markedRead, { prominence: ranked(1), width: "narrow" })),
    ["section:2026-12-07", "brief:1", "brief:2", "brief:3", "brief:4", "brief:5"],
  )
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
  const first = assignEditorialLayout(entries, { prominence: ranked(1, 6, 7), width: "wide" })
  assert.ok(shape(first).includes("pair:6+7"))

  const withoutPartner = assignEditorialLayout(
    entries.filter(({ id }) => id !== 7),
    { prominence: ranked(1, 6, 7), width: "wide", previous: first },
  )
  assert.deepEqual(shape(withoutPartner).slice(-2), ["pair:6!", "row:8"])

  const withoutOpener = assignEditorialLayout(
    entries.filter(({ id }) => id !== 6),
    { prominence: ranked(1, 6, 7), width: "wide", previous: first },
  )
  assert.deepEqual(shape(withoutOpener).slice(-2), ["pair:7!", "row:8"])
})

test("a previous result for another width or date field is ignored", () => {
  const entries = [
    entry(1, { image: "strong" }),
    ...Array.from({ length: 8 }, (_, i) => entry(i + 2)),
  ]
  const narrow = assignEditorialLayout(entries, { prominence: ranked(1), width: "narrow" })
  const wide = assignEditorialLayout(entries, {
    prominence: ranked(1),
    width: "wide",
    previous: narrow,
  })
  assert.equal(wide.width, "wide")
  assert.deepEqual(
    shape(wide),
    shape(assignEditorialLayout(entries, { prominence: ranked(1), width: "wide" })),
  )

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
  const result = assignEditorialLayout([
    entry(1, { image: "strong" }),
    null,
    { status: "unread" },
    entry(1, { image: "strong" }),
  ])
  assert.deepEqual(shape(result), ["section:2026-12-07", "row:1"])
  assert.equal(getEditorialModule(result, 99), null)
})

test("rules are frozen and tunable through the options", () => {
  assert.ok(Object.isFrozen(EDITORIAL_RULES))
  const rules = { ...EDITORIAL_RULES, blockSize: 2 }
  const result = assignEditorialLayout(
    [entry(1, { image: "strong" }), entry(2), entry(3, { image: "strong" })],
    { width: "narrow", rules, prominence: ranked(1, 3) },
  )
  assert.deepEqual(shape(result), ["section:2026-12-07", "lead:1", "row:2", "lead:3"])
})

test("a layout session freezes decisions within a scope and starts over on a new one", () => {
  const assign = createEditorialLayoutSession()
  const entries = [entry(1, { image: "strong" }), entry(2)]
  assert.deepEqual(shape(assign(entries, { scopeKey: "a", prominence: ranked(1) })), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
  ])
  const read = entries.map((item) => ({ ...item, status: "read" }))
  assert.deepEqual(shape(assign(read, { scopeKey: "a", prominence: ranked(1) })), [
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

// Candidate shapes as extractImageCandidates (entry-presentation.js) builds them for a typical
// WordPress feed: the first content <img> often has no width/height attributes, Miniflux turns
// media:content into an enclosure without dimensions, an <img> may carry the small "medium" size
// attributes while its srcset reaches the full size, and image CDNs put the size in the URL.
const WORDPRESS_CANDIDATES = {
  unsizedContentImage: {
    kind: "content-image",
    src: "https://example.com/wp-content/uploads/2026/12/photo.jpg",
    width: null,
    height: null,
    resolutionHint: null,
    reason: "content-image,descriptive-alt,early-content-position",
  },
  unsizedEnclosure: {
    kind: "image-enclosure",
    src: "https://example.com/wp-content/uploads/2026/12/photo.jpg",
    width: null,
    height: null,
    resolutionHint: null,
    reason: "image-enclosure",
  },
  mediumSizeWithSrcset: {
    kind: "content-image",
    src: "https://example.com/wp-content/uploads/2026/12/photo-300x169.jpg",
    width: 300,
    height: 169,
    resolutionHint: 1200,
    reason: "content-image,high-resolution,editorial-aspect-ratio",
  },
  sizedByFilename: {
    kind: "content-image",
    src: "https://example.com/wp-content/uploads/2026/12/photo-1200x675.jpg",
    width: null,
    height: null,
    resolutionHint: null,
  },
  sizedByCdnQuery: {
    kind: "content-image",
    src: "https://cdn.example.com/example.com/wp-content/uploads/photo.jpg?resize=1200%2C675&ssl=1",
    width: null,
    height: null,
    resolutionHint: null,
  },
}

test("WordPress-like covers without explicit dimensions are strong", () => {
  for (const [name, candidate] of Object.entries(WORDPRESS_CANDIDATES)) {
    assert.equal(
      getEditorialImageClass({ coverCardCandidates: [candidate] }),
      "strong",
      `${name} should be strong`,
    )
  }
})

test("URL size hints: WordPress filename suffix and CDN query parameters", () => {
  assert.deepEqual(getUrlSizeHint("https://example.com/uploads/photo-1200x675.jpg"), {
    width: 1200,
    height: 675,
  })
  assert.deepEqual(getUrlSizeHint("https://example.com/photo.jpg?resize=1200%2C675&ssl=1"), {
    width: 1200,
    height: 675,
  })
  assert.deepEqual(getUrlSizeHint("https://example.com/photo.jpg?fit=800,450"), {
    width: 800,
    height: 450,
  })
  assert.deepEqual(getUrlSizeHint("https://example.com/photo.jpg?w=1024"), {
    width: 1024,
    height: null,
  })
  assert.deepEqual(getUrlSizeHint("https://example.com/photo.jpg?width=640&height=360"), {
    width: 640,
    height: 360,
  })
  // Query parameters win over the filename (the CDN serves the resized copy).
  assert.deepEqual(getUrlSizeHint("https://example.com/photo-1200x675.jpg?w=150"), {
    width: 150,
    height: null,
  })
  assert.equal(getUrlSizeHint("https://example.com/photo.jpg"), null)
  assert.equal(getUrlSizeHint("https://example.com/photo.jpg?w=100%25"), null)
  assert.equal(getUrlSizeHint("/relative/photo-640x360.png").width, 640)
  assert.equal(getUrlSizeHint(""), null)
  assert.equal(getUrlSizeHint(null), null)
})

const classifyContentImage = (src, extra = {}) =>
  getEditorialImageClass({ coverCardCandidates: [{ kind: "content-image", src, ...extra }] })

test("URL size hints decide size and aspect when the markup has none", () => {
  assert.equal(classifyContentImage("https://example.com/photo-1200x675.jpg"), "strong")
  // Small or square WordPress copies stay thumbnails.
  assert.equal(classifyContentImage("https://example.com/photo-150x150.jpg"), "thumb")
  assert.equal(classifyContentImage("https://example.com/photo-300x169.jpg"), "thumb")
  assert.equal(classifyContentImage("https://example.com/photo-1200x1200.jpg"), "thumb")
  assert.equal(classifyContentImage("https://example.com/photo.jpg?resize=1200%2C675"), "strong")
  assert.equal(classifyContentImage("https://example.com/photo.jpg?w=1200"), "strong")
  // A small explicit width is a sign the image is small.
  assert.equal(classifyContentImage("https://example.com/photo.jpg?w=200"), "thumb")
  // A srcset width beyond the URL size counts (largest known width).
  assert.equal(
    classifyContentImage("https://example.com/photo-300x169.jpg", { resolutionHint: 1024 }),
    "strong",
  )
  // Markup dimensions give the aspect even when the srcset gives the width.
  assert.equal(
    classifyContentImage("x.jpg", { width: 300, height: 300, resolutionHint: 1200 }),
    "thumb",
  )
})

test("unsized primary images with small signs stay thumbnails", () => {
  assert.equal(classifyContentImage("https://example.com/uploads/site-logo.png"), "thumb")
  assert.equal(classifyContentImage("https://example.com/images/core/emoji/1f600.png"), "thumb")
  assert.equal(classifyContentImage("https://example.com/avatar/abc.jpg"), "thumb")
  assert.equal(classifyContentImage("https://example.com/t/pixel.png"), "thumb")
  assert.equal(classifyContentImage("https://example.com/uploads/animation.gif"), "thumb")
  assert.equal(
    classifyContentImage("https://example.com/uploads/photo.jpg", { alt: "Icon" }),
    "thumb",
  )
  // A small explicit width or height without the other side is a small sign too.
  assert.equal(
    classifyContentImage("https://example.com/uploads/photo.jpg", { width: 120 }),
    "thumb",
  )
  assert.equal(
    classifyContentImage("https://example.com/uploads/photo.jpg", { height: 90 }),
    "thumb",
  )
  assert.equal(
    getEditorialImageClass({
      coverCardCandidates: [{ kind: "image-enclosure", src: "https://example.com/a/photo.webp" }],
    }),
    "strong",
  )
})

test("unscored text stays a row and a later block can lead", () => {
  const entries = [
    entry(1, { image: "thumb" }),
    entry(2),
    entry(3, { image: "strong" }),
    ...Array.from({ length: 6 }, (_, index) => entry(index + 4)),
    entry(10, { image: "strong" }),
    entry(11),
  ]
  const narrow = assignEditorialLayout(entries, { prominence: ranked(3, 10), width: "narrow" })
  assert.deepEqual(shape(narrow), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "lead:3",
    "row:4",
    "row:5",
    "row:6",
    "row:7",
    "row:8",
    "row:9",
    "lead:10",
    "row:11",
  ])
  assert.equal(narrow.rows[3].image, "strong")
  assert.equal(getEditorialModule(narrow, 1), "row")
  assert.equal(getEditorialModule(narrow, 3), "lead")

  const wide = assignEditorialLayout(entries, { prominence: ranked(3, 10), width: "wide" })
  assert.deepEqual(shape(wide).slice(0, 5), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "lead:3",
    "row:4",
  ])
  assert.equal(shape(wide).at(-1), "row:11")
})

test("unscored entries stay rows and scored sections pick their own leads", () => {
  assert.deepEqual(
    shape(assignEditorialLayout([entry(1), entry(2, { image: "thumb" }), entry(3)])),
    ["section:2026-12-07", "row:1", "row:2", "row:3"],
  )
  assert.deepEqual(
    shape(
      assignEditorialLayout(
        [
          entry(1),
          entry(2, { image: "strong" }),
          entry(3, { offset: 1 }),
          entry(4, { offset: 1, image: "strong" }),
        ],
        { prominence: ranked(2, 4) },
      ),
    ),
    ["section:2026-12-07", "row:1", "lead:2", "section:2026-12-06", "row:3", "lead:4"],
  )
})

test("leads stay prefix-stable and frozen", () => {
  const session = createEditorialLayoutSession()
  const before = session([entry(1), entry(2)], { scopeKey: "all", prominence: ranked(4) })
  assert.deepEqual(shape(before), ["section:2026-12-07", "row:1", "row:2"])

  // The next page never changes earlier modules; a later strong image becomes the lead.
  const paged = session([entry(1), entry(2), entry(3), entry(4, { image: "strong" })], {
    scopeKey: "all",
    prominence: ranked(4),
  })
  assert.deepEqual(shape(paged), ["section:2026-12-07", "row:1", "row:2", "row:3", "lead:4"])

  // Marking the lead read or removing earlier rows (mute) does not make a new lead.
  const read = session(
    [entry(1), entry(2), entry(3), entry(4, { image: "strong", status: "read" })],
    { scopeKey: "all", prominence: ranked(4) },
  )
  assert.deepEqual(shape(read), ["section:2026-12-07", "row:1", "row:2", "row:3", "lead:4"])
  const muted = session([entry(2), entry(3), entry(4, { image: "strong" })], {
    scopeKey: "all",
    prominence: ranked(4),
  })
  assert.deepEqual(shape(muted), ["section:2026-12-07", "row:2", "row:3", "lead:4"])
})

test("a lead can appear anywhere in the block", () => {
  assert.equal(EDITORIAL_RULES.blockSize, 8)
  const plain = (count) => Array.from({ length: count }, (_, index) => entry(index + 1))

  // The 4th entry still qualifies.
  const fourth = [...plain(3), entry(4, { image: "strong" })]
  assert.deepEqual(shape(assignEditorialLayout(fourth, { prominence: ranked(4) })), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "row:3",
    "lead:4",
  ])

  // Both widths promote the same fifth entry.
  const fifth = [...plain(4), entry(5, { image: "strong" }), entry(6, { image: "strong" })]
  assert.deepEqual(
    shape(assignEditorialLayout(fifth, { prominence: ranked(5, 6), width: "narrow" })),
    ["section:2026-12-07", "row:1", "row:2", "row:3", "row:4", "lead:5", "medium:6"],
  )
  assert.deepEqual(
    shape(assignEditorialLayout(fifth, { prominence: ranked(5, 6), width: "wide" })),
    ["section:2026-12-07", "row:1", "row:2", "row:3", "row:4", "lead:5", "medium:6"],
  )

  // Read entries are ineligible.
  const readFirst = [
    entry(1, { status: "read" }),
    entry(2, { status: "read" }),
    entry(3, { status: "read" }),
    entry(4, { status: "read" }),
    entry(5, { image: "strong" }),
  ]
  assert.deepEqual(shape(assignEditorialLayout(readFirst, { prominence: ranked(5) })), [
    "section:2026-12-07",
    "brief:1",
    "brief:2",
    "brief:3",
    "brief:4",
    "lead:5",
  ])

  // Each section counts from its own start.
  const twoDays = [...plain(6), entry(7, { offset: 1 }), entry(8, { offset: 1, image: "strong" })]
  assert.deepEqual(shape(assignEditorialLayout(twoDays, { prominence: ranked(8) })).slice(-3), [
    "section:2026-12-06",
    "row:7",
    "lead:8",
  ])
})

// Stories of one publication day, the 5th the only one with a strong image, created that many days ago.
const fifthImageStories = (createdOffsets) =>
  createdOffsets.map((offset, index) => ({
    ...entry(index + 1, { image: index === 4 ? "strong" : "none" }),
    created_at: day(offset),
  }))

test("the active sort field determines block boundaries", () => {
  // Six stories of one publication day whose only strong image is the 5th: listed by created_at,
  // they stay one section as long as they were also created on one day, and the 5th is no lead.
  assert.deepEqual(
    shape(
      assignEditorialLayout(fifthImageStories([0, 0, 0, 0, 0, 0]), {
        prominence: ranked(1, 5),
        dateField: "created_at",
      }),
    ),
    ["section:2026-12-07", "lead:1", "row:2", "row:3", "row:4", "medium:5", "row:6"],
  )
  // Created across a day boundary, the 5th opens its own created_at section and is its first
  // story: it leads that section, although its published_at day is the first four's.
  assert.deepEqual(
    shape(
      assignEditorialLayout(fifthImageStories([0, 0, 0, 0, 1, 1]), {
        prominence: ranked(1, 5),
        dateField: "created_at",
      }),
    ),
    [
      "section:2026-12-07",
      "lead:1",
      "row:2",
      "row:3",
      "row:4",
      "section:2026-12-06",
      "lead:5",
      "row:6",
    ],
  )
  // Sorted by published_at, the same stories are one section and only the higher score leads.
  assert.equal(
    shape(
      assignEditorialLayout(fifthImageStories([0, 0, 0, 0, 1, 1]), {
        prominence: ranked(1, 5),
        dateField: "published_at",
      }),
    ).includes("lead:5"),
    false,
  )
})

test("sealing keeps the fold prefix-stable when pages are appended", () => {
  const session = createEditorialLayoutSession()
  const first = [entry(1), entry(2), entry(3), entry(4)]
  const before = shape(session(first, { scopeKey: "all", prominence: ranked(5) }))
  const after = shape(
    session([...first, entry(5, { image: "strong" }), entry(6)], {
      scopeKey: "all",
      prominence: ranked(5),
    }),
  )
  assert.deepEqual(after.slice(0, before.length), before)
  assert.equal(after.includes("lead:5"), true)
})

test("score order, gate, disqualification, ties and append", () => {
  const items = Array.from({ length: 16 }, (_, id) => entry(id))
  const prominence = new Map(
    [1, 5, 2, 9, 3, 4, 0, 6].map((score, id) => [id, { score, gate: null }]),
  )
  const first = assignEditorialLayout(items.slice(0, 8), { prominence, width: "wide" })
  assert.deepEqual(shape(first).slice(1), [
    "row:0",
    "medium:1",
    "row:2",
    "lead:3",
    "row:4",
    "row:5",
    "row:6",
    "medium:7",
  ])
  const next = assignEditorialLayout(
    items.map((e) => (e.id === 3 ? { ...e, status: "read" } : e)),
    { width: "wide", previous: first, prominence: ranked(10, 11, 12) },
  )
  assert.deepEqual([...next.decisions].slice(0, 8), [...first.decisions])
  assert.equal(getEditorialModule(next, 10), "lead")
  assert.equal(getEditorialModule(next, 11), "pair")
  for (const record of prominence.values()) {
    record.gate = 10
  }
  const gated = shape(assignEditorialLayout(items, { prominence }))
  assert.deepEqual(
    gated.filter((x) => x.startsWith("medium")),
    ["medium:3", "medium:7"],
  )
  assert.ok(!gated.some((x) => x.startsWith("lead")))
  prominence.get(3).disqualified = true
  assert.equal(getEditorialModule(assignEditorialLayout(items, { prominence }), 3), "row")
  for (const record of prominence.values()) {
    record.gate = null
    record.score = 1
  }
  assert.equal(getEditorialModule(assignEditorialLayout(items, { prominence }), 0), "lead")
})
test("golden pages use the real classifier and preserve text leads", () => {
  assert.ok(Object.isFrozen(PROMINENCE_WEIGHTS))
  assert.deepEqual(PROMINENCE_WEIGHTS, {
    coverage: 1,
    substance: 0.8,
    freshness: 0.6,
    affinity: 0.6,
    image: 0.3,
    read: -0.5,
    readElsewhere: -0.7,
  })
  const now = Date.parse(golden.now)
  const index = buildCrossFeedIndex(golden.window, now)
  const entries = []
  let previous
  for (const page of golden.pages) {
    const prominence = new Map()
    for (const id of page.ids) {
      const title = page.notNews.includes(id) ? golden.bait : golden.title
      const item = {
        ...entry(id, { image: page.strong.includes(id) ? "strong" : "none" }),
        published_at: golden.now,
        title,
        feed_id: 1,
      }
      entries.push(item)
      const notNews = notNewsVerdict(item) !== null
      assert.equal(notNews, page.notNews.includes(id))
      prominence.set(id, {
        ...scoreProminence(item, {
          now,
          stats: golden.stats,
          notNews,
          crossFeed: crossFeedFacts(item, index),
          imageClass: getEditorialImageClass(item),
        }),
        gate: null,
      })
    }
    previous = assignEditorialLayout(entries, { previous, prominence })
    assert.deepEqual(
      page.ids.filter((id) => getEditorialModule(previous, id) === "lead"),
      [page.lead],
    )
    assert.deepEqual(
      page.ids.filter((id) => getEditorialModule(previous, id) === "medium"),
      page.medium,
    )
  }
})

// --- owner marks never change the open page's layout --------------------------------------
// A mark/clear only shows/hides the badge; lead/medium selection is NOT recomputed for the page
// on screen (the mark takes effect at the next seal). Prominence records here carry the
// `disqualified` flag the owner mark flips.
const sealed = (disqualifiedIds, ...ids) =>
  new Map(
    ids.map((id, index) => [
      id,
      { score: ids.length - index, gate: null, disqualified: disqualifiedIds.includes(id) },
    ]),
  )

const withDisqualified = (prominence, id, disqualified) => {
  const next = new Map(prominence)
  next.set(id, { ...next.get(id), disqualified })
  return next
}

test("a mark change on the open page does not reassign anything", () => {
  const block1 = [entry(1), entry(2), entry(3), entry(4)]
  const block2 = [
    entry(5, { offset: 1 }),
    entry(6, { offset: 1 }),
    entry(7, { offset: 1 }),
    entry(8, { offset: 1 }),
  ]
  const entries = [...block1, ...block2]
  const prominence = sealed([], 1, 2, 3, 4, 5, 6, 7, 8)
  const session = createEditorialLayoutSession()
  const first = session(entries, { scopeKey: "mark-scope", width: "narrow", prominence })
  assert.ok(shape(first).includes("lead:1"))
  assert.ok(shape(first).includes("lead:5"))

  // The owner marks entry 5 not news (its `disqualified` flag flips): the layout of the open
  // page is untouched — same decision records, same rows.
  const marked = session(entries, {
    scopeKey: "mark-scope",
    width: "narrow",
    prominence: withDisqualified(prominence, 5, true),
  })
  assert.deepEqual([...marked.decisions], [...first.decisions], "decisions byte-identical")
  assert.deepEqual(shape(marked), shape(first), "rows unchanged: lead:5 stays the lead")

  // A late cross-feed window arriving afterwards is appended, and a mark/undo cycle still does
  // not touch the sealed entries.
  const late = [entry(9, { offset: 2 }), entry(10, { offset: 2 })]
  const all = [...entries, ...late]
  const withLate = session(all, { scopeKey: "mark-scope", width: "narrow", prominence })
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) {
    assert.equal(withLate.decisions.get(id), first.decisions.get(id))
  }
  const markedLate = session(all, {
    scopeKey: "mark-scope",
    width: "narrow",
    prominence: withDisqualified(prominence, 2, true),
  })
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) {
    assert.equal(markedLate.decisions.get(id), first.decisions.get(id), `entry ${id} untouched`)
  }
  const undone = session(all, { scopeKey: "mark-scope", width: "narrow", prominence })
  assert.deepEqual([...undone.decisions].slice(0, 8), [...first.decisions])
  assert.deepEqual(shape(undone).slice(0, 5), shape(first).slice(0, 5))
})
