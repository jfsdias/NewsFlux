import assert from "node:assert/strict"
import test from "node:test"

import layOutFoldPages, {
  createFoldPagesSession,
  getFoldPageHeight,
  layOutFoldUnits,
  // eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
} from "./fold-pages.js"

const OPTIONS = { pageHeight: 560, widths: [380, 316] }
const MOST_GAP = 160

const unit = (id, height, growth = {}) => ({ heights: [height, height], id, ...growth })
const unitsOf = (...ids) => ids.map((id) => unit(id, 200))
const layOutHeights = (heights, options) =>
  layOutFoldUnits(
    heights.map((height, id) => unit(id, height)),
    { pageHeight: 560, ...options },
  )
const idsOf = ({ items }) =>
  items.map(({ columns }) => columns.map((column) => column.map((cell) => cell.unit.id)))
const heightsOf = ({ columns }) =>
  columns.map((column, side) => column.reduce((total, cell) => total + cell.unit.heights[side], 0))
const isLevel = ({ items }) => items.slice(0, -1).every(({ isEven }) => isEven)
const growthOf = ({ columns }) => columns.map((column) => column.map(({ grow }) => grow))

// The kinds of row and the lengths of headline of an ordinary list, always the same ones.
const TITLES = [
  "Rain",
  "A night market returns to the square after a long winter",
  "Seabirds that nest on rooftops are changing their timetable, and nobody in town knows why yet",
]
const TYPES = [
  "lead",
  "row",
  "row",
  "medium",
  "row",
  "brief",
  "row",
  "medium",
  "row",
  "row",
  "brief",
]
const makeRows = (count, { days = 9 } = {}) =>
  Array.from({ length: count }, (_, index) => index).flatMap((index) => {
    const row = {
      entry: {
        feed: { title: index % 5 ? "Quiet Orbit" : "A source with a name of quite some length" },
        id: index,
        title: TITLES[(index * 7) % 3],
      },
      image: index % 4 ? "strong" : "none",
      key: `entry-${index}`,
      type: TYPES[(index * 5) % TYPES.length],
    }
    return index % days ? [row] : [{ key: `section-${index}`, type: "section" }, row]
  })
// Always the same numbers.
const createDraw = () => {
  let seed = 7
  return (/** @type {number} */ count) => {
    seed = (seed * 48_271) % 2_147_483_647
    return seed % count
  }
}
// Stories of all heights, a few of them so tall that no page of theirs is a screen high.
const drawUnits = (draw, /** @type {number} */ rem) =>
  Array.from({ length: 30 + draw(70) }, (_, id) =>
    unit(id, ((90 + draw(330) + (draw(9) ? 0 : 300)) * rem) / 16),
  )
const indexOf = (/** @type {string} */ key) => Number(key.replace("entry-", ""))
const thinOut = (/** @type {any[]} */ rows) =>
  rows.filter(({ key }) => {
    const index = indexOf(key)
    return !(index > 24 && index < 40) || index % 5 === 0
  })
const keysOf = ({ items }) =>
  items.flatMap(({ columns }) => columns.flat().map(({ row }) => row.key))

test("a page is about one screen high, read down the left column and then the right one", () => {
  const result = layOutHeights(Array.from({ length: 20 }, () => 140))
  assert.deepEqual(idsOf(result).slice(0, 2), [
    [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ],
    [
      [8, 9, 10, 11],
      [12, 13, 14, 15],
    ],
  ])
  assert.equal(getFoldPageHeight({ height: 669 }), 605)
  assert.equal(getFoldPageHeight({ height: 200 }), 300)
})

test("the order never changes, and every page but the last can end level", () => {
  for (const count of [2, 7, 31, 100]) {
    const rows = makeRows(count)
    const { indices, items } = layOutFoldPages(rows, OPTIONS)
    assert.deepEqual(
      keysOf({ items }),
      rows.map(({ key }) => key),
    )
    assert.ok(items.slice(0, -1).every(({ isEven }) => isEven))
    assert.equal(indices.length, rows.length)
    for (const [index, row] of rows.entries()) {
      assert.ok(items[indices[index]].columns.flat().some((cell) => cell.row === row))
    }
  }
})

