/**
 * The open book without the Viewport Segments API: a synthetic vertical fold for the iPhone Duo (a
 * foldable iPhone) opened flat in landscape: 951x669 CSS px, the crease at x = 475.5, in WebKit,
 * which reports no segments. Pure functions: the window-like object is passed in.
 *
 * The synthetic fold is for that one device. It applies only when every condition holds, so an iPad,
 * a Mac, an Android phone or tablet, an ordinary touch screen and a Split View window never get it:
 * - the browser exposes no Viewport Segments API (where it does, the real segments decide);
 * - an iPhone: the user agent (or navigator.platform) says iPhone, and not Android. An iPad reports
 *   "Macintosh" or "iPad", an Android device "Android", a desktop browser neither;
 * - a touch screen;
 * - landscape (the window wider than tall);
 * - the Duo's screen: DUO_SCREEN_LONG x DUO_SCREEN_SHORT, within SCREEN_WIDTH_TOLERANCE. No other
 *   iPhone comes near (the widest, a Pro Max, is 440 wide in portrait), and an ordinary 951x720
 *   touch screen is not the Duo's;
 * - the window covers the screen: its width matches the screen's long side (within
 *   SCREEN_WIDTH_TOLERANCE) and its height at most BROWSER_CHROME_ALLOWANCE short of the short side
 *   (Safari's toolbars; a home-screen app covers it exactly). Split View and Slide Over windows do
 *   not cover the screen.
 *
 * iOS reports `screen.width`/`screen.height` in portrait whatever the rotation, so the screen's
 * sides are compared long to long and short to short.
 */

import { readViewportSegments } from "./desk-posture.js" // eslint-disable-line import/extensions

// The iPhone Duo's screen in CSS px (the owner's capture of 2026-12-18).
export const DUO_SCREEN_LONG = 951
export const DUO_SCREEN_SHORT = 669
export const SCREEN_WIDTH_TOLERANCE = 2
export const BROWSER_CHROME_ALLOWANCE = 96

const isNear = (value, target) => Math.abs(value - target) <= SCREEN_WIDTH_TOLERANCE

// The half-open fold the Android app reports: `{ axis, bounds }`, or null. A foldable held flat is one
// surface, as the Viewport Segments API has it.
let nativeFold = null

/** Keeps the phone app's fold posture (docs/native-bridge.md); true when it changed. */
export const setNativeFold = (posture) => {
  const { axis = "", bounds = null } = posture ?? {}
  const next =
    posture?.posture === "half-opened" && bounds && ["vertical", "horizontal"].includes(axis)
      ? { axis, bounds }
      : null
  const changed = JSON.stringify(next) !== JSON.stringify(nativeFold)
  nativeFold = next
  return changed
}

const nativeFoldSegments = ({ axis, bounds }, { width, height }) => {
  if (axis === "vertical") {
    return bounds.left > 0 && bounds.right < width
      ? [
          { x: 0, y: 0, width: bounds.left, height },
          { x: bounds.right, y: 0, width: width - bounds.right, height },
        ]
      : null
  }
  return bounds.top > 0 && bounds.bottom < height
    ? [
        { x: 0, y: 0, width, height: bounds.top },
        { x: 0, y: bounds.bottom, width, height: height - bounds.bottom },
      ]
    : null
}

/** Whether the browser exposes the Viewport Segments API (`window.viewport.segments`). */
export const hasViewportSegmentsApi = (win) =>
  Boolean(win?.viewport && typeof win.viewport === "object" && "segments" in win.viewport)

/**
 * An iPhone: "iPhone" in the user agent or the platform, never an Android device. An iPad (which
 * reports "Macintosh" or "iPad") is not one.
 */
export const isIPhone = (win) => {
  const userAgent = String(win?.navigator?.userAgent ?? "")
  const platform = String(win?.navigator?.platform ?? "")
  if (/android/i.test(userAgent)) {
    return false
  }
  return /\biPhone\b/.test(userAgent) || platform === "iPhone"
}

/** A touch screen: a coarse pointer anywhere or a touch point. */
export const hasTouchscreen = (win) =>
  Boolean(
    win?.matchMedia?.("(any-pointer: coarse)")?.matches ||
    Number(win?.navigator?.maxTouchPoints) > 0,
  )

/**
 * @param {{ segmentsApi: boolean, iPhone: boolean, touch: boolean, width: number,
 *   height: number, screenWidth: number, screenHeight: number }} window the window's size, its
 *   screen's and the device's signals
 * @returns {boolean} whether the window is the iPhone Duo opened flat in landscape, full screen
 */
export const isBookFoldWindow = ({
  segmentsApi,
  iPhone,
  touch,
  width,
  height,
  screenWidth,
  screenHeight,
}) => {
  if (segmentsApi || !iPhone || !touch) {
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
  if (!isNear(screenLong, DUO_SCREEN_LONG) || !isNear(screenShort, DUO_SCREEN_SHORT)) {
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
  iPhone: isIPhone(win),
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
  const reported = hasViewportSegmentsApi(win) ? readViewportSegments(win) : null
  if (reported?.length >= 2) {
    return { segments: reported, synthetic: false }
  }
  if (nativeFold) {
    const segments = nativeFoldSegments(nativeFold, {
      width: Number(win?.innerWidth),
      height: Number(win?.innerHeight),
    })
    return segments ? { segments, synthetic: false } : null
  }
  if (hasViewportSegmentsApi(win)) {
    return null
  }
  const description = describeWindow(win)
  return isBookFoldWindow(description)
    ? { segments: syntheticFoldSegments(description), synthetic: true }
    : null
}

/** Whether the current window gets the synthetic fold (see isBookFoldWindow). */
export const isSyntheticBookFold = (win) => isBookFoldWindow(describeWindow(win))
