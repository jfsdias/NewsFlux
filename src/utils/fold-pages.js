// The editorial list across a vertical fold: its stories in pages of two columns, about one screen
// high, read down the left one and then down the right one. The two columns of a page end together.
// The order of the stories never changes. See docs/design/EDITORIAL_LIST_LAYOUT.md. The magazine
// (feed-magazine.js) has pages of its own: other shapes, columns that share a page again when one of
// them empties, and heights it does not need to know as closely.

/* eslint-disable import/extensions -- Native ESM tests need the extension. */
import { EDITORIAL_MODULES } from "./editorial-layout.js"
import { estimateRowHeight, getPhotoGrowth } from "./fold-heights.js"
/* eslint-enable import/extensions */

// A page is what the screen shows of the list under its pinned pills.
const PINNED_BAR_HEIGHT = 64
const LEAST_PAGE_HEIGHT = 300
export const getFoldPageHeight = (/** @type {{ height: number }} */ { height }) =>
  Math.max(LEAST_PAGE_HEIGHT, height - PINNED_BAR_HEIGHT)

// The most that photos and the room under the stories take up between the two columns of a page.
const MOST_GAP = 160
// Worse than any page whose columns can end together.
const UNEVEN = 10_000
const ONE_LEFT_OVER = 75

/**
 * What keeps together in a column: a story, with the day's label over it if it opens one.
 *
 * @typedef {object} FoldUnit
 * @property {string | number} id
 * @property {any[]} [rows]
 * @property {number[]} heights On the left page and on the right one.
 * @property {number[]} [leadGrowth] How much its photo may grow on each, for a lead.
 * @property {number[]} [photoGrowth] The same for any other photo.
 * @property {boolean} [isFixed] It keeps its own height.
 */
/** @typedef {{ page: number, side: number, late?: boolean }} FoldPlace */

const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0)

const sumSide = (/** @type {FoldUnit[]} */ units, /** @type {number} */ side) =>
  sum(units.map(({ heights }) => heights[side]))

const isUneven = (/** @type {number[]} */ [left, right]) =>
  left === 0 || right === 0 || Math.abs(left - right) > MOST_GAP

/** What the photos of a run cannot take up of a gap: it shows as room under the stories. */
const getBareGap = (units, side, gap) =>
  Math.max(
    0,
    gap -
      sum(
        units.map(({ leadGrowth, photoGrowth }) => leadGrowth?.[side] ?? photoGrowth?.[side] ?? 0),
      ),
  )

/**
 * Where a page turns to its right column and where it ends: about a screen high, with columns that
 * can end together. The last page may stop short, on the right. It never ends lower on the right:
 * only the right column can be completed when more stories arrive.
 */
const findPage = (units, start, target) => {
  let best = { cost: Infinity, end: units.length, turn: units.length }
  let left = 0
  for (let turn = start + 1; turn <= units.length; turn += 1) {
    left += units[turn - 1].heights[0]
    let right = 0
    for (let end = turn; end <= units.length; end += 1) {
      right += end > turn ? units[end - 1].heights[1] : 0
      const isLast = end === units.length
      const gap = Math.abs(left - right)
      const height = Math.max(left, right)
      const bare =
        left < right
          ? getBareGap(units.slice(start, turn), 0, gap)
          : getBareGap(units.slice(turn, end), 1, gap)
      let cost = Math.abs(height - target) + gap / 2 + bare
      if (isLast) {
        cost =
          Math.max(0, height - target) +
          gap +
          (right - left > MOST_GAP ? UNEVEN : right > left ? 40 : 0)
      } else if (isUneven([left, right])) {
        cost += UNEVEN
      } else if (end === units.length - 1) {
        cost += ONE_LEFT_OVER
      }
      if (cost < best.cost) {
        best = { cost, end, turn }
      }
      if (right > Math.max(target, left) + MOST_GAP) {
        break
      }
    }
    if (left > target + MOST_GAP) {
      break
    }
  }
  return best
}

const paginate = (units, target, firstPage) => {
  /** @type {FoldPlace[]} */
  const places = []
  for (let page = firstPage; places.length < units.length; page += 1) {
    const { end, turn } = findPage(units, places.length, target)
    while (places.length < end) {
      places.push({ page, side: places.length < turn ? 0 : 1 })
    }
  }
  return places
}

