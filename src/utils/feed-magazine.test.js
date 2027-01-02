/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import test from "node:test"

import {
  composeMagazine,
  createMagazineSession,
  getCoverKey,
  MAGAZINE_RULES,
  paginateMagazine,
} from "./feed-magazine.js"

const LARGE = { coverWidth: 1200, coverHeight: 800, coverSource: "https://x.test/l.jpg" }
const SMALL = { coverWidth: 120, coverHeight: 80, coverSource: "https://x.test/s.jpg" }

const row = (id, type = "row", photo = LARGE, title = `Story ${id}`) => ({
  type,
  key: `entry-${id}`,
  entry: { id, title, ...photo },
})
const day = (dayKey) => ({ type: "section", key: `section-${dayKey}`, dayKey })
const shapes = ({ blocks }) =>
  blocks.map(({ cells, type }) => (cells ? [type, ...cells.map(({ entry }) => entry.id)] : [type]))
const idsOf = (items) =>
  items
    .flatMap((item) => item.columns?.flat() ?? [item])
    .flatMap(({ cells }) => cells ?? [])
    .map(({ entry }) => entry.id)

test("the first story with a large photo opens the list; the others pair up, then one goes wide", () => {
  const rows = [day("d1"), row(1, "lead"), row(2), row(3), row(4), row(5), row(6), row(7), row(8)]
  const magazine = composeMagazine(rows, { cover: true })
  assert.equal(magazine.blocks[0].dayKey, "d1")
  assert.deepEqual(shapes(magazine), [
    ["cover", 1],
    ["pair", 2, 3],
    ["pair", 4, 5],
    ["wide", 6],
    ["pair", 7, 8],
  ])
})

test("only the very first story can be the cover, and only with a large photo", () => {
  const rows = [row(1, "row", SMALL), row(2, "lead")]
  assert.deepEqual(shapes(composeMagazine(rows, { cover: true })), [
    ["inset", 1],
    ["poster", 2],
  ])
  assert.deepEqual(shapes(composeMagazine([row(1, "brief"), row(2)], { cover: true })), [
    ["brief", 1],
    ["wide", 2],
  ])
})

test("a story without a photo is text, a small photo stands beside it", () => {
  const rows = [row(1, "lead", {}), row(2, "row", {}), row(3, "medium", SMALL)]
  const { blocks } = composeMagazine(rows, { cover: true })
  assert.deepEqual(shapes({ blocks }), [
    ["text", 1],
    ["text", 2],
    ["inset", 3],
  ])
  assert.deepEqual(
    blocks.map(({ cells }) => cells[0].featured),
    [true, false, true],
  )
})

test("stories pair only with one of the same standing, and across no day", () => {
  assert.deepEqual(shapes(composeMagazine([row(1, "medium"), row(2), row(3)])), [
    ["wide", 1],
    ["pair", 2, 3],
  ])
  const featured = [1, 2, 3, 4, 5].map((id) => row(id, "medium"))
  assert.deepEqual(shapes(composeMagazine(featured)), [
    ["pair", 1, 2],
    ["wide", 3],
    ["pair", 4, 5],
  ])
  assert.deepEqual(shapes(composeMagazine([row(1), day("d2"), row(2)])), [
    ["wide", 1],
    ["section"],
    ["wide", 2],
  ])
})

test("a long headline, or a column too narrow for two, takes the whole width", () => {
  const long = "a".repeat(MAGAZINE_RULES.tileTitleMaxLength + 1)
  assert.deepEqual(shapes(composeMagazine([row(1), row(2, "row", LARGE, long), row(3)])), [
    ["wide", 1],
    ["wide", 2],
    ["wide", 3],
  ])
  assert.deepEqual(shapes(composeMagazine([row(1), row(2)], { tiles: false })), [
    ["wide", 1],
    ["wide", 2],
  ])
})

test("what is on screen keeps its shape when stories leave or arrive", () => {
  const rows = [row(1, "lead"), row(2), row(3), row(4), row(5)]
  const first = composeMagazine(rows, { cover: true })
  const more = composeMagazine([...rows, row(6), row(7)], {
    cover: true,
    previous: first.decisions,
  })
  assert.deepEqual(shapes(more).slice(0, 3), shapes(first).slice(0, 3))
  // The partner of 2 is gone: it fills the row. 4 and 5 stay together.
  const less = composeMagazine([rows[0], rows[1], rows[3], rows[4]], {
    cover: true,
    previous: first.decisions,
  })
  assert.deepEqual(shapes(less), [
    ["cover", 1],
    ["wide", 2],
    ["pair", 4, 5],
  ])
  // No other story is promoted to the cover's place.
  const gone = composeMagazine(rows.slice(1), { cover: true, previous: first.decisions })
  assert.deepEqual(shapes(gone)[0], ["pair", 2, 3])
})

