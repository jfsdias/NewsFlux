import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import layOutFoldPages from "./fold-pages.js"

const row = (type, key, image = "strong") => ({ type, key, image })
const keysOf = ({ items }) =>
  items.map((spread) => spread.map((page) => page.map(({ key }) => key)))
const layOut = (...rows) => keysOf(layOutFoldPages(rows))

test("a lead has rows beside it until its height is filled", () => {
  assert.deepEqual(
    layOut(
      row("section", "today"),
      row("lead", 1),
      row("medium", 2),
      row("row", 3),
      row("row", 4),
      row("row", 5),
      row("row", 6),
    ),
    [[["today"]], [[1], [2, 3, 4]], [[5], [6]]],
  )
})

test("a row goes on the right page when it leaves the two pages closer in height", () => {
  assert.deepEqual(layOut(row("lead", 1), row("medium", 2), row("row", 3), row("medium", 4)), [
    [[1], [2, 3, 4]],
  ])
  assert.deepEqual(layOut(row("lead", 1), row("medium", 2), row("medium", 3), row("medium", 4)), [
    [[1], [2, 3]],
    [[4]],
  ])
})

test("rows of about the same height stand side by side, and briefs fill what is left", () => {
  assert.deepEqual(layOut(row("row", 1), row("row", 2), row("medium", 3), row("medium", 4)), [
    [[1], [2]],
    [[3], [4]],
  ])
  assert.deepEqual(layOut(row("medium", 1), row("brief", 2), row("brief", 3), row("brief", 4)), [
    [[1], [2, 3]],
    [[4]],
  ])
})

test("a lead after a short row goes under it, and the right page fills beside both", () => {
  assert.deepEqual(
    layOut(
      row("row", 1),
      row("lead", 2),
      row("medium", 3),
      row("medium", 4),
      row("medium", 5),
      row("row", 6),
    ),
    [
      [
        [1, 2],
        [3, 4, 5],
      ],
      [[6]],
    ],
  )
})

test("a lead after a short row stands beside it when nothing follows to fill the right page", () => {
  assert.deepEqual(layOut(row("row", 1), row("lead", 2)), [[[1], [2]]])
  assert.deepEqual(layOut(row("row", 1), row("lead", 2), row("section", "yesterday")), [
    [[1], [2]],
    [["yesterday"]],
  ])
})

test("a lead without a photo is not tall: one row beside it is enough", () => {
  assert.deepEqual(layOut(row("lead", 1, "none"), row("medium", 2), row("row", 3)), [
    [[1], [2]],
    [[3]],
  ])
})

test("a day label stands alone and what follows starts on the left page", () => {
  const { indices, items } = layOutFoldPages([
    row("section", "today"),
    row("row", 1),
    row("section", "yesterday"),
    row("row", 2),
    row("row", 3),
  ])
  assert.deepEqual(keysOf({ items }), [[["today"]], [[1]], [["yesterday"]], [[2], [3]]])
  assert.deepEqual(indices, [0, 1, 2, 3, 3])
})

test("order is kept, and more rows never move the ones before the last spread", () => {
  const types = ["section", "lead", "row", "brief", "medium", "row", "lead", "row", "brief", "row"]
  const rows = Array.from({ length: 60 }, (_, index) =>
    row(types[(index * 7 + (index >> 2)) % types.length], index),
  )
  const all = layOutFoldPages(rows)
  assert.deepEqual(
    all.items.flatMap((spread) => spread.flat()).map(({ key }) => key),
    rows.map(({ key }) => key),
  )
  for (let count = 1; count < rows.length; count += 1) {
    const part = layOutFoldPages(rows.slice(0, count))
    assert.deepEqual(part.indices, all.indices.slice(0, count))
    assert.deepEqual(part.items.slice(0, -1), all.items.slice(0, part.items.length - 1))
  }
})