const getPageHeights = (units, places, page) =>
  [0, 1].map((side) =>
    sumSide(
      units.filter((_, index) => places[index]?.page === page && places[index].side === side),
      side,
    ),
  )

/** How many of the stories that arrive complete the right column of a page that stopped short. */
const countCompleting = (units, /** @type {number[]} */ [left, right]) => {
  let best = { cost: Math.abs(left - right), count: 0 }
  let height = right
  for (const [index, { heights }] of units.entries()) {
    height += heights[1]
    const gap = Math.abs(left - height)
    const cost = gap + (height > left ? gap / 2 : 0)
    if (cost < best.cost) {
      best = { cost, count: index + 1 }
    }
    if (height > left) {
      break
    }
  }
  return best.count
}

const isInOrder = (/** @type {FoldPlace[]} */ places) =>
  places.every(({ page, side }, index) => {
    const before = places[index - 1]
    return !before || page > before.page || (page === before.page && side >= before.side)
  })

/**
 * Where every unit goes, in display order. Those already placed stay where they are. New ones after
 * them complete the last page or start others; new ones before them get pages of their own, and what
 * would not fill one joins the first page; new ones among them (a muted story restored) join the
 * column of the story before them.
 */
const assignPlaces = (units, previous, target) => {
  const known = units.map(({ id }) => previous?.get(id) ?? null)
  const first = known.findIndex(Boolean)
  if (first === -1 || !isInOrder(known.filter(Boolean))) {
    return paginate(units, target, 0)
  }
  const last = known.findLastIndex(Boolean)
  const before = units.slice(0, first)
  const beforePlaces = paginate(before, target, 0)
  const lastBefore = beforePlaces.at(-1)?.page ?? -1
  const joinsFirstPage =
    first > 0 && isUneven(getPageHeights(before, beforePlaces, lastBefore)) ? lastBefore : null
  const shift = known[first].page - lastBefore - (joinsFirstPage === null ? 1 : 0)
  const places = beforePlaces.map(({ page, side }) =>
    page === joinsFirstPage ? { ...known[first], late: false } : { page: page + shift, side },
  )
  for (const place of known.slice(first, last + 1)) {
    places.push(place ?? { ...places.at(-1), late: false })
  }

  const after = units.slice(last + 1)
  const { page } = known[last]
  const heights = getPageHeights(units, places, page)
  const completing = isUneven(heights) ? countCompleting(after, heights) : 0
  places.push(...after.slice(0, completing).map(() => ({ late: true, page, side: 1 })))
  return [...places, ...paginate(after.slice(completing), target, page + 1)]
}

/**
 * How the units of a column share what it lacks: lead photos first, then the others, then room under
 * every story. Those that completed a page take it all, so the ones already on screen do not move.
 * Shares, not sizes: CSS deals out what is really missing in these proportions.
 */
const shareGap = (column, side, gap) => {
  const isLate = column.some(({ place }) => place.late)
  const takers = column.filter(({ place, unit }) => !unit.isFixed && (!isLate || place.late))
  let left = Math.max(1, gap)
  const shares = new Map(takers.map(({ unit }) => [unit, 0]))
  for (const kind of ["leadGrowth", "photoGrowth"]) {
    const room = sum(takers.map(({ unit }) => unit[kind]?.[side] ?? 0))
    const taken = Math.min(room, left)
    if (taken > 0) {
      for (const { unit } of takers) {
        shares.set(unit, shares.get(unit) + ((unit[kind]?.[side] ?? 0) / room) * taken)
      }
      left -= taken
    }
  }
  for (const { unit } of takers) {
    shares.set(unit, shares.get(unit) + left / takers.length)
  }
  return shares
}

/**
 * Lays units out in pages of two columns.
 *
 * @param {FoldUnit[]} units
 * @param {{ pageHeight: number, previous?: Map<any, FoldPlace> | null }} options `previous`: the
 *   `places` of the last result for the same list.
 */
