// The magazine: how All, Today, one source or one folder present their stories in the editorial
// layout. Takes the rows of editorial-layout.js, whose sizes come from the prominence score, and
// gives each story a shape by its photo and its neighbours; wide windows then lay the blocks out in
// two-column pages. The order of the stories never changes. See docs/design/FEED_MAGAZINE.md.

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { EDITORIAL_MODULES, getPhotoSize, PHOTO_SIZES } from "./editorial-layout.js"

export const MAGAZINE_SHAPES = Object.freeze({
  // Already read when the list was laid out: one quiet line, as in the editorial list.
  BRIEF: "brief",
  // The first story: its photo opens the list from the top edge of the screen.
  COVER: "cover",
  // A photo too small to fill a frame stands beside the text.
  INSET: "inset",
  POSTER: "poster",
  TEXT: "text",
  // Half the width; two of them make a pair.
  TILE: "tile",
  // The photo on the right dissolves into the text on the left.
  WIDE: "wide",
})

export const MAGAZINE_PAIR = "pair"

export const MAGAZINE_RULES = Object.freeze({
  // A longer headline needs the whole width: in a tile it would leave no room for the photo.
  tileTitleMaxLength: 95,
  // Then one wide story breaks the pattern: sooner among the stories the score singled out.
  pairsInARow: 2,
  featuredPairsInARow: 1,
  // Approximate heights, only to balance the two columns of a page; photos take up the difference.
  heights: Object.freeze({
    brief: 64,
    cover: 600,
    inset: 150,
    pair: 270,
    poster: 500,
    section: 44,
    text: 130,
    wide: 215,
  }),
  // Both columns together: about one screen of an open phone.
  pageHeight: 1180,
  // What a page shared out again gives up in balance to have a photo on each side, which takes up
  // what is left; and how many pages it may take for that.
  photoWorth: 250,
  mostPages: 3,
})

const FEATURED = new Set([EDITORIAL_MODULES.LEAD, EDITORIAL_MODULES.MEDIUM])

const chooseShape = (row) => {
  if (row.type === EDITORIAL_MODULES.BRIEF) {
    return MAGAZINE_SHAPES.BRIEF
  }
  const photo = getPhotoSize(row.entry)
  if (photo === PHOTO_SIZES.NONE) {
    return MAGAZINE_SHAPES.TEXT
  }
  if (photo === PHOTO_SIZES.SMALL) {
    return MAGAZINE_SHAPES.INSET
  }
  if (row.type === EDITORIAL_MODULES.LEAD) {
    return photo === PHOTO_SIZES.LARGE ? MAGAZINE_SHAPES.POSTER : MAGAZINE_SHAPES.WIDE
  }
  return MAGAZINE_SHAPES.TILE
}

const fitsTile = ({ entry }, rules) =>
  [...String(entry.title ?? "")].length <= rules.tileTitleMaxLength

/**
 * Shapes for the stories that have none yet, in display order. Tiles only ever come in pairs, of
 * two stories of the same standing: a story the score singled out never shares its row with one it
 * did not.
 */
const decideShapes = (rows, { cover, decisions, rules, tiles }) => {
  let pairs = 0
  /** @type {Record<string, any> | null} */
  let waiting = null
  const settle = () => {
    if (waiting) {
      decisions.set(waiting.entry.id, { shape: MAGAZINE_SHAPES.WIDE })
      waiting = null
      pairs = 0
    }
  }
  const first = rows.find((row) => row.entry)
  for (const row of rows) {
    if (!row.entry || decisions.has(row.entry.id)) {
      settle()
      pairs = 0
      continue
    }
    /** @type {string} */
    let shape = chooseShape(row)
    if (
      cover &&
      row === first &&
      shape !== MAGAZINE_SHAPES.BRIEF &&
      getPhotoSize(row.entry) === PHOTO_SIZES.LARGE
    ) {
      shape = MAGAZINE_SHAPES.COVER
    }
    if (shape !== MAGAZINE_SHAPES.TILE) {
      settle()
      pairs = 0
      decisions.set(row.entry.id, { shape })
      continue
    }
    const isFeatured = FEATURED.has(row.type)
    if (waiting && FEATURED.has(waiting.type) !== isFeatured) {
      settle()
    }
    const limit = isFeatured ? rules.featuredPairsInARow : rules.pairsInARow
    if (!tiles || !fitsTile(row, rules) || pairs >= limit) {
      settle()
      pairs = 0
      decisions.set(row.entry.id, { shape: MAGAZINE_SHAPES.WIDE })
    } else if (waiting) {
      const pair = waiting.entry.id
      decisions.set(pair, { shape, mate: row.entry.id, pair })
      decisions.set(row.entry.id, { shape, mate: pair, pair })
      waiting = null
      pairs += 1
    } else {
      waiting = row
    }
  }
  settle()
}

