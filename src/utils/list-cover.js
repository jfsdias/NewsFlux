// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { EDITORIAL_IMAGE_CLASSES, EDITORIAL_MODULES } from "./editorial-layout.js"

const COVER_ROUTES = new Set(["category", "feed"])

/**
 * The story whose photo becomes the cover of a phone's list of one source or one folder: the first
 * one shown, and only when its photo is large enough to lead. Any other story further down is never
 * promoted for its photo: the list then simply opens without a cover. A story that was already read
 * when the list was laid out is a text-only line, so it is not a cover either.
 *
 * @param {object} params
 * @param {string} [params.filterString] - A search is a list of results, not a source's front page.
 * @param {string} params.infoFrom - Where the list comes from (contentState.infoFrom).
 * @param {boolean} params.isCompact - Phone windows: the wide ones have their own list hero.
 * @param {boolean} params.isFoldPaired - Rows in pairs, one per page of an open book.
 * @param {Array<any>} params.rows - The editorial rows, in display order.
 * @returns {string | null} The key of the row that carries the cover.
 */
const pickListCover = ({ filterString, infoFrom, isCompact, isFoldPaired, rows }) => {
  if (!isCompact || isFoldPaired || filterString?.trim() || !COVER_ROUTES.has(infoFrom)) {
    return null
  }
  const first = rows.find((row) => row.type !== EDITORIAL_MODULES.SECTION)
  return first?.entry &&
    first.type !== EDITORIAL_MODULES.BRIEF &&
    first.image === EDITORIAL_IMAGE_CLASSES.STRONG
    ? first.key
    : null
}

export default pickListCover