export const layOutFoldUnits = (units, { pageHeight, previous = null }) => {
  /** @type {Map<number, any[][]>} */
  const pages = new Map()
  const places = new Map()
  for (const [index, place] of assignPlaces(units, previous, pageHeight).entries()) {
    const unit = units[index]
    places.set(unit.id, place)
    const columns = pages.get(place.page) ?? [[], []]
    pages.set(place.page, columns)
    columns[place.side].push({ place, unit })
  }
  const items = Array.from(pages, ([page, columns]) => {
    const heights = columns.map((column, side) =>
      sumSide(
        column.map(({ unit }) => unit),
        side,
      ),
    )
    const isEven = !isUneven(heights)
    return {
      // Not a story's id: the page stays the same when its first story leaves.
      key: `page-${page}`,
      isEven,
      columns: columns.map((column, side) => {
        const shares = isEven ? shareGap(column, side, Math.abs(heights[0] - heights[1])) : null
        return column.map(({ unit }) => ({ grow: shares?.get(unit) ?? 0, unit }))
      }),
    }
  })
  return { items, places }
}

/** A day's label never ends a column: it goes with the story under it. */
const toUnits = (rows, { rem, widths }) => {
  /** @type {FoldUnit[]} */
  const units = []
  let labels = []
  for (const row of rows) {
    if (row.type === EDITORIAL_MODULES.SECTION) {
      labels.push(row)
      continue
    }
    const group = [...labels, row]
    const kind = row.type === EDITORIAL_MODULES.LEAD ? "leadGrowth" : "photoGrowth"
    units.push({
      heights: widths.map((width) => sum(group.map((one) => estimateRowHeight(one, width, rem)))),
      id: row.key,
      [kind]: widths.map((width) => getPhotoGrowth(row, width)),
      rows: group,
    })
    labels = []
  }
  return units
}

/**
 * Lays the rows of the editorial list out in pages.
 *
 * @param {any[]} rows - Rows of assignEditorialLayout, narrow width.
 * @param {{ pageHeight: number, previous?: Map<any, FoldPlace> | null, rem?: number,
 *   widths: number[] }} options `widths`: of the left page and of the right one.
 * @returns `items`: the pages, each with two columns of `{ grow, row }`; `indices`: the page of each
 *   row; `places`: to give back as `previous`.
 */
const layOutFoldPages = (rows, { pageHeight, previous = null, rem, widths }) => {
  const { items, places } = layOutFoldUnits(toUnits(rows, { rem, widths }), {
    pageHeight,
    previous,
  })
  const pageByRow = new Map()
  const pages = items.map(({ columns, isEven, key }, index) => ({
    columns: columns.map((column) =>
      column.flatMap(({ grow, unit }) =>
        unit.rows.map((row) => {
          pageByRow.set(row, index)
          return { grow: row === unit.rows.at(-1) ? grow : 0, row }
        }),
      ),
    ),
    isEven,
    key,
  }))
  return { indices: rows.map((row) => pageByRow.get(row)), items: pages, places }
}

/**
 * Keeps the pages of a scope, so every story stays on its page and side while the list is open. Pages
 * of other widths or another size of text are others; back at the first ones (a story closes), so are
 * the places.
 *
 * @template {{ places: Map<any, FoldPlace> }} Result
 * @param {(items: any[], options: any) => Result} layOut `layOutFoldPages` or `layOutFoldUnits`.
 */
export const createFoldPagesSession = (layOut) => {
  /** @type {Map<string, Map<any, FoldPlace>>} */
  const placesByMeasure = new Map()
  /** @type {string | null | undefined} */
  let scope
  return (
    /** @type {any[]} */ items,
    /** @type {Record<string, any> & { rem?: number, scopeKey?: string | null, widths: number[] }} */ {
      scopeKey = null,
      ...options
    },
  ) => {
    if (scope !== scopeKey) {
      placesByMeasure.clear()
      scope = scopeKey
    }
    const measure = [...options.widths, options.rem].join("|")
    const result = layOut(items, { ...options, previous: placesByMeasure.get(measure) ?? null })
    placesByMeasure.set(measure, result.places)
    return result
  }
}

export default layOutFoldPages