const toCell = ({ entry, prominence, type }) => ({
  entry,
  featured: FEATURED.has(type),
  module: type,
  prominence: prominence ?? null,
})

/**
 * Turns editorial rows into magazine blocks. A story keeps the shape it was first given
 * (`previous`), so reading, muting or loading more never reshuffles what is on screen; only a tile
 * whose partner is gone widens to fill the row.
 *
 * @param {Array<any>} rows - Rows of assignEditorialLayout, narrow width.
 * @param {object} [options]
 * @param {boolean} [options.cover] - Whether the first story may open the list with its photo.
 * @param {Map<any, any> | null} [options.previous] - `decisions` of the last result in this scope.
 * @param {typeof MAGAZINE_RULES} [options.rules]
 * @param {boolean} [options.tiles] - Whether a column is wide enough for two tiles.
 */
export const composeMagazine = (
  rows,
  { cover = false, previous = null, rules = MAGAZINE_RULES, tiles = true } = {},
) => {
  const decisions = new Map(
    rows
      .filter(({ entry }) => entry && previous?.has(entry.id))
      .map(({ entry }) => [entry.id, previous?.get(entry.id)]),
  )
  // Only the list's very first story can be its cover: a later one is never promoted.
  decideShapes(rows, { cover: cover && !previous?.size, decisions, rules, tiles })

  const blocks = []
  const framesInUse = new Set()
  let isFirst = true
  // A tile whose partner is gone keeps the key and the frame of the pair, so its card stays mounted.
  const push = (type, cells, pair = null) => {
    blocks.push({
      type,
      key: `story-${pair ?? cells[0].entry.id}`,
      paired: pair !== null,
      cells: cells.map((cell) => toCell(cell)),
    })
    isFirst = false
  }

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!row.entry) {
      blocks.push({ type: EDITORIAL_MODULES.SECTION, key: row.key, dayKey: row.dayKey })
      continue
    }
    const { mate, pair, shape } = decisions.get(row.entry.id)
    if (shape === MAGAZINE_SHAPES.TILE) {
      const next = rows[index + 1]
      if (next?.entry && next.entry.id === mate) {
        push(MAGAZINE_PAIR, [row, next], pair)
        index += 1
      } else {
        // The key is the first story's: another one only takes it while the first is away, and one
        // at a time, since that story may have had more than one partner.
        const isFrameFree =
          pair === row.entry.id || (!decisions.has(pair) && !framesInUse.has(pair))
        framesInUse.add(pair)
        push(MAGAZINE_SHAPES.WIDE, [row], isFrameFree ? pair : null)
      }
    } else if (shape === MAGAZINE_SHAPES.COVER && !isFirst) {
      push(MAGAZINE_SHAPES.POSTER, [row])
    } else if (shape === MAGAZINE_SHAPES.COVER) {
      // The photo stands where the first day's name was, and says it for assistive tech.
      const { dayKey = null } = blocks.pop() ?? {}
      push(shape, [row])
      blocks.at(-1).dayKey = dayKey
    } else {
      push(shape, [row])
    }
  }
  return { blocks, decisions }
}

// What grows to the end of its column (FeedMagazine.css): photos, and the stories the score chose.
const GROWING = new Set([
  MAGAZINE_PAIR,
  MAGAZINE_SHAPES.COVER,
  MAGAZINE_SHAPES.POSTER,
  MAGAZINE_SHAPES.WIDE,
])

const canGrow = ({ cells, type }) => GROWING.has(type) || cells.some(({ featured }) => featured)

const sumHeights = (units) => units.reduce((total, unit) => total + unit.height, 0)