test("a day's label goes with the story under it, and never ends a column", () => {
  const { items } = layOutFoldPages(makeRows(60, { days: 2 }), OPTIONS)
  const columns = items.flatMap((item) => item.columns).filter((column) => column.length > 0)
  assert.ok(columns.every((column) => column.at(-1).row.type !== "section"))
  // Some start the right column, some stand in the middle of one.
  assert.ok(items.some((item) => item.columns[1][0]?.row.type === "section"))
  assert.ok(columns.some((column) => column.slice(1).some(({ row }) => row.type === "section")))
  // The label itself never takes the room.
  const labels = columns.flat().filter(({ row }) => row.type === "section")
  assert.ok(labels.every(({ grow }) => grow === 0))
})

test("the height of a story is that of the column it goes to", () => {
  // Four of 140 on the left are level with three on the narrower right page, not with four.
  const units = Array.from({ length: 14 }, (_, id) => ({ heights: [140, 187], id }))
  assert.deepEqual(idsOf(layOutFoldUnits(units, { pageHeight: 560 }))[0], [
    [0, 1, 2, 3],
    [4, 5, 6],
  ])
})

test("lead photos take what a column lacks, then the others, then the room under the stories", () => {
  const previous = new Map([
    ["tall", { page: 0, side: 0 }],
    ["lead", { page: 0, side: 1 }],
    ["medium", { page: 0, side: 1 }],
    ["row", { page: 0, side: 1 }],
  ])
  const share = (tall) => {
    const units = [
      unit("tall", tall),
      unit("lead", 100, { leadGrowth: [60, 60] }),
      unit("medium", 100, { photoGrowth: [40, 40] }),
      unit("row", 100),
    ]
    return growthOf(layOutFoldUnits(units, { pageHeight: 400, previous }).items[0])[1]
  }
  assert.deepEqual(share(350), [50, 0, 0])
  assert.deepEqual(share(380), [60, 20, 0])
  assert.deepEqual(share(430), [70, 50, 10])
  // Level by the estimate: whatever it missed still goes to the photo.
  assert.deepEqual(share(300), [1, 0, 0])
})

test("a difference too large for that is left alone", () => {
  const previous = new Map([
    [0, { page: 0, side: 0 }],
    [1, { page: 0, side: 1 }],
  ])
  const [even] = layOutHeights([300, 300 - MOST_GAP], { previous }).items
  assert.equal(even.isEven, true)
  const [uneven] = layOutHeights([300, 299 - MOST_GAP], { previous }).items
  assert.equal(uneven.isEven, false)
  assert.deepEqual(growthOf(uneven), [[0], [0]])
})

test("the last page stops short on the right", () => {
  assert.deepEqual(idsOf(layOutHeights([100])), [[[0], []]])
  assert.deepEqual(idsOf(layOutHeights([100, 100, 100])), [[[0, 1], [2]]])
  // Beside the short one, the tall one would leave the hole on the left for good.
  assert.deepEqual(idsOf(layOutHeights([100, 430])), [[[0, 1], []]])
})

test("stories that arrive never move those already there", () => {
  const layOut = createFoldPagesSession(layOutFoldPages)
  let before = layOut(makeRows(9), { ...OPTIONS, scopeKey: "all" })
  for (let count = 10; count <= 120; count += 7) {
    const rows = makeRows(count)
    const after = layOut(rows, { ...OPTIONS, scopeKey: "all" })
    for (const [id, { page, side }] of before.places) {
      const place = after.places.get(id)
      assert.deepEqual([place.page, place.side], [page, side])
    }
    assert.deepEqual(
      keysOf(after),
      rows.map(({ key }) => key),
    )
    before = after
  }
})

test("stories that arrive complete a last page that stopped short, and take what it still lacks", () => {
  const heights = [200, 200, 200, 100]
  const first = layOutHeights(heights)
  assert.deepEqual(idsOf(first), [
    [
      [0, 1],
      [2, 3],
    ],
  ])
  const short = layOutHeights([300, 200, 100])
  assert.deepEqual(idsOf(short), [[[0], [1, 2]]])

  const alone = layOutHeights([500])
  const more = layOutHeights([500, 200, 180, 300, 300], { previous: alone.places })
  assert.deepEqual(idsOf(more), [
    [[0], [1, 2]],
    [[3], [4]],
  ])
  assert.deepEqual(growthOf(more.items[0])[1], [60, 60])

  const previous = new Map([
    [0, { page: 0, side: 0 }],
    [1, { page: 0, side: 1 }],
  ])
  const completed = layOutHeights([500, 100, 200, 180], { previous })
  assert.deepEqual(idsOf(completed), [[[0], [1, 2, 3]]])
  assert.deepEqual(growthOf(completed.items[0])[1], [0, 10, 10])
})

