// Pure rules for the list-row swipe (touch only): drag a row toward the start edge; a short swipe
// toggles read/unread, a long one toggles the star. Everything here is unit-tested; the hook only
// wires pointer events to these decisions.

// Movement before the gesture picks an axis; under this, a press can still be a tap or long-press.
const SWIPE_AXIS_LOCK_PX = 12
// A horizontal swipe must clearly dominate the vertical movement, so list scrolling always wins.
const SWIPE_AXIS_RATIO = 1.5
// Touches that start this close to the left screen edge belong to the system back gesture.
export const SWIPE_EDGE_GUARD_PX = 24
export const SWIPE_SHORT_THRESHOLD_PX = 72
const SWIPE_LONG_MIN_PX = 168
const SWIPE_LONG_RATIO = 0.5

export const SWIPE_ACTIONS = Object.freeze({ STATUS: "status", STAR: "star" })

/**
 * Decides which axis a touch has committed to.
 *
 * @param {{ dx: number, dy: number }} movement - Offset from the pointer-down position.
 * @returns {"pending" | "horizontal" | "vertical"}
 */
export const resolveSwipeAxis = ({ dx, dy }) => {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (Math.max(absX, absY) < SWIPE_AXIS_LOCK_PX) {
    return "pending"
  }
  // Only a drag toward the start edge (leftward) is a row swipe; anything else stays native.
  if (dx < 0 && absX >= absY * SWIPE_AXIS_RATIO) {
    return "horizontal"
  }
  return "vertical"
}

export const canStartSwipe = ({ clientX }) => clientX > SWIPE_EDGE_GUARD_PX

/**
 * Distance from which a release toggles the star, scaled to the row so it stays reachable on the
 * closed Fold and deliberate on the open one.
 */
export const getLongSwipeThreshold = (rowWidth) =>
  Math.max(SWIPE_LONG_MIN_PX, Math.round((Number(rowWidth) || 0) * SWIPE_LONG_RATIO))

/**
 * The action a release at this offset would commit, or null when it should spring back.
 *
 * @param {{ offset: number, rowWidth: number }} params - offset is negative while dragging left.
 */
export const resolveSwipeAction = ({ offset, rowWidth }) => {
  const distance = Math.max(0, -Number(offset) || 0)
  if (distance >= getLongSwipeThreshold(rowWidth)) {
    return SWIPE_ACTIONS.STAR
  }
  if (distance >= SWIPE_SHORT_THRESHOLD_PX) {
    return SWIPE_ACTIONS.STATUS
  }
  return null
}

/**
 * Follows the finger toward the start edge only, with resistance past the row width so the row
 * never leaves the screen.
 */
export const clampSwipeOffset = (dx, rowWidth) => {
  if (!(dx < 0)) {
    return 0
  }
  const limit = Math.max(0, Number(rowWidth) || 0) * 0.85
  const distance = -dx
  if (limit === 0 || distance <= limit) {
    return dx
  }
  return -(limit + (distance - limit) * 0.25)
}

/**
 * The entry as it will be after the action: what the indicator and Undo describe.
 */
export const getSwipeResult = (action, entry) =>
  action === SWIPE_ACTIONS.STAR
    ? { kind: SWIPE_ACTIONS.STAR, value: !entry.starred }
    : { kind: SWIPE_ACTIONS.STATUS, value: entry.status === "unread" ? "read" : "unread" }

/**
 * Localisation keys for the indicator behind the row and the confirmation with Undo.
 */
export const getSwipeLabelKeys = (action, entry) => {
  const result = getSwipeResult(action, entry)
  if (result.kind === SWIPE_ACTIONS.STAR) {
    return result.value
      ? { indicator: "article_card.star_tooltip", done: "article_list.swipe_starred" }
      : { indicator: "article_card.unstar_tooltip", done: "article_list.swipe_unstarred" }
  }
  return result.value === "read"
    ? { indicator: "article_card.mark_as_read_tooltip", done: "article_list.swipe_marked_read" }
    : {
        indicator: "article_card.mark_as_unread_tooltip",
        done: "article_list.swipe_marked_unread",
      }
}
