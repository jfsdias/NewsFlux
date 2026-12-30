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

// The most that photos and the room under the stories take up between the two columns of a page, at
// the usual size of text: with larger text the stories are taller, and so are their differences.
const MOST_GAP = 160
const ROOT_SIZE = 16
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
/**
 * Where a story is. `page` puts the pages in order; it need not be a whole number. `late`: it came to
 * complete a page that was on screen. `away`: the story is not in the list now, and this was its
 * place. `taken`: others joined that page since, or followed it where it was the last.
 *
 * @typedef {{ away?: boolean, late?: boolean, page: number, side: number, taken?: boolean }} FoldPlace
 */
/** @typedef {{ most: number, target: number }} Limits The largest gap, and the height of a page. */
/** @typedef {FoldUnit[][]} Columns The left column and the right one. */
/**
 * @typedef {object} FoldPage
 * @property {Columns} columns
 * @property {boolean} joined Stories came to it just now, at its end or among the others.
 * @property {Set<FoldUnit>} late
 * @property {boolean} mustFit It has to be about a screen high too: stories arrived in it.
 * @property {boolean} mustLevel Its columns have to end together: it changed, or others now follow it.
 * @property {number} page
 */

const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0)

const sumSide = (/** @type {FoldUnit[]} */ units, /** @type {number} */ side) =>
  sum(units.map(({ heights }) => heights[side]))

const getLast = (/** @type {any[]} */ list) => list.at(-1)

/** @returns {FoldPage} */
const makePage = (/** @type {number} */ page, /** @type {Columns} */ columns = [[], []]) => ({
  columns,
  joined: false,
  late: new Set(),
  mustFit: false,
  mustLevel: false,
  page,
})

const getHeights = (/** @type {Columns} */ columns) =>
  columns.map((column, side) => sumSide(column, side))

const isUneven = (/** @type {number[]} */ [left, right], /** @type {number} */ most) =>
  left === 0 || right === 0 || Math.abs(left - right) > most

/** What the photos of a run cannot take up of a gap: it shows as room under the stories. */
const getBareGap = (units, side, gap) =>
  Math.max(
    0,
    gap -
      sum(
        units.map(({ leadGrowth, photoGrowth }) => leadGrowth?.[side] ?? photoGrowth?.[side] ?? 0),
      ),
  )

/** The best page from a story on, with columns up to `reach` taller than the screen. */
const searchPage = (units, start, { most, target }, reach) => {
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
          (right - left > most ? UNEVEN : right > left ? 40 : 0)
      } else if (isUneven([left, right], most)) {
        cost += UNEVEN + gap
      } else if (end === units.length - 1) {
        cost += ONE_LEFT_OVER
      }
      if (cost < best.cost) {
        best = { cost, end, turn }
      }
      if (right > Math.max(target, left) + reach) {
        break
      }
    }
    if (left > target + reach) {
      break
    }
  }
  return best
}

/**
 * Where a page turns to its right column and where it ends: about a screen high, with columns that
 * can end together, and higher than that only when no other can. The last page may stop short, on the
 * right. It never ends lower on the right: only the right column can be completed when more stories
 * arrive.
 */
const findPage = (units, start, /** @type {Limits} */ limits) => {
  const best = searchPage(units, start, limits, limits.most)
  return best.cost < UNEVEN
    ? best
    : searchPage(units, start, limits, Math.max(limits.most, limits.target))
}

const paginate = (/** @type {FoldUnit[]} */ units, /** @type {Limits} */ limits) => {
  /** @type {Columns[]} */
  const pages = []
  for (let start = 0; start < units.length;) {
    const { end, turn } = findPage(units, start, limits)
    pages.push([units.slice(start, turn), units.slice(turn, end)])
    start = end
  }
  return pages
}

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

const isInOrder = (/** @type {Array<FoldPlace | null>} */ places) =>
  places
    .filter((place) => place !== null)
    .every(({ page, side }, index, all) => {
      const before = all[index - 1]
      return !before || page > before.page || (page === before.page && side >= before.side)
    })

/** The places the units had, those that were away included; none when the list has another order. */
const getKnownPlaces = (units, previous) => {
  const known = units.map(({ id }) => previous?.get(id) ?? null)
  if (isInOrder(known)) {
    return known
  }
  const stayed = known.map((place) => (place?.away ? null : place))
  return isInOrder(stayed) ? stayed : []
}

/** Its columns end together; the last page may stop short on the right. */
const isLevel = (/** @type {Columns} */ columns, isLast, /** @type {Limits} */ { most }) => {
  const [left, right] = getHeights(columns)
  return isLast && left > 0 ? right <= left + most : !isUneven([left, right], most)
}

