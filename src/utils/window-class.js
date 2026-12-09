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
 * Whether the list and the reader fit side by side: the window width minus the navigation beside
 * the content (medium rail, expanded desktop sidebar) is at least SPLIT_VIEW_MIN_CONTENT_WIDTH.
 * That is 1340px with the sidebar and 1100px with the sidebar collapsed. MEDIUM windows (under
 * 993px, with the rail) never split: the open Duo (951x669) opens the reader full size.
 *
 * @param {{width: number, windowClass: string, sidebarCollapsed?: boolean}} layout
 * @returns {boolean}
 */
export const isSplitViewWidth = ({ width, windowClass, sidebarCollapsed = false }) =>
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
