/**
 * The open book without the Viewport Segments API: a synthetic vertical fold for a foldable phone
 * opened flat in landscape (the iPhone Duo: 951x669 CSS px, the crease at x = 475.5) whose browser
 * (WebKit) reports no segments. Pure functions: the window-like object is passed in.
 *
 * The heuristic only applies when every condition holds, so it never fires on an iPad, a Mac or a
 * Split View window:
 * - the browser exposes no Viewport Segments API (where it does, the real segments decide);
 * - a touch screen;
 * - landscape (the window wider than tall);
 * - the window covers the screen: its width matches the screen's long side (within
 *   SCREEN_WIDTH_TOLERANCE) and its height at most BROWSER_CHROME_ALLOWANCE short of the short side
 *   (Safari's toolbars; a home-screen app covers it exactly). Split View and Slide Over windows do
 *   not cover the screen;
 * - a screen whose long side is BOOK_FOLD_LONG_MIN..BOOK_FOLD_LONG_MAX and whose short side is
 *   BOOK_FOLD_SHORT_MIN..BOOK_FOLD_SHORT_MAX. Every iPad is outside: the 1024x768 ones have a short
 *   side of 768, and the mini's long side is 1133. A Mac has no touch screen.
 *
 * iOS reports `screen.width`/`screen.height` in portrait whatever the rotation, so the screen's
 * sides are compared long to long and short to short.
 */

import { readViewportSegments } from "./desk-posture.js" // eslint-disable-line import/extensions

export const BOOK_FOLD_LONG_MIN = 880
export const BOOK_FOLD_LONG_MAX = 1100
export const BOOK_FOLD_SHORT_MIN = 600
export const BOOK_FOLD_SHORT_MAX = 760
export const SCREEN_WIDTH_TOLERANCE = 2
export const BROWSER_CHROME_ALLOWANCE = 96

const isBetween = (value, min, max) => value >= min && value <= max

/** Whether the browser exposes the Viewport Segments API (`window.viewport.segments`). */
export const hasViewportSegmentsApi = (win) =>
  Boolean(win?.viewport && typeof win.viewport === "object" && "segments" in win.viewport)

/** A touch screen: a coarse pointer anywhere or a touch point. */
export const hasTouchscreen = (win) =>
  Boolean(
    win?.matchMedia?.("(any-pointer: coarse)")?.matches ||
    Number(win?.navigator?.maxTouchPoints) > 0,
  )

/**
 * @param {{ segmentsApi: boolean, touch: boolean, width: number, height: number,
 *   screenWidth: number, screenHeight: number }} window the window's size and its screen's
 * @returns {boolean} whether the window is a foldable opened flat in landscape, full screen
 */
export const isBookFoldWindow = ({
  segmentsApi,
  touch,
  width,
  height,
  screenWidth,
  screenHeight,
}) => {
  if (segmentsApi || !touch) {
    return false
  }
  const w = Number(width)
  const h = Number(height)
  const screenLong = Math.max(Number(screenWidth), Number(screenHeight))
  const screenShort = Math.min(Number(screenWidth), Number(screenHeight))
  if (![w, h, screenLong, screenShort].every((value) => Number.isFinite(value) && value > 0)) {
    return false
  }
  if (w <= h) {
    return false
  }
  if (
    !isBetween(screenLong, BOOK_FOLD_LONG_MIN, BOOK_FOLD_LONG_MAX) ||
    !isBetween(screenShort, BOOK_FOLD_SHORT_MIN, BOOK_FOLD_SHORT_MAX)
  ) {
    return false
  }
  const coversWidth = Math.abs(w - screenLong) <= SCREEN_WIDTH_TOLERANCE
  const coversHeight =
    h <= screenShort + SCREEN_WIDTH_TOLERANCE && screenShort - h <= BROWSER_CHROME_ALLOWANCE
  return coversWidth && coversHeight
}

const toSegment = (x, width, height) => ({ x, y: 0, width, height })

/**
 * Two side-by-side segments that meet in the middle of the window (a seamless crease, no hinge
 * band), as plain rects like readViewportSegments gives for the API's.
 */
export const syntheticFoldSegments = ({ width, height }) => {
  const half = Number(width) / 2
  return [toSegment(0, half, Number(height)), toSegment(half, Number(width) - half, Number(height))]
}

const describeWindow = (win) => ({
  segmentsApi: hasViewportSegmentsApi(win),
  touch: hasTouchscreen(win),
  width: win?.innerWidth,
  height: win?.innerHeight,
  screenWidth: win?.screen?.width,
  screenHeight: win?.screen?.height,
})

/**
 * The window's segments as plain rects ({ x, y, width, height }): the API's where it exists, the
 * synthetic fold where the heuristic applies, otherwise (one segment, no fold) null. The detectors in desk-posture.js
 * read either.
 *
 * @returns {{ segments: Array<object>, synthetic: boolean } | null}
 */
export const readWindowSegments = (win) => {
  if (hasViewportSegmentsApi(win)) {
    const segments = readViewportSegments(win)
    return segments?.length >= 2 ? { segments, synthetic: false } : null
  }
  const description = describeWindow(win)
  return isBookFoldWindow(description)
    ? { segments: syntheticFoldSegments(description), synthetic: true }
    : null
}

/** Whether the current window gets the synthetic fold (see isBookFoldWindow). */
export const isSyntheticBookFold = (win) => isBookFoldWindow(describeWindow(win))
