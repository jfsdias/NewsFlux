// Pure rules for the list-row swipe (touch only). A row swipes both ways: by default a drag toward
// the left marks the story read (or unread again) and a drag toward the right saves it for later
// (the star, the app's "Later"); Settings › Reading can swap the sides. A release past the
// distance threshold, or a quick flick past a shorter one, commits; anything else springs back.
// Everything here is unit-tested; the hook only wires pointer events to these decisions.

// Movement before the gesture picks an axis; under this, a press can still be a tap or long-press.
const SWIPE_AXIS_LOCK_PX = 12
// A horizontal swipe must clearly dominate the vertical movement, so list scrolling always wins.
const SWIPE_AXIS_RATIO = 1.5
// Touches that start this close to either screen edge belong to the system back gesture and the
// navigation rail.
export const SWIPE_EDGE_GUARD_PX = 24
// Distance that commits on release at any speed.
export const SWIPE_COMMIT_PX = 72
// A flick commits from a shorter distance when it is fast enough (px per ms, toward the drag).
export const SWIPE_FLING_MIN_PX = 48
export const SWIPE_FLING_VELOCITY = 0.5

export const SWIPE_ACTIONS = Object.freeze({ STATUS: "status", STAR: "star" })

// The setting: what a swipe toward the left does. The right side always does the other action.
export const SWIPE_LEFT_ACTIONS = Object.freeze(["read", "later"])
export const DEFAULT_SWIPE_LEFT_ACTION = "read"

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
  return absX >= absY * SWIPE_AXIS_RATIO ? "horizontal" : "vertical"
}

/**
 * Whether a touch may start a row swipe: never within the guard of either screen edge.
 *
 * @param {{ clientX: number }} point
 * @param {number} [viewportWidth] - Window width; without it only the left edge is guarded.
 */
export const canStartSwipe = ({ clientX }, viewportWidth) => {
  if (!(clientX > SWIPE_EDGE_GUARD_PX)) {
    return false
  }
  const width = Number(viewportWidth)
  return !(width > 0) || clientX < width - SWIPE_EDGE_GUARD_PX
}

/**
 * The action each side does: `{ left, right }`, from the setting (what a swipe left does).
 *
 * @param {boolean} swapped - True when a swipe left saves for later.
 */
export const getSwipeSideActions = (swapped) =>
  swapped
    ? { left: SWIPE_ACTIONS.STAR, right: SWIPE_ACTIONS.STATUS }
    : { left: SWIPE_ACTIONS.STATUS, right: SWIPE_ACTIONS.STAR }

export const isSwipeSwapped = (swipeLeftAction) => swipeLeftAction === "later"

/** The action a drag in this direction would do (dx < 0 is leftward), or null with no movement. */
export const getSwipeDirectionAction = (dx, swapped) => {
  if (!dx) {
    return null
  }
  const sides = getSwipeSideActions(swapped)
  return dx < 0 ? sides.left : sides.right
}

/**
 * The decision on release: which action commits, or null to spring back.
 *
 * Commits when the row travelled SWIPE_COMMIT_PX, or SWIPE_FLING_MIN_PX with a flick of at least
 * SWIPE_FLING_VELOCITY in the same direction. A drag that turned mostly vertical never commits.
 *
 * @param {{ dx: number, dy?: number, velocity?: number, swapped?: boolean }} gesture - dx and dy
 *   from the press; velocity in px/ms along x, signed like dx.
 * @returns {"status" | "star" | null}
 */
export const decideSwipe = ({ dx, dy = 0, velocity = 0, swapped = false }) => {
  const distance = Math.abs(Number(dx) || 0)
  if (distance === 0 || Math.abs(Number(dy) || 0) > distance) {
    return null
  }
  const speed = Number(velocity) || 0
  const flickedSameWay =
    Math.sign(speed) === Math.sign(dx) && Math.abs(speed) >= SWIPE_FLING_VELOCITY
  const commits = distance >= SWIPE_COMMIT_PX || (distance >= SWIPE_FLING_MIN_PX && flickedSameWay)
  return commits ? getSwipeDirectionAction(dx, swapped) : null
}

/**
 * The action the indicator shows as armed while the finger is still down (distance only: the
 * flick is known only on release).
 */
export const resolveArmedSwipeAction = ({ offset, swapped = false }) =>
  Math.abs(Number(offset) || 0) >= SWIPE_COMMIT_PX ? getSwipeDirectionAction(offset, swapped) : null

/**
 * Follows the finger both ways, with resistance past most of the row width so the row never
 * leaves the screen.
 */
export const clampSwipeOffset = (dx, rowWidth) => {
  const value = Number(dx) || 0
  if (value === 0) {
    return 0
  }
  const limit = Math.max(0, Number(rowWidth) || 0) * 0.85
  const distance = Math.abs(value)
  if (limit === 0 || distance <= limit) {
    return value
  }
  return Math.sign(value) * (limit + (distance - limit) * 0.25)
}

/**
 * Release speed along x in px/ms from recent samples ({ x, t }), over the last `windowMs`.
 */
export const computeSwipeVelocity = (samples, windowMs = 100) => {
  if (!Array.isArray(samples) || samples.length < 2) {
    return 0
  }
  const last = samples.at(-1)
  let first = samples[0]
  for (const sample of samples) {
    if (last.t - sample.t <= windowMs) {
      first = sample
      break
    }
  }
  if (first === last) {
    first = samples.at(-2)
  }
  const elapsed = last.t - first.t
  return elapsed > 0 ? (last.x - first.x) / elapsed : 0
}

/**
 * The entry as it will be after the action: what the indicator and Undo describe.
 */
export const getSwipeResult = (action, entry) =>
  action === SWIPE_ACTIONS.STAR
    ? { kind: SWIPE_ACTIONS.STAR, value: !entry.starred }
    : { kind: SWIPE_ACTIONS.STATUS, value: entry.status === "unread" ? "read" : "unread" }

/**
 * Localisation keys for the indicator behind the row and the confirmation with Undo. The star is
 * named as the app's "Later" here, as in Catch up and the reader.
 */
export const getSwipeLabelKeys = (action, entry) => {
  const result = getSwipeResult(action, entry)
  if (result.kind === SWIPE_ACTIONS.STAR) {
    return result.value
      ? { indicator: "article_list.swipe_later", done: "article_list.swipe_saved_later" }
      : { indicator: "article_list.swipe_later_remove", done: "article_list.swipe_removed_later" }
  }
  return result.value === "read"
    ? { indicator: "article_card.mark_as_read_tooltip", done: "article_list.swipe_marked_read" }
    : {
        indicator: "article_card.mark_as_unread_tooltip",
        done: "article_list.swipe_marked_unread",
      }
}