test("a last page that ended level is left as it is", () => {
  const first = layOutHeights([200, 200])
  const more = layOutHeights([200, 200, 200, 200], { previous: first.places })
  assert.deepEqual(idsOf(more), [
    [[0], [1]],
    [[2], [3]],
  ])
  assert.deepEqual(growthOf(more.items[0]), growthOf(first.items[0]))
})

test("a story that leaves takes nobody with it", () => {
  const rows = makeRows(60)
  const layOut = createFoldPagesSession(layOutFoldPages)
  const before = layOut(rows, { ...OPTIONS, scopeKey: "all" })
  const left = rows.filter((_, index) => index % 3 !== 1)
  const after = layOut(left, { ...OPTIONS, scopeKey: "all" })
  for (const [id, { page, side }] of after.places) {
    assert.deepEqual([page, side], [before.places.get(id).page, before.places.get(id).side])
  }
  const restored = layOut(rows, { ...OPTIONS, scopeKey: "all" })
  assert.deepEqual(
    keysOf(restored),
    rows.map(({ key }) => key),
  )
})

test("other widths or another size of text lay the pages out again, and the first ones come back", () => {
  const rows = makeRows(40)
  const layOut = createFoldPagesSession(layOutFoldPages)
  const options = { ...OPTIONS, rem: 16, scopeKey: "all" }
  // The safe area arrives a moment after the list: the right page gets narrower.
  const wide = layOut(rows, { ...options, widths: [380, 393] })
  for (const change of [{}, { rem: 24 }, { widths: [360, 360] }]) {
    const after = layOut(rows, { ...options, ...change })
    assert.deepEqual(after, layOutFoldPages(rows, { ...options, ...change }))
    assert.ok(after.items.slice(0, -1).every(({ isEven }) => isEven))
  }
  // Stories arrived meanwhile: the ones there were keep their places.
  const back = layOut(makeRows(60), { ...options, widths: [380, 393] })
  for (const [id, { page, side }] of wide.places) {
    assert.deepEqual([back.places.get(id).page, back.places.get(id).side], [page, side])
  }
})

test("new stories on top get pages of their own, and push only what they must", () => {
  const first = layOutHeights([200, 200, 200, 200])
  const options = { pageHeight: 200, previous: first.places }
  const page = layOutFoldUnits(unitsOf("a", "b", 0, 1, 2, 3), options)
  assert.deepEqual(idsOf(page), [
    [["a"], ["b"]],
    [
      [0, 1],
      [2, 3],
    ],
  ])
  // One alone cannot fill a page: the page under it is laid out again with it.
  const pairs = layOutHeights([200, 200, 200, 200], { pageHeight: 200 })
  const one = layOutFoldUnits(unitsOf("a", 0, 1, 2, 3), {
    pageHeight: 200,
    previous: pairs.places,
  })
  assert.deepEqual(idsOf(one), [
    [["a"], [0]],
    [[1], [2]],
    [[3], []],
  ])
})

test("stories that come back take their places again", () => {
  const rows = makeRows(60)
  const layOut = createFoldPagesSession(layOutFoldPages)
  const options = { ...OPTIONS, scopeKey: "all" }
  const before = layOut(rows, options)
  // A source is muted, and restored: one time after the other, and from the top to the end.
  for (const isMuted of [(index) => index % 3 === 1, (index) => index < 9, (index) => index > 50]) {
    layOut(
      rows.filter((_, index) => !isMuted(index)),
      options,
    )
    assert.deepEqual(layOut(rows, options), before)
  }
})