/** A day's label never ends a column: it goes with the story under it. */
const toUnits = (blocks, rules) => {
  const units = []
  let pending = []
  for (const block of blocks) {
    pending.push(block)
    if (block.cells) {
      units.push({
        blocks: pending,
        grows: canGrow(block),
        height: pending.reduce((total, { type }) => total + rules.heights[type], 0),
        id: block.cells[0].entry.id,
        ids: block.cells.map(({ entry }) => entry.id),
      })
      pending = []
    }
  }
  return units
}

/** Both columns have something that grows, so they end together whatever their text takes. */
const isLevel = (columns) =>
  columns.every((side) => side.some(({ grows }) => grows)) && columns.length === 2

/** Where to turn from the left column to the right one: the most even split. */
const splitPage = (units, photoWorth = 0) => {
  if (units.length < 2) {
    return units.length
  }
  let best = 1
  let bestGap = Number.POSITIVE_INFINITY
  for (let index = 1; index < units.length; index += 1) {
    const columns = [units.slice(0, index), units.slice(index)]
    const gap =
      Math.abs(sumHeights(columns[0]) - sumHeights(columns[1])) +
      (isLevel(columns) ? 0 : photoWorth)
    if (gap < bestGap) {
      best = index
      bestGap = gap
    }
  }
  return best
}

const fillPages = (units, rules) => {
  const pages = []
  for (const unit of units) {
    const page = pages.at(-1)
    if (page && sumHeights(page) + unit.height / 2 <= rules.pageHeight) {
      page.push(unit)
    } else {
      pages.push([unit])
    }
  }
  // One story left over would face an empty column.
  if (pages.length > 1 && pages.at(-1).length === 1) {
    pages.at(-2).push(...pages.pop())
  }
  return pages
}

const isInOrder = (places) =>
  places.every(
    ({ column, page }, index) =>
      index === 0 ||
      page > places[index - 1].page ||
      (page === places[index - 1].page && column >= places[index - 1].column),
  )

/**
 * Where every unit goes, in display order. Stories already placed stay where they are. New ones at
 * either end get pages of their own; new ones among them (a repeated story opened, a muted one
 * restored) join the column of the story before them, so the order of the list always holds.
 */
const assignPlaces = (units, previous, rules) => {
  const known = units.map(({ ids }) => previous?.get(ids.find((id) => previous.has(id))) ?? null)
  const placed = known.filter(Boolean)
  const paginate = (run, start) =>
    fillPages(run, rules).flatMap((page, index) => {
      const turn = splitPage(page)
      return page.map((_, position) => ({ column: position < turn ? 0 : 1, page: start + index }))
    })
  if (placed.length === 0 || !isInOrder(placed)) {
    return paginate(units, 0)
  }
  const first = known.findIndex(Boolean)
  const last = known.findLastIndex(Boolean)
  const lead = units.slice(0, first)
  // A few new stories on top join the first page: alone they would leave one half empty.
  const isShortLead = lead.length < 2 || sumHeights(lead) < rules.pageHeight / 2
  const leadPages = isShortLead ? 0 : fillPages(lead, rules).length
  const places = isShortLead
    ? lead.map(() => known[first])
    : paginate(lead, known[first].page - leadPages)
  for (const place of known.slice(first, last + 1)) {
    places.push(place ?? places.at(-1))
  }
  return [...places, ...paginate(units.slice(last + 1), known[last].page + 1)]
}

/**
 * The stories of a page, shared out again in two columns; with those of the next pages, where that
 * is what it takes for the columns to end together. The rest of the list stays as it was.
 */
const shareAgain = (pages, index, rules) => {
  const attempts = []
  const most = Math.min(rules.mostPages, pages.length - index)
  for (let taken = 1; taken <= most; taken += 1) {
    const units = pages.slice(index, index + taken).flatMap(({ sides }) => sides.flat())
    const fresh = fillPages(units, rules).map((page) => {
      const turn = splitPage(page, rules.photoWorth)
      return [page.slice(0, turn), page.slice(turn)]
    })
    attempts.push({ fresh, taken })
    if (fresh.every((columns) => isLevel(columns))) {
      return attempts.at(-1)
    }
  }
  return attempts[0]
}