const isFitting = (/** @type {Columns} */ columns, /** @type {Limits} */ { most, target }) =>
  Math.max(...getHeights(columns)) <= target + most

/**
 * Lays out again a page that a change left uneven or too tall, with as few of the pages after it as
 * it takes to end level again. The rest of the list stays as it was.
 */
const mend = (/** @type {FoldPage[]} */ pages, /** @type {Limits} */ limits) => {
  /** @type {FoldPage[]} */
  const mended = []
  /** @type {number[][]} */
  const redone = []
  for (let index = 0; index < pages.length; index += 1) {
    const { columns, mustFit, mustLevel, page } = pages[index]
    if (
      (!mustLevel || isLevel(columns, index === pages.length - 1, limits)) &&
      (!mustFit || isFitting(columns, limits))
    ) {
      mended.push(pages[index])
      continue
    }
    let end = index
    /** @type {Columns[]} */
    let fresh = []
    do {
      end += 1
      fresh = paginate(
        pages.slice(index, end).flatMap((one) => one.columns.flat()),
        limits,
      )
    } while (end < pages.length && !isLevel(getLast(fresh), false, limits))
    const next = pages[end]?.page ?? page + fresh.length
    const step = (next - page) / fresh.length
    for (const [count, one] of fresh.entries()) {
      mended.push(makePage(page + step * count, one))
    }
    redone.push([page, pages[end]?.page ?? Infinity])
    index = end - 1
  }
  return { pages: mended, redone }
}

/** The places of the stories that the app itself took off the list. */
const listFolded = (previous, /** @type {Set<any> | null} */ folded) =>
  [...(folded ?? [])].map((id) => previous?.get(id)).filter(Boolean)

/**
 * The pages of the units, in display order. Those already placed stay where they are, and one that
 * comes back (a muted story restored) takes its place again. New ones after them complete the last
 * page or start others; new ones before them get pages of their own; new ones among them join the
 * column of the story before them. A page that this leaves uneven is laid out again (`mend`), and so
 * is one the app took a repeated story from. Where the reader took a story, the room stays empty.
 */
const arrange = (units, { folded, previous }, /** @type {Limits} */ limits) => {
  const left = listFolded(previous, folded)
  const thinned = new Set(left.map(({ page }) => page))
  const thinnedNow = new Set(left.filter(({ away }) => !away).map(({ page }) => page))
  const known = getKnownPlaces(units, previous)
  const first = known.findIndex(Boolean)
  /** @type {FoldPage[]} */
  const pages = []
  const addPages = (/** @type {FoldUnit[]} */ fresh, getPage) => {
    const paginated = paginate(fresh, limits)
    for (const [index, columns] of paginated.entries()) {
      pages.push(makePage(getPage(index, paginated.length), columns))
    }
  }
  if (first === -1) {
    addPages(units, (index) => index)
    return { followed: Infinity, pages, redone: [] }
  }
  const numbers = Array.from(previous.values(), ({ page }) => page)
  const last = known.findLastIndex(Boolean)
  if (first > 0) {
    const lowest = Math.floor(Math.min(...numbers))
    addPages(units.slice(0, first), (index, count) => lowest - count + index)
    // Unlike the end of a list, it has stories under it.
    getLast(pages).mustLevel = true
  }
  let place = known[first]
  for (const [index, unit] of units.slice(first, last + 1).entries()) {
    const own = known[first + index]
    place = own ?? place
    if (getLast(pages)?.page !== place.page) {
      pages.push(makePage(place.page))
      getLast(pages).mustLevel = thinnedNow.has(place.page)
    }
    const current = getLast(pages)
    current.columns[place.side].push(unit)
    if (own?.late) {
      current.late.add(unit)
    }
    if (!own) {
      current.joined = true
    }
    // Back in a page that only lost stories, it completes it; not in one that took others meanwhile,
    // nor in one where the app still leaves out another.
    if (!own || own.taken) {
      current.mustFit = true
      current.mustLevel = true
    } else if (own.away && thinned.has(place.page)) {
      current.mustLevel = true
    }
  }

  const after = units.slice(last + 1)
  const tail = getLast(pages)
  const heights = getHeights(tail.columns)
  const completing = isUneven(heights, limits.most) ? countCompleting(after, heights) : 0
  for (const unit of after.slice(0, completing)) {
    tail.columns[1].push(unit)
    tail.late.add(unit)
  }
  tail.joined ||= completing > 0
  if (completing < after.length) {
    tail.mustLevel = true
    const highest = Math.ceil(Math.max(...numbers))
    addPages(after.slice(completing), (index) => highest + 1 + index)
  }
  // The page that others now follow, if any.
  const followed = completing < after.length ? tail.page : Infinity
  return { followed, ...mend(pages, limits) }
}