test("a cover that is no longer first becomes an ordinary large story", () => {
  const first = composeMagazine([row(1, "lead"), row(2, "row", {})], { cover: true })
  const later = composeMagazine([row(9, "row", {}), row(1, "lead"), row(2, "row", {})], {
    cover: true,
    previous: first.decisions,
  })
  assert.deepEqual(shapes(later), [
    ["text", 9],
    ["poster", 1],
    ["text", 2],
  ])
})

test("pages keep the order of the list, down the left column and then the right one", () => {
  const rows = [day("d1"), row(1, "lead")]
  for (let id = 2; id <= 30; id += 1) {
    rows.push(row(id, id % 7 ? "row" : "medium", id % 5 ? LARGE : {}))
  }
  const { blocks } = composeMagazine(rows, { cover: true })
  const { items } = paginateMagazine(blocks)
  assert.deepEqual(
    idsOf(items),
    rows.filter(({ entry }) => entry).map(({ entry }) => entry.id),
  )
  assert.ok(items.length > 1)
  assert.ok(items.every(({ columns }) => columns.length === 2))
  assert.equal(items[0].cover, true)
  assert.ok(items.slice(1).every(({ cover }) => !cover))
  assert.equal(new Set(items.map(({ key }) => key)).size, items.length)
})

test("a day's name never ends a column", () => {
  const rows = [row(1, "lead"), row(2), row(3), day("d2"), row(4), row(5), day("d3"), row(6)]
  const { items } = paginateMagazine(composeMagazine(rows).blocks)
  for (const { columns } of items) {
    for (const column of columns) {
      assert.notEqual(column.at(-1).type, "section")
    }
  }
})

test("a longer list adds pages and leaves the ones on screen alone", () => {
  const session = createMagazineSession()
  const rows = Array.from({ length: 12 }, (_, index) => row(index + 1, index ? "row" : "lead"))
  const options = { columns: 2, cover: true, scopeKey: "feed-1", tiles: true }
  const before = session(rows, options).items
  const longer = [...rows, row(13), row(14), row(15)]
  const after = session(longer, options).items
  assert.deepEqual(after.slice(0, before.length), before)
  assert.deepEqual(
    idsOf(after),
    longer.map(({ entry }) => entry.id),
  )
})

test("opening the phone lays the same stories out in columns; the index finds each one", () => {
  const session = createMagazineSession()
  const rows = [day("d1"), row(1, "lead"), row(2), row(3), row(4, "row", {})]
  const closed = session(rows, { columns: 1, cover: true, scopeKey: "a", tiles: true })
  assert.equal(getCoverKey(closed.items), "story-1")
  assert.deepEqual(
    [...closed.indexByEntryId],
    [
      [1, 0],
      [2, 1],
      [3, 1],
      [4, 2],
    ],
  )
  const open = session(rows, { columns: 2, cover: true, scopeKey: "a", tiles: true })
  assert.equal(getCoverKey(open.items), open.items[0].key)
  assert.deepEqual([...open.indexByEntryId.values()], [0, 0, 0, 0])
  assert.equal(getCoverKey(session([row(5, "row", {})], { scopeKey: "b" }).items), null)
})

const paged = (session, rows, tiles = true, folded = null) =>
  session(rows, { columns: 2, cover: true, folded, scopeKey: "feed-1", tiles }).items
const many = (count) =>
  Array.from({ length: count }, (_, index) => row(index + 1, index ? "row" : "lead"))

test("pages keep the order when stories leave, come back or open among the others", () => {
  // A small generator with a fixed seed: the same lists on every run.
  let seed = 7
  const random = (limit) => {
    seed = (seed * 48_271) % 2_147_483_647
    return seed % limit
  }
  for (let round = 0; round < 300; round += 1) {
    const session = createMagazineSession()
    const phone = createMagazineSession()
    const all = many(8 + random(40))
    for (let step = 0; step < 4; step += 1) {
      const chance = random(4)
      const rows = all.filter(() => random(4) >= chance)
      // Some of those that left, the app itself folded.
      const gone = all.filter((one) => !rows.includes(one) && random(2) === 0)
      const items = paged(session, rows, true, new Set(gone.map(({ entry }) => entry.id)))
      const blockKeys = items.flatMap(({ columns }) => columns.flat()).map(({ key }) => key)
      assert.equal(new Set(blockKeys).size, blockKeys.length)
      const narrow = phone(rows, { cover: true, scopeKey: "feed-1", tiles: true }).items
      assert.equal(new Set(narrow.map(({ key }) => key)).size, narrow.length)
      assert.deepEqual(
        idsOf(items),
        rows.map(({ entry }) => entry.id),
      )
      assert.equal(new Set(items.map(({ key }) => key)).size, items.length)
      for (const { columns } of items) {
        const cells = columns.flat().reduce((sum, block) => sum + (block.cells ? 1 : 0), 0)
        assert.equal(columns.length, Math.min(2, cells))
      }
    }
  }
})

