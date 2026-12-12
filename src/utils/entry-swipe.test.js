import assert from "node:assert/strict"
import test from "node:test"

import {
  canStartSwipe,
  clampSwipeOffset,
  computeSwipeVelocity,
  decideSwipe,
  DEFAULT_SWIPE_LEFT_ACTION,
  getSwipeDirectionAction,
  getSwipeLabelKeys,
  getSwipeResult,
  getSwipeSideActions,
  isSwipeSwapped,
  resolveArmedSwipeAction,
  resolveSwipeAxis,
  SWIPE_ACTIONS,
  SWIPE_COMMIT_PX,
  SWIPE_EDGE_GUARD_PX,
  SWIPE_FLING_MIN_PX,
  SWIPE_FLING_VELOCITY,
  SWIPE_LEFT_ACTIONS,
} from "./entry-swipe.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const { STAR, STATUS } = SWIPE_ACTIONS

test("small movements stay pending so taps and long-presses keep working", () => {
  assert.equal(resolveSwipeAxis({ dx: -8, dy: 3 }), "pending")
  assert.equal(resolveSwipeAxis({ dx: 8, dy: -3 }), "pending")
  assert.equal(resolveSwipeAxis({ dx: 0, dy: 0 }), "pending")
})

test("vertical movement always belongs to list scrolling and pull-to-refresh", () => {
  assert.equal(resolveSwipeAxis({ dx: -4, dy: 20 }), "vertical")
  assert.equal(resolveSwipeAxis({ dx: 4, dy: 40 }), "vertical")
  // Diagonal drags that are not clearly horizontal also scroll, either way.
  assert.equal(resolveSwipeAxis({ dx: -20, dy: 16 }), "vertical")
  assert.equal(resolveSwipeAxis({ dx: 20, dy: -16 }), "vertical")
})

test("a clear horizontal drag either way becomes a row swipe", () => {
  assert.equal(resolveSwipeAxis({ dx: -30, dy: 6 }), "horizontal")
  assert.equal(resolveSwipeAxis({ dx: 30, dy: 2 }), "horizontal")
  assert.equal(resolveSwipeAxis({ dx: 30, dy: 20 }), "horizontal")
})

test("touches at either screen edge are left to the back gesture and the rail", () => {
  assert.equal(canStartSwipe({ clientX: SWIPE_EDGE_GUARD_PX }, 466), false)
  assert.equal(canStartSwipe({ clientX: SWIPE_EDGE_GUARD_PX + 1 }, 466), true)
  assert.equal(canStartSwipe({ clientX: 466 - SWIPE_EDGE_GUARD_PX - 1 }, 466), true)
  assert.equal(canStartSwipe({ clientX: 466 - SWIPE_EDGE_GUARD_PX }, 466), false)
  // Without a known width only the left edge is guarded.
  assert.equal(canStartSwipe({ clientX: 900 }), true)
  assert.equal(canStartSwipe({ clientX: 4 }), false)
})

test("by default left marks read and right saves for later; the setting swaps the sides", () => {
  assert.equal(DEFAULT_SWIPE_LEFT_ACTION, "read")
  assert.deepEqual(SWIPE_LEFT_ACTIONS, ["read", "later"])
  assert.equal(isSwipeSwapped("read"), false)
  assert.equal(isSwipeSwapped("later"), true)
  assert.equal(isSwipeSwapped(), false)
  assert.deepEqual(getSwipeSideActions(false), { left: STATUS, right: STAR })
  assert.deepEqual(getSwipeSideActions(true), { left: STAR, right: STATUS })
  assert.equal(getSwipeDirectionAction(-10, false), STATUS)
  assert.equal(getSwipeDirectionAction(10, false), STAR)
  assert.equal(getSwipeDirectionAction(-10, true), STAR)
  assert.equal(getSwipeDirectionAction(10, true), STATUS)
  assert.equal(getSwipeDirectionAction(0, false), null)
})

test("decideSwipe: distance past the threshold commits each way at any speed", () => {
  const cases = [
    [{ dx: -SWIPE_COMMIT_PX }, STATUS],
    [{ dx: SWIPE_COMMIT_PX }, STAR],
    [{ dx: -SWIPE_COMMIT_PX, swapped: true }, STAR],
    [{ dx: SWIPE_COMMIT_PX, swapped: true }, STATUS],
    [{ dx: -300, dy: 30, velocity: 0 }, STATUS],
    [{ dx: 300, dy: -30, velocity: 0 }, STAR],
  ]
  for (const [gesture, expected] of cases) {
    assert.equal(decideSwipe(gesture), expected, JSON.stringify(gesture))
  }
})