test("whatever is muted, one thing after the other, comes back to where it was", () => {
  const draw = createDraw()
  for (let list = 0; list < 200; list += 1) {
    const rem = [16, 20, 32][list % 3]
    const all = drawUnits(draw, rem)
    const options = { pageHeight: 560, rem }
    // The last ones were loaded later, and may have completed a page.
    const first = layOutFoldUnits(all.slice(0, -1 - draw(25)), options)
    const before = layOutFoldUnits(all, { ...options, previous: first.places })
    const mutes = [1, 2, 3].map(() => {
      const [every, one] = [2 + draw(9), draw(9)]
      return (/** @type {{ id: number }} */ { id }) => id % every === one
    })
    let { places } = before
    // Muted one by one, then restored in the same order: other stories are away meanwhile.
    for (let step = 1; step < 2 * mutes.length; step += 1) {
      const active = mutes.slice(Math.max(0, step - mutes.length), step)
      const shown = all.filter((one) => !active.some((isMuted) => isMuted(one)))
      ;({ places } = layOutFoldUnits(shown, { ...options, previous: places }))
    }
    assert.deepEqual(layOutFoldUnits(all, { ...options, previous: places }), before)
  }
})

test("repeated stories that the app folds away leave no hole; those the reader mutes do", () => {
  const draw = createDraw()
  let holes = 0
  for (let list = 0; list < 200; list += 1) {
    const all = drawUnits(draw, 16).map((one) => ({ ...one, heights: [160, 160] }))
    const before = layOutFoldUnits(all, { pageHeight: 560 })
    const folded = new Set(all.filter(() => draw(5) === 0).map(({ id }) => id))
    const shown = all.filter(({ id }) => !folded.has(id))
    const options = { pageHeight: 560, previous: before.places }
    assert.ok(isLevel(layOutFoldUnits(shown, { ...options, folded })))
    holes += Number(!isLevel(layOutFoldUnits(shown, options)))
  }
  assert.ok(holes > 100, `${holes} lists with a hole`)
})

test("a repeated story that shows again beside one still folded leaves no hole either", () => {
  const draw = createDraw()
  for (let list = 0; list < 300; list += 1) {
    const all = Array.from({ length: 30 + draw(70) }, (_, id) => unit(id, 90 + draw(200)))
    let { places } = layOutFoldUnits(all, { pageHeight: 560 })
    for (const every of [3, 6]) {
      const folded = new Set(all.filter(({ id }) => id % every === 1).map(({ id }) => id))
      const shown = all.filter(({ id }) => !folded.has(id))
      const after = layOutFoldUnits(shown, { folded, pageHeight: 560, previous: places })
      assert.ok(isLevel(after))
      ;({ places } = after)
    }
  }
})

test("the last page never keeps only its right column when the app folds what was on the left", () => {
  const before = layOutHeights([200, 130])
  assert.deepEqual(idsOf(before), [[[0], [1]]])
  const options = { folded: new Set([0]), pageHeight: 560, previous: before.places }
  assert.deepEqual(idsOf(layOutFoldUnits([unit(1, 130)], options)), [[[1], []]])
})

test("only the pages that lost a repeated story, and the few it takes to end level, change", () => {
  const all = Array.from({ length: 60 }, (_, id) => unit(id, 160))
  const before = layOutFoldUnits(all, { pageHeight: 560 })
  const folded = new Set([20, 21])
  const options = { folded, pageHeight: 560, previous: before.places }
  const shown = all.filter(({ id }) => !folded.has(id))
  const after = layOutFoldUnits(shown, options)
  const page = before.places.get(20)?.page
  for (const [id, place] of before.places) {
    if (place.page < page) {
      assert.deepEqual(after.places.get(id), place)
    }
  }
  // Once is enough: what the reader takes later leaves the pages alone.
  const again = layOutFoldUnits(shown.slice(0, -1), { ...options, previous: after.places })
  assert.deepEqual(idsOf(again).slice(0, -1), idsOf(after).slice(0, -1))
})

test("a last page that ends level stays as it is, however tall, when others follow it", () => {
  const before = layOutHeights([415, 333, 625])
  assert.deepEqual(idsOf(before), [[[0, 1], [2]]])
  const after = layOutHeights([415, 333, 625, 323, 357, 160, 251], { previous: before.places })
  assert.deepEqual(idsOf(after)[0], [[0, 1], [2]])
})

