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
