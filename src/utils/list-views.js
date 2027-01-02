/**
 * Layout decisions for the article list views (docs/design/list-views.md). Pure functions only:
 * the list measures itself and asks these how to lay its rows out.
 */

// Column layout: rounded row cards, two side by side once the list itself is this wide.
const COLUMN_TWO_UP_MIN_WIDTH = 840
// Card layout: tiles at least this wide, up to three per row.
const TILE_MIN_WIDTH = 240
const TILE_MAX_COLUMNS = 3
const LIST_GRID_GAP = 12
// (A row card's excerpt shows only once its text column is 560px wide: a CSS container query in
// ArticleRowCard.css.)
const ROW_THUMBNAIL_SIZE = 104
const ROW_THUMBNAIL_SIZE_COMPACT = 88

const toWidth = (value) => {
  const width = Number(value)
  return Number.isFinite(width) && width > 0 ? width : 0
}

/** Row cards per row in the Column layout for a list of this width (border box, px). */
export const getColumnLayoutColumns = (listWidth) =>
  toWidth(listWidth) >= COLUMN_TWO_UP_MIN_WIDTH ? 2 : 1

/** Tiles per row in the Card layout for this much room for tiles (content box, px). */
export const getTileColumns = (availableWidth) => {
  const columns = Math.floor(
    (toWidth(availableWidth) + LIST_GRID_GAP) / (TILE_MIN_WIDTH + LIST_GRID_GAP),
  )
  return Math.max(1, Math.min(TILE_MAX_COLUMNS, columns))
}

/**
 * Entries per virtual row. `listWidth` is the list's border box, `availableWidth` the room left
 * inside its padding. A window spanning a vertical fold (two side-by-side segments) always gets
 * one column per half, so no card ever sits in the hinge.
 */
export const getListColumns = ({ availableWidth, layout, listWidth, spansFold = false }) => {
  if (layout === "column") {
    return spansFold ? 2 : getColumnLayoutColumns(listWidth)
  }
  if (layout === "card") {
    return spansFold ? 2 : getTileColumns(availableWidth)
  }
  return 1
}

/** The square row thumbnail's side: smaller on phones. */
export const getRowThumbnailSize = (isCompact) =>
  isCompact ? ROW_THUMBNAIL_SIZE_COMPACT : ROW_THUMBNAIL_SIZE

const getEntryTime = (entry) => {
  const time = Date.parse(entry?.published_at ?? "")
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY
}

const getEntryImage = (entry) =>
  entry?.coverSource ??
  entry?.coverCardCandidates?.find?.(({ src }) => src)?.src ??
  entry?.coverCandidates?.find?.(({ src }) => src)?.src ??
  null

/**
 * The hero image of a folder or feed header: the newest entry in the list that has an image.
 * Returns { entryId, src } or null when no entry has one.
 */
export const pickHeroImage = (entries) => {
  let best = /** @type {{ entryId: string | number, src: string, time: number } | null} */ (null)
  for (const entry of entries ?? []) {
    const src = getEntryImage(entry)
    if (src && (!best || getEntryTime(entry) > best.time)) {
      best = { entryId: entry.id, src, time: getEntryTime(entry) }
    }
  }
  return best ? { entryId: best.entryId, src: best.src } : null
}

/**
 * The control rail (a floating column of round buttons on the trailing edge) replaces the header
 * buttons and the bottom bar in every window that is not a phone held upright.
 */
export const isRailWindowClass = (windowClass) => Boolean(windowClass) && windowClass !== "COMPACT"