/**
 * How the units of a column share what it lacks: lead photos first, then the others, then room under
 * every story. Those that completed a page take it all, so the ones already on screen do not move.
 * Shares, not sizes: CSS deals out what is really missing in these proportions.
 */
const shareGap = (/** @type {FoldUnit[]} */ column, late, side, gap) => {
  const isLate = column.some((unit) => late.has(unit))
  const takers = column.filter((unit) => !unit.isFixed && (!isLate || late.has(unit)))
  let left = Math.max(1, gap)
  /** @type {Map<any, any>} */
  const shares = new Map(takers.map((unit) => [unit, 0]))
  for (const kind of ["leadGrowth", "photoGrowth"]) {
    const room = sum(takers.map((unit) => unit[kind]?.[side] ?? 0))
    const taken = Math.min(room, left)
    if (taken > 0) {
      for (const unit of takers) {
        shares.set(unit, shares.get(unit) + ((unit[kind]?.[side] ?? 0) / room) * taken)
      }
      left -= taken
    }
  }
  for (const unit of takers) {
    shares.set(unit, shares.get(unit) + left / takers.length)
  }
  return shares
}

/**
 * Where every story is, and where those that left were, unless their page was laid out again.
 *
 * @param {{ followed: number, pages: FoldPage[], redone: number[][] }} arranged
 * @param {Map<any, FoldPlace> | null} previous
 */
const listPlaces = ({ followed, pages, redone }, previous) => {
  /** @type {Map<any, FoldPlace>} */
  const places = new Map()
  /** @type {Set<number>} */
  const joinedPages = new Set()
  for (const { columns, joined, late, page } of pages) {
    if (joined) {
      joinedPages.add(page)
    }
    for (const [side, column] of columns.entries()) {
      for (const unit of column) {
        places.set(unit.id, { late: late.has(unit), page, side })
      }
    }
  }
  for (const [id, place] of previous ?? []) {
    if (!places.has(id) && !redone.some(([from, to]) => place.page >= from && place.page < to)) {
      const taken = place.taken || joinedPages.has(place.page) || place.page >= followed
      places.set(id, { ...place, away: true, taken })
    }
  }
  return places
}

/**
 * Lays units out in pages of two columns.
 *
 * @param {FoldUnit[]} units
 * @param {{ folded?: Set<any> | null, pageHeight: number, previous?: Map<any, FoldPlace> | null,
 *   rem?: number }} options `folded`: the units that the app itself leaves out (repeated stories);
 *   `previous`: the `places` of the last result for the same list.
 */
export const layOutFoldUnits = (
  units,
  { folded = null, pageHeight, previous = null, rem = ROOT_SIZE },
) => {
  const most = MOST_GAP * Math.max(1, rem / ROOT_SIZE)
  const arranged = arrange(units, { folded, previous }, { most, target: pageHeight })
  const items = arranged.pages.map(({ columns, late, page }) => {
    const heights = getHeights(columns)
    const isEven = !isUneven(heights, most)
    return {
      // Not a story's id: the page stays the same when its first story leaves.
      key: `page-${page}`,
      isEven,
      columns: columns.map((column, side) => {
        const shares = isEven
          ? shareGap(column, late, side, Math.abs(heights[0] - heights[1]))
          : null
        return column.map((unit) => ({ grow: shares?.get(unit) ?? 0, unit }))
      }),
    }
  })
  return { items, places: listPlaces(arranged, previous) }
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
 * @param {{ folded?: Set<string> | null, pageHeight: number,
 *   previous?: Map<any, FoldPlace> | null, rem?: number, widths: number[] }} options `folded`: the
 *   keys of the rows that the app itself leaves out; `widths`: of the left page and the right one.
 * @returns `items`: the pages, each with two columns of `{ grow, row }`; `indices`: the page of each
 *   row; `places`: to give back as `previous`.
 */
const layOutFoldPages = (rows, { folded = null, pageHeight, previous = null, rem, widths }) => {
  const { items, places } = layOutFoldUnits(toUnits(rows, { rem, widths }), {
    folded,
    pageHeight,
    previous,
    rem,
  })
  const pageByRow = new Map()
  const pages = items.map(({ columns, isEven, key }, index) => ({
    columns: columns.map((column) =>
      column.flatMap(({ grow, unit: { rows: group = [] } }) =>
        group.map((row) => {
          pageByRow.set(row, index)
          return { grow: row === group.at(-1) ? grow : 0, row }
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
