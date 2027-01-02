/**
 * Morning Edition desk (laptop) posture: the top half shows the story, the bottom half is the
 * control deck. A real horizontal fold (Viewport Segments API: two segments stacked top and bottom)
 * decides on its own; without one, a remembered "Desk mode" toggle splits any landscape window at
 * least DESK_MIN_WIDTH wide (both Surface Duo screens). Pure functions: no DOM access here except
 * through the window-like object passed in.
 */

export const DESK_MIN_WIDTH = 600

// Which half of the desk holds the control deck (the setting); the stories take the other half.
export const DESK_CONTROLS_POSITIONS = Object.freeze(["bottom", "top"])

/** True when the deck goes on the top half (and the stories below it). */
export const isDeskSwapped = (position) => position === "top"

const EPSILON = 1

const toRect = ({ x, y, width, height }) => ({
  x: Number(x),
  y: Number(y),
  width: Number(width),
  height: Number(height),
})

/** window.viewport.segments as plain rects, or null where the API is missing. */
export const readViewportSegments = (win) => {
  const segments = win?.viewport?.segments
  if (!segments || typeof segments.length !== "number") {
    return null
  }
  return Array.from(segments, (segment) => toRect(segment))
}

/**
 * Two segments stacked vertically (a horizontal hinge): the top segment's height, the hinge band
 * (where nothing interactive may sit) and the bottom segment. Null for anything else.
 */
export const detectHorizontalFold = (segments) => {
  if (!Array.isArray(segments) || segments.length !== 2) {
    return null
  }
  const [top, bottom] = segments
    .map((segment) => toRect(segment))
    .toSorted((first, second) => first.y - second.y)
  const topBottom = top.y + top.height
  const isStacked =
    Math.abs(top.x - bottom.x) < EPSILON &&
    Math.abs(top.width - bottom.width) < EPSILON &&
    bottom.y >= topBottom - EPSILON
  if (!isStacked) {
    return null
  }
  return {
    topHeight: top.height,
    hingeTop: topBottom,
    hingeHeight: Math.max(0, bottom.y - topBottom),
    bottomTop: bottom.y,
    bottomHeight: bottom.height,
  }
}

/**
 * Two segments side by side (a vertical hinge, the open book): the left segment's width, the
 * hinge band between them and the right segment. Catch up lays a two-page spread across them.
 * Null for anything else.
 */
export const detectVerticalFold = (segments) => {
  if (!Array.isArray(segments) || segments.length !== 2) {
    return null
  }
  const [left, right] = segments
    .map((segment) => toRect(segment))
    .toSorted((first, second) => first.x - second.x)
  const leftRight = left.x + left.width
  const isSideBySide =
    Math.abs(left.y - right.y) < EPSILON &&
    Math.abs(left.height - right.height) < EPSILON &&
    right.x >= leftRight - EPSILON
  if (!isSideBySide) {
    return null
  }
  return {
    leftWidth: left.width,
    hingeLeft: leftRight,
    hingeWidth: Math.max(0, right.x - leftRight),
    rightLeft: right.x,
    rightWidth: right.width,
  }
}

const isLandscapeDesk = ({ width, height }) => width > height && width >= DESK_MIN_WIDTH

/**
 * "fold" (lay out on the real segments), "toggle" (the remembered split) or null (normal view).
 * An open book (a vertical fold) is read as a spread, never as a desk.
 */
export const resolveDeskMode = ({ fold, preferred, spread, width, height }) => {
  if (fold) {
    return "fold"
  }
  return preferred && !spread && isLandscapeDesk({ width, height }) ? "toggle" : null
}

/** The header toggle: only in landscape ≥ 600, and not when a real fold already decides. */
export const canOfferDeskToggle = ({ fold, spread, width, height }) =>
  !fold && !spread && isLandscapeDesk({ width, height })

const FOLD_GUTTER = 10

// A vertical hinge (two side-by-side segments, real or the synthetic open book) the list's content
// crosses: { left, gap } puts a two-up grid's gap over it, or null. Only when the list itself crosses
// the hinge: a list docked in the left page beside the reader is clear of it. Stacked segments
// (laptop posture) are not one.
export const getFoldGrid = ({ contentLeft, contentRight, hinge }) => {
  const spansFold = Boolean(
    hinge && hinge.hingeLeft > contentLeft + 120 && contentRight > hinge.rightLeft + 120,
  )
  return spansFold
    ? {
        left: Math.round(hinge.hingeLeft - contentLeft - FOLD_GUTTER),
        gap: Math.round(hinge.hingeWidth + FOLD_GUTTER * 2),
      }
    : null
}
