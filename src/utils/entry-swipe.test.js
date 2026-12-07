import assert from "node:assert/strict"
import test from "node:test"

import {
  canStartSwipe,
  clampSwipeOffset,
  getLongSwipeThreshold,
  getSwipeLabelKeys,
  getSwipeResult,
  resolveSwipeAction,
  resolveSwipeAxis,
  SWIPE_ACTIONS,
  SWIPE_EDGE_GUARD_PX,
  SWIPE_SHORT_THRESHOLD_PX,
} from "./entry-swipe.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

test("small movements stay pending so taps and long-presses keep working", () => {
  assert.equal(resolveSwipeAxis({ dx: -8, dy: 3 }), "pending")
  assert.equal(resolveSwipeAxis({ dx: 0, dy: 0 }), "pending")
})

test("vertical movement always belongs to list scrolling", () => {
  assert.equal(resolveSwipeAxis({ dx: -4, dy: 20 }), "vertical")
  // Diagonal drags that are not clearly horizontal also scroll.
  assert.equal(resolveSwipeAxis({ dx: -20, dy: 16 }), "vertical")
})

test("only a clear leftward drag becomes a row swipe", () => {
  assert.equal(resolveSwipeAxis({ dx: -30, dy: 6 }), "horizontal")
  assert.equal(resolveSwipeAxis({ dx: 30, dy: 2 }), "vertical")
})

test("touches at the left screen edge are left to the system back gesture", () => {
  assert.equal(canStartSwipe({ clientX: SWIPE_EDGE_GUARD_PX }), false)
  assert.equal(canStartSwipe({ clientX: SWIPE_EDGE_GUARD_PX + 1 }), true)
})

test("short swipes toggle read state and long swipes toggle the star", () => {
  const rowWidth = 466
  assert.equal(resolveSwipeAction({ offset: -(SWIPE_SHORT_THRESHOLD_PX - 1), rowWidth }), null)
  assert.equal(
    resolveSwipeAction({ offset: -SWIPE_SHORT_THRESHOLD_PX, rowWidth }),
    SWIPE_ACTIONS.STATUS,
  )
  const longThreshold = getLongSwipeThreshold(rowWidth)
  assert.equal(longThreshold, 233)
  assert.equal(resolveSwipeAction({ offset: -(longThreshold - 1), rowWidth }), SWIPE_ACTIONS.STATUS)
  assert.equal(resolveSwipeAction({ offset: -longThreshold, rowWidth }), SWIPE_ACTIONS.STAR)
  assert.equal(resolveSwipeAction({ offset: 40, rowWidth }), null)
})

test("the long threshold never drops below a deliberate distance on narrow rows", () => {
  assert.equal(getLongSwipeThreshold(200), 168)
  assert.equal(getLongSwipeThreshold(0), 168)
})

test("the row follows the finger leftward only and resists past most of its width", () => {
  assert.equal(clampSwipeOffset(30, 400), 0)
  assert.equal(clampSwipeOffset(-100, 400), -100)
  assert.equal(clampSwipeOffset(-340, 400), -340)
  assert.equal(clampSwipeOffset(-380, 400), -350)
})

test("results and labels describe the entry after the action", () => {
  const unread = { status: "unread", starred: false }
  const read = { status: "read", starred: true }
  assert.deepEqual(getSwipeResult(SWIPE_ACTIONS.STATUS, unread), { kind: "status", value: "read" })
  assert.deepEqual(getSwipeResult(SWIPE_ACTIONS.STATUS, read), { kind: "status", value: "unread" })
  assert.deepEqual(getSwipeResult(SWIPE_ACTIONS.STAR, unread), { kind: "star", value: true })
  assert.deepEqual(getSwipeResult(SWIPE_ACTIONS.STAR, read), { kind: "star", value: false })

  assert.deepEqual(getSwipeLabelKeys(SWIPE_ACTIONS.STATUS, unread), {
    indicator: "article_card.mark_as_read_tooltip",
    done: "article_list.swipe_marked_read",
  })
  assert.equal(
    getSwipeLabelKeys(SWIPE_ACTIONS.STATUS, read).done,
    "article_list.swipe_marked_unread",
  )
  assert.equal(getSwipeLabelKeys(SWIPE_ACTIONS.STAR, unread).done, "article_list.swipe_starred")
  assert.equal(getSwipeLabelKeys(SWIPE_ACTIONS.STAR, read).done, "article_list.swipe_unstarred")
})