test("stories that arrive among the others leave no page uneven, and the rest where it was", () => {
  const rows = makeRows(80)
  // Four in a row, as "This is news" brings them back one by one.
  const missing = new Set([20, 21, 22, 23].map((index) => `entry-${index}`))
  const layOut = createFoldPagesSession(layOutFoldPages)
  const options = { ...OPTIONS, scopeKey: "all" }
  const before = layOut(
    rows.filter(({ key }) => !missing.has(key)),
    options,
  )
  let after = before
  for (const key of missing) {
    missing.delete(key)
    after = layOut(
      rows.filter((row) => !missing.has(row.key)),
      options,
    )
    assert.ok(after.items.slice(0, -1).every(({ isEven }) => isEven))
  }
  assert.deepEqual(
    keysOf(after),
    rows.map(({ key }) => key),
  )
  const moved = [...before.places].filter(([id, { page, side }]) => {
    const place = after.places.get(id)
    return place.page !== page || place.side !== side
  })
  assert.ok(moved.length < 40, `${moved.length} stories moved`)
  assert.ok(moved.every(([id]) => indexOf(id) > 10))
})

test("a last page that stories left is laid out again when others follow it", () => {
  const rows = makeRows(40)
  const layOut = createFoldPagesSession(layOutFoldPages)
  const options = { ...OPTIONS, scopeKey: "all" }
  layOut(rows, options)
  // One story in five of the last pages is left, then more arrive.
  const left = thinOut(rows)
  layOut(left, options)
  const more = layOut(thinOut(makeRows(90)), options)
  const lastOld = more.indices[left.length - 1]
  assert.ok(more.items.slice(lastOld, -1).every(({ isEven }) => isEven))
})

test("the only story of the last page, back after others followed that page, does not stand alone", () => {
  const { places } = layOutHeights([400, 400, 300])
  assert.equal(places.get(2).page, 1)
  const more = [0, 1, 3, 4, 5, 6].map((id) => unit(id, 300))
  const away = layOutFoldUnits(more.slice(0, 2), { pageHeight: 560, previous: places })
  const followed = layOutFoldUnits(more, { pageHeight: 560, previous: away.places })
  const back = [...more.slice(0, 2), unit(2, 300), ...more.slice(2)]
  assert.ok(isLevel(layOutFoldUnits(back, { pageHeight: 560, previous: followed.places })))
})

test("larger text allows larger differences, and leaves no hole", () => {
  for (const rem of [20, 25.6, 32]) {
    const { items } = layOutFoldPages(makeRows(100), { ...OPTIONS, rem })
    assert.deepEqual(items.slice(0, -1).filter(({ isEven }) => !isEven).length, 0, `rem ${rem}`)
  }
})

test("whatever comes and goes, no story is lost, doubled or out of order", () => {
  const draw = createDraw()
  for (let list = 0; list < 200; list += 1) {
    const all = Array.from({ length: 30 + draw(60) }, (_, id) => unit(id, 90 + draw(330)))
    const present = new Set(all.filter(() => draw(4) > 0))
    let places = null
    for (let step = 0; step < 8; step += 1) {
      const units = all.filter((one) => present.has(one))
      const result = layOutFoldUnits(units, { pageHeight: 560, previous: places })
      assert.deepEqual(
        result.items.flatMap(({ columns }) => columns.flat().map((cell) => cell.unit.id)),
        units.map(({ id }) => id),
      )
      assert.equal(new Set(result.items.map(({ key }) => key)).size, result.items.length)
      ;({ places } = result)
      const isRemoval = step % 2 === 0
      for (let count = 1 + draw(6); count > 0; count -= 1) {
        const one = all[draw(all.length)]
        if (isRemoval) {
          present.delete(one)
        } else {
          present.add(one)
        }
      }
    }
  }
})

test("another list, or another order, starts over", () => {
  const rows = makeRows(30)
  const layOut = createFoldPagesSession(layOutFoldPages)
  const all = layOut(rows, { ...OPTIONS, scopeKey: "all" })
  const later = rows.slice(4)
  const today = layOut(later, { ...OPTIONS, scopeKey: "today" })
  assert.deepEqual(today.items, layOutFoldPages(later, OPTIONS).items)
  const oldestFirst = rows.filter(({ type }) => type !== "section").toReversed()
  assert.deepEqual(
    keysOf(layOutFoldPages(oldestFirst, { ...OPTIONS, previous: all.places })),
    oldestFirst.map(({ key }) => key),
  )
})