/** Shares out again the pages the app itself took stories from. */
const mend = (pages, thinned, rules) => {
  const mended = []
  let index = 0
  while (index < pages.length) {
    const { page } = pages[index]
    if (!thinned.has(page)) {
      mended.push(pages[index])
      index += 1
      continue
    }
    const { fresh, taken } = shareAgain(pages, index, rules)
    index += taken
    // Numbers between the page's own and the next one's: the pages after it keep theirs.
    const step = ((pages[index]?.page ?? page + fresh.length) - page) / fresh.length
    for (const [count, sides] of fresh.entries()) {
      mended.push({ page: page + step * count, sides })
    }
  }
  return mended
}

/**
 * Lays blocks out in pages of two columns, read down the left one and then down the right one.
 *
 * @param {Array<any>} blocks - Blocks of composeMagazine.
 * @param {object} [options]
 * @param {Set<any> | null} [options.folded] - Ids of the repeated stories the app itself folded into
 *   another one, a moment after the list opened.
 * @param {Map<any, any> | null} [options.previous] - `places` of the last result in this scope.
 * @param {typeof MAGAZINE_RULES} [options.rules]
 */
export const paginateMagazine = (
  blocks,
  { folded = null, previous = null, rules = MAGAZINE_RULES } = {},
) => {
  const units = toUnits(blocks, rules)
  const thinned = new Set(Array.from(folded ?? [], (id) => previous?.get(id)?.page))
  const pages = new Map()
  for (const [index, { column, page }] of assignPlaces(units, previous, rules).entries()) {
    if (!pages.has(page)) {
      pages.set(page, [[], []])
    }
    pages.get(page)[column].push(units[index])
  }

  const places = new Map()
  const items = []
  const laidOut = Array.from(pages, ([page, sides]) => ({ page, sides }))
  for (const { page, sides } of mend(laidOut, thinned, rules)) {
    const all = sides.flat()
    // One side lost all its stories: the others share the page again.
    const turn = sides.every((side) => side.length > 0) ? sides[0].length : splitPage(all)
    const columns = [all.slice(0, turn), all.slice(turn)].filter((side) => side.length > 0)
    for (const [column, side] of columns.entries()) {
      for (const id of side.flatMap(({ ids }) => ids)) {
        places.set(id, { column, page })
      }
    }
    items.push({
      type: "page",
      // Not a story's id: the page stays the same when its first story leaves.
      key: `page-${page}`,
      columns: columns.map((side) => side.flatMap((unit) => unit.blocks)),
      cover: columns[0].some((unit) =>
        unit.blocks.some(({ type }) => type === MAGAZINE_SHAPES.COVER),
      ),
    })
  }
  return { items, places }
}

const indexItems = (items) => {
  const indexByEntryId = new Map()
  for (const [index, item] of items.entries()) {
    for (const block of item.columns?.flat() ?? [item]) {
      for (const { entry } of block.cells ?? []) {
        indexByEntryId.set(entry.id, index)
      }
    }
  }
  return indexByEntryId
}

/** The key of the item that carries the list's cover, or null. */
export const getCoverKey = (items) =>
  items[0]?.cover || items[0]?.type === MAGAZINE_SHAPES.COVER ? items[0].key : null

/**
 * Keeps the shapes and pages of a scope, so a list keeps them while it stays open. Those of a wide
 * window wait while the list is one column beside a story, and are there again when it closes.
 */
export const createMagazineSession = () => {
  /** @type {string | null | undefined} */
  let scope
  /** @type {Map<boolean | undefined, Record<string, any>>} */
  let byTiles = new Map()
  /**
   * @param {Array<any>} rows - Rows of assignEditorialLayout, narrow width.
   * @param {{ columns?: number, cover?: boolean, folded?: Set<any> | null, scopeKey?: string | null,
   *   tiles?: boolean }} [options]
   */
  return (rows, { columns = 1, cover, folded = null, scopeKey = null, tiles } = {}) => {
    if (scope !== scopeKey) {
      scope = scopeKey
      byTiles = new Map()
    }
    const known = byTiles.get(tiles)
    const { blocks, decisions } = composeMagazine(rows, {
      cover,
      previous: known?.decisions,
      tiles,
    })
    const paged =
      columns > 1
        ? paginateMagazine(blocks, { folded, previous: known?.places })
        : { items: blocks, places: known?.places }
    byTiles.set(tiles, { decisions, places: paged.places })
    return { items: paged.items, indexByEntryId: indexItems(paged.items) }
  }
}
