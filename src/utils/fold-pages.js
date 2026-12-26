// The editorial list across a vertical fold: its rows fill the left page, then the right one, so a
// tall lead has as many rows beside it as fit instead of one row and a hole under it. The order of
// the stories never changes. See docs/design/EDITORIAL_LIST_LAYOUT.md.

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { EDITORIAL_IMAGE_CLASSES, EDITORIAL_MODULES } from "./editorial-layout.js"

// Approximate heights on a page about 370 px wide, only to balance the two pages.
const HEIGHTS = Object.freeze({
  [EDITORIAL_MODULES.BRIEF]: 76,
  [EDITORIAL_MODULES.LEAD]: 430,
  [EDITORIAL_MODULES.MEDIUM]: 186,
  [EDITORIAL_MODULES.PAIR]: 270,
  [EDITORIAL_MODULES.ROW]: 112,
})
const TEXT_LEAD_HEIGHT = 200
// A story this much taller than the one before it goes under it, not beside it.
const MUCH_TALLER = 150

/** @param {EditorialRow} row */
const getHeight = ({ image, type }) =>
  type === EDITORIAL_MODULES.LEAD && image === EDITORIAL_IMAGE_CLASSES.NONE
    ? TEXT_LEAD_HEIGHT
    : HEIGHTS[type]

/** @typedef {{ type: string, image?: string }} EditorialRow */

/**
 * Whether one more row on the right page leaves the two pages closer in height than they are.
 *
 * @param {number[]} heights
 * @param {number} height
 */
const isCloser = ([left, right], height) => Math.abs(right + height - left) < Math.abs(left - right)

/**
 * A story that waited under another for the right page to fill, when nothing came to fill it: the two
 * stand side by side.
 *
 * @param {EditorialRow[][]} spread
 */
const closeSpread = (spread) => {
  if (spread.length === 1 && spread[0].length > 1) {
    spread.push(spread[0].splice(-1))
  }
}

/**
 * Groups editorial rows into spreads: one or two pages, each a list of rows. A day label stands
 * alone, and what follows it starts a new spread. Rows that arrive later (the next page of the list)
 * only ever change the last spread or start another: the ones before it stay as they are.
 *
 * @param {EditorialRow[]} rows
 * @returns {{ items: EditorialRow[][][], indices: number[] }} `indices`: each row's spread.
 */
const layOutFoldPages = (rows) => {
  /** @type {EditorialRow[][][]} */
  const items = []
  /** @type {number[]} */
  const indices = []
  /** @type {EditorialRow[][]} */
  let spread = []
  /** @type {number[]} */
  let heights = []

  for (const row of rows) {
    if (row.type === EDITORIAL_MODULES.SECTION) {
      closeSpread(spread)
      items.push([[row]])
      spread = []
    } else {
      const height = getHeight(row)
      const isFirstPageOpen = spread.length === 1
      if (isFirstPageOpen && height - heights[0] > MUCH_TALLER) {
        spread[0].push(row)
        heights[0] += height
      } else if (isFirstPageOpen) {
        spread.push([row])
        heights.push(height)
      } else if (spread.length === 2 && isCloser(heights, height)) {
        spread[1].push(row)
        heights[1] += height
      } else {
        spread = [[row]]
        heights = [height]
        items.push(spread)
      }
    }
    indices.push(items.length - 1)
  }
  closeSpread(spread)
  return { items, indices }
}

export default layOutFoldPages