test("decideSwipe: short or slow drags spring back", () => {
  assert.equal(decideSwipe({ dx: -(SWIPE_COMMIT_PX - 1) }), null)
  assert.equal(decideSwipe({ dx: SWIPE_COMMIT_PX - 1, velocity: 0.2 }), null)
  assert.equal(decideSwipe({ dx: 0 }), null)
  assert.equal(decideSwipe({ dx: Number.NaN }), null)
  // A flick that is too short never commits, however fast.
  assert.equal(decideSwipe({ dx: -(SWIPE_FLING_MIN_PX - 1), velocity: -3 }), null)
})

test("decideSwipe: a quick flick commits from the shorter distance, only toward the drag", () => {
  assert.equal(decideSwipe({ dx: -SWIPE_FLING_MIN_PX, velocity: -SWIPE_FLING_VELOCITY }), STATUS)
  assert.equal(decideSwipe({ dx: SWIPE_FLING_MIN_PX, velocity: 1.2 }), STAR)
  assert.equal(decideSwipe({ dx: SWIPE_FLING_MIN_PX, velocity: 1.2, swapped: true }), STATUS)
  assert.equal(
    decideSwipe({ dx: -SWIPE_FLING_MIN_PX, velocity: -(SWIPE_FLING_VELOCITY - 0.01) }),
    null,
  )
  // Flicking back toward the start cancels a drag that had not reached the threshold.
  assert.equal(decideSwipe({ dx: -60, velocity: 1.5 }), null)
})

test("decideSwipe: a drag that turned mostly vertical never commits", () => {
  assert.equal(decideSwipe({ dx: -100, dy: 140 }), null)
  assert.equal(decideSwipe({ dx: 100, dy: -101, velocity: 2 }), null)
})

test("the indicator arms only past the commit distance, on the dragged side", () => {
  assert.equal(resolveArmedSwipeAction({ offset: -(SWIPE_COMMIT_PX - 1) }), null)
  assert.equal(resolveArmedSwipeAction({ offset: -SWIPE_COMMIT_PX }), STATUS)
  assert.equal(resolveArmedSwipeAction({ offset: SWIPE_COMMIT_PX }), STAR)
  assert.equal(resolveArmedSwipeAction({ offset: SWIPE_COMMIT_PX, swapped: true }), STATUS)
})

test("the row follows the finger both ways and resists past most of its width", () => {
  assert.equal(clampSwipeOffset(0, 400), 0)
  assert.equal(clampSwipeOffset(30, 400), 30)
  assert.equal(clampSwipeOffset(-100, 400), -100)
  assert.equal(clampSwipeOffset(-340, 400), -340)
  assert.equal(clampSwipeOffset(-380, 400), -350)
  assert.equal(clampSwipeOffset(380, 400), 350)
})

test("release speed comes from the last ~100 ms of samples", () => {
  assert.equal(computeSwipeVelocity([]), 0)
  assert.equal(computeSwipeVelocity([{ t: 0, x: 0 }]), 0)
  const slow = [
    { t: 0, x: 300 },
    { t: 200, x: 260 },
    { t: 400, x: 220 },
  ]
  assert.equal(computeSwipeVelocity(slow), -0.2)
  const flick = [
    { t: 0, x: 300 },
    { t: 500, x: 298 },
    { t: 540, x: 270 },
    { t: 560, x: 250 },
  ]
  assert.equal(computeSwipeVelocity(flick), -0.8)
  assert.equal(
    computeSwipeVelocity([
      { t: 5, x: 1 },
      { t: 5, x: 9 },
    ]),
    0,
  )
})

test("results and labels describe the entry after the action", () => {
  const unread = { status: "unread", starred: false }
  const read = { status: "read", starred: true }
  assert.deepEqual(getSwipeResult(STATUS, unread), { kind: "status", value: "read" })
  assert.deepEqual(getSwipeResult(STATUS, read), { kind: "status", value: "unread" })
  assert.deepEqual(getSwipeResult(STAR, unread), { kind: "star", value: true })
  assert.deepEqual(getSwipeResult(STAR, read), { kind: "star", value: false })

  assert.deepEqual(getSwipeLabelKeys(STATUS, unread), {
    indicator: "article_card.mark_as_read_tooltip",
    done: "article_list.swipe_marked_read",
  })
  assert.equal(getSwipeLabelKeys(STATUS, read).done, "article_list.swipe_marked_unread")
  assert.deepEqual(getSwipeLabelKeys(STAR, unread), {
    indicator: "article_list.swipe_later",
    done: "article_list.swipe_saved_later",
  })
  assert.deepEqual(getSwipeLabelKeys(STAR, read), {
    indicator: "article_list.swipe_later_remove",
    done: "article_list.swipe_removed_later",
  })
})
