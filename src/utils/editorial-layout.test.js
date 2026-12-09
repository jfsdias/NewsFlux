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
  // Entry 3 is read, so the window ends without any lead (not even a text-only one).
  const lateEntries = [
    entry(1),
    entry(2),
    entry(3, { status: "read" }),
    entry(4, { image: "strong" }),
  ]
  // Past the window the first strong image is still featured: a pair on wide, a lead on narrow.
  assert.deepEqual(shape(assignEditorialLayout(lateEntries, { width: "wide" })), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "brief:3",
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

test("a section without a strong image in its lead window gets a text-only lead", () => {
  const entries = [
    entry(1, { image: "thumb" }),
    entry(2),
    entry(3, { image: "thumb" }),
    entry(4, { image: "strong" }),
    entry(5),
  ]
  for (const width of ["narrow", "wide"]) {
    const result = assignEditorialLayout(entries, { width })
    // The last position of the window takes the lead; a lead resets the feature interval, so the
    // strong image right after it stays a row.
    assert.deepEqual(shape(result), [
      "section:2026-12-07",
      "row:1",
      "row:2",
      "lead:3",
      "row:4",
      "row:5",
    ])
    // The lead keeps its image class, so the row component renders it without an image frame.
    assert.equal(result.rows[3].image, "thumb")
    assert.equal(getEditorialModule(result, 3), "lead")
  }

  // A strong image inside the window still wins, even at the last position.
  assert.deepEqual(
    shape(assignEditorialLayout([entry(1), entry(2), entry(3, { image: "strong" })])),
    ["section:2026-12-07", "row:1", "row:2", "lead:3"],
  )
  // Shorter sections than the window never reach the text-only lead.
  assert.deepEqual(shape(assignEditorialLayout([entry(1), entry(2)])), [
    "section:2026-12-07",
    "row:1",
    "row:2",
  ])
  // Every section gets its own text-only lead.
  const twoDays = [entry(1), entry(2), entry(3), entry(4, { offset: 1 }), entry(5, { offset: 1 })]
  assert.deepEqual(shape(assignEditorialLayout([...twoDays, entry(6, { offset: 1 })])), [
    "section:2026-12-07",
    "row:1",
    "row:2",
    "lead:3",
    "section:2026-12-06",
    "row:4",
    "row:5",
    "lead:6",
  ])
  // The window size is a rule: with a window of one the first unread entry leads.
  const rules = { ...EDITORIAL_RULES, leadWindow: 1 }
  assert.deepEqual(shape(assignEditorialLayout([entry(1), entry(2)], { rules })), [
    "section:2026-12-07",
    "lead:1",
    "row:2",
  ])
})

test("text-only leads stay prefix-stable and frozen", () => {
  const firstPage = [entry(1), entry(2)]
  const session = createEditorialLayoutSession()
  const before = shape(session(firstPage, { scopeKey: "all" }))
  assert.deepEqual(before, ["section:2026-12-07", "row:1", "row:2"])

  // The next page completes the window: earlier rows keep their modules.
  const paged = session([...firstPage, entry(3), entry(4)], { scopeKey: "all" })
  assert.deepEqual(shape(paged), ["section:2026-12-07", "row:1", "row:2", "lead:3", "row:4"])

  // Removing an earlier entry (mute) does not move the lead or make a new one.
  const muted = session([entry(2), entry(3, { status: "read" }), entry(4)], { scopeKey: "all" })
  assert.deepEqual(shape(muted), ["section:2026-12-07", "row:2", "lead:3", "row:4"])
})
