export const WINDOW_CLASSES = Object.freeze({
  COMPACT: "COMPACT",
  MEDIUM: "MEDIUM",
  DESKTOP: "DESKTOP",
})

/**
 * Classifies a window viewport into one of the frozen NAV-VISUAL window classes:
 * - COMPACT: width < 600px AND height >= 480px
 * - MEDIUM: (600px <= width < 993px) OR (width < 600px AND height < 480px)
 * - DESKTOP: width >= 993px
 *
 * (Note: 884x1104 is classified as MEDIUM; EXPANDED is not a navigation class).
 *
 * @param {number|{width: number, height: number}} dimensionsOrWidth
 * @param {number} [maybeHeight]
 * @returns {string} One of WINDOW_CLASSES (COMPACT, MEDIUM, DESKTOP)
 */
export const classifyWindowClass = (dimensionsOrWidth, maybeHeight) => {
  let width
  let height

  if (typeof dimensionsOrWidth === "object" && dimensionsOrWidth !== null) {
    width = dimensionsOrWidth.width
    height = dimensionsOrWidth.height
  } else {
    width = dimensionsOrWidth
    height = maybeHeight
  }

  const w = Number(width)
  const h = Number(height)

  if (w >= 993) {
    return WINDOW_CLASSES.DESKTOP
  }

  if (w < 600 && h >= 480) {
    return WINDOW_CLASSES.COMPACT
  }

  return WINDOW_CLASSES.MEDIUM
}

/**
 * Whether a resize is only the on-screen keyboard. The Android app's window ends above it: a closed
 * Fold goes from 475x751 to 475x418, which is no longer a phone's size, and the change of layout
 * would take away the very field the reader has just tapped.
 *
 * @param {{ width: number, height: number }} before
 * @param {{ width: number, height: number }} after
 * @param {boolean} typing A text field has the focus on a touch screen.
 */
export const isKeyboardResize = (before, after, typing) =>
  typing && after.width === before.width && after.height < before.height

export const isCompactClass = (windowClass) => windowClass === WINDOW_CLASSES.COMPACT
export const isMediumClass = (windowClass) => windowClass === WINDOW_CLASSES.MEDIUM
export const isDesktopClass = (windowClass) => windowClass === WINDOW_CLASSES.DESKTOP

export const DESKTOP_SIDEBAR_WIDTH = 240
export const MEDIUM_RAIL_WIDTH = 80
// List and reader sit side by side once the content beside the navigation is this wide. Below
// that both panes are cramped, so the reader opens full size, as on a phone.
export const SPLIT_VIEW_MIN_CONTENT_WIDTH = 1100

const getNavigationWidth = (windowClass, sidebarCollapsed) => {
  if (windowClass === WINDOW_CLASSES.DESKTOP) {
    return sidebarCollapsed ? 0 : DESKTOP_SIDEBAR_WIDTH
  }
  return windowClass === WINDOW_CLASSES.MEDIUM ? MEDIUM_RAIL_WIDTH : 0
}

/**
 * Whether the list and the reader sit side by side: the window width minus the navigation beside
 * the content (medium rail, expanded desktop sidebar) is at least SPLIT_VIEW_MIN_CONTENT_WIDTH.
 * That is 1340px with the sidebar and 1100px with the sidebar collapsed.
 *
 * A MEDIUM window (under 993px, with the rail) splits only on an open book: a vertical fold, real
 * (Viewport Segments API) or synthetic (utils/book-fold.js, the iPhone Duo open flat in landscape).
 * Then the rail and the list fill the left page and the reader the right one, the divider on the
 * crease; each pane is a phone-sized page (decision of 2026-12-18, reversing #410 for that device).
 * Without a fold, a MEDIUM window (951x669 in a browser without the heuristic) opens the reader
 * full size, as on a phone.
 *
 * @param {{width: number, windowClass: string, sidebarCollapsed?: boolean,
 *   bookFold?: object | null}} layout `bookFold` is the vertical fold, if any
 * @returns {boolean}
 */
export const isSplitViewWidth = ({
  width,
  windowClass,
  sidebarCollapsed = false,
  bookFold = null,
}) =>
  (Boolean(bookFold) && windowClass === WINDOW_CLASSES.MEDIUM) ||
  Number(width) - getNavigationWidth(windowClass, sidebarCollapsed) >= SPLIT_VIEW_MIN_CONTENT_WIDTH

/**
 * Whether controls get touch sizing (44pt targets, 8pt gaps). A coarse primary pointer always
 * qualifies, and so do the COMPACT and MEDIUM classes: the open Duo and other foldables are
 * touch devices even when a browser reports a fine pointer. Only DESKTOP with a fine pointer
 * keeps the dense desktop controls.
 *
 * @param {{ windowClass: string, hasCoarsePointer: boolean }} params
 * @returns {boolean}
 */
export const isTouchUi = ({ hasCoarsePointer, windowClass }) =>
  Boolean(hasCoarsePointer) || windowClass !== WINDOW_CLASSES.DESKTOP