test("a story that comes back among the others joins their page; the rest stay where they were", () => {
  const session = createMagazineSession()
  const rows = many(30)
  const gone = rows.filter(({ entry }) => entry.id !== 3)
  const before = paged(session, gone)
  const after = paged(session, rows)
  assert.deepEqual(idsOf(after), idsOf(paged(createMagazineSession(), rows)))
  assert.deepEqual(after.slice(1), before.slice(1))
})

const sidesOf = ({ items }) =>
  items.map(({ columns }) =>
    columns.map((side) => side.map(({ cells }) => cells[0].entry.id).join(" ")),
  )

const makeBlock = (id, type) => ({ type, key: `story-${id}`, cells: [{ entry: { id } }] })

test("a page the app took repeated stories from is shared out again; one the reader thinned is not", () => {
  const copies = ["copy1", "copy2", "copy3"]
  const all = [
    makeBlock("brief", "brief"),
    makeBlock("first", "text"),
    ...copies.map((id) => makeBlock(id, "text")),
    makeBlock("kept", "text"),
    makeBlock("photo", "poster"),
    ...["a", "b", "c", "d"].map((id) => makeBlock(id, "poster")),
  ]
  const rest = all.filter(({ cells }) => !copies.includes(cells[0].entry.id))
  const before = paginateMagazine(all)
  assert.deepEqual(sidesOf(before), [
    ["brief first copy1 copy2 copy3", "kept photo"],
    ["a", "b"],
    ["c", "d"],
  ])
  const { places: previous } = before
  const folded = new Set([...copies, "never shown"])
  const after = paginateMagazine(rest, { folded, previous })
  // One photo cannot end both columns, so it takes the page after it; the last one is as it was.
  assert.deepEqual(sidesOf(after), [
    ["brief first kept photo", "a b"],
    ["c", "d"],
  ])
  assert.deepEqual(after.items.at(-1), before.items.at(-1))
  // Once: later layouts, with the same stories folded, keep the page as it is now.
  assert.deepEqual(paginateMagazine(rest, { folded, previous: after.places }), after)
  assert.deepEqual(sidesOf(paginateMagazine(rest, { previous }))[0], ["brief first", "kept photo"])
})

test("new stories on top: a few join the first page, many get pages of their own", () => {
  const rows = many(12)
  const session = createMagazineSession()
  const before = paged(session, rows)
  const few = paged(session, [row(90), ...rows])
  assert.equal(few.length, before.length)
  assert.equal(few[0].key, before[0].key)
  const fresh = Array.from({ length: 14 }, (_, index) => row(100 + index))
  const list = [...fresh, row(90), ...rows]
  const lots = paged(session, list)
  assert.deepEqual(
    idsOf(lots),
    list.map(({ entry }) => entry.id),
  )
  assert.ok(lots.length > few.length)
  assert.equal(lots.at(-1).key, few.at(-1).key)
})

test("a page and a pair keep their keys when their first story leaves", () => {
  const session = createMagazineSession()
  const rows = many(12)
  const before = paged(session, rows)
  const after = paged(session, rows.slice(1))
  assert.deepEqual(
    after.map(({ key }) => key),
    before.map(({ key }) => key),
  )
  const pair = composeMagazine([row(1), row(2)])
  const alone = composeMagazine([row(2)], { previous: pair.decisions })
  assert.deepEqual(shapes(alone), [["wide", 2]])
  assert.equal(alone.blocks[0].key, pair.blocks[0].key)
  assert.equal(alone.blocks[0].paired, true)
})

test("a story between two mates, or a first mate that returns, leaves every block its own key", () => {
  const pair = composeMagazine([row(1), row(2)])
  const opened = composeMagazine([row(1), row(9), row(2)], { previous: pair.decisions })
  assert.deepEqual(
    opened.blocks.map(({ key }) => key),
    ["story-1", "story-9", "story-2"],
  )
  const alone = composeMagazine([row(2)], { previous: pair.decisions })
  const back = composeMagazine([row(1), row(2)], { previous: alone.decisions })
  assert.deepEqual(
    back.blocks.map(({ key }) => key),
    ["story-1", "story-2"],
  )
})

test("the pages of a wide window are the same after a story was read beside the list", () => {
  const session = createMagazineSession()
  const rows = many(14)
  paged(session, rows)
  // Loaded later: pages of their own, which a fresh layout would divide otherwise.
  const longer = many(40)
  const before = paged(session, longer)
  assert.notDeepEqual(before, paged(createMagazineSession(), longer))
  for (const tiles of [true, false]) {
    session(longer, { cover: true, scopeKey: "feed-1", tiles })
    assert.deepEqual(paged(session, longer), before)
  }
  session(longer, { cover: true, scopeKey: "feed-2", tiles: true })
  assert.deepEqual(paged(session, longer), paged(createMagazineSession(), longer))
})
