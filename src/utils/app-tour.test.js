import assert from "node:assert/strict"
import test from "node:test"

import {
  APP_TOUR_STEPS,
  getSwipeStepBodyKey,
  shouldAutoOpenAppTour,
  stepAfter,
} from "./app-tour.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

test("the tour is short: swipe, hold to summarize, where Settings are", () => {
  assert.deepEqual(APP_TOUR_STEPS, ["swipe", "hold", "settings"])
  assert.ok(APP_TOUR_STEPS.length <= 4)
})

test("it opens by itself only once, on touch screens, never over an open story", () => {
  const base = { coarsePointer: true, readerOpen: false, seen: false }
  assert.equal(shouldAutoOpenAppTour(base), true)
  assert.equal(shouldAutoOpenAppTour({ ...base, seen: true }), false)
  assert.equal(shouldAutoOpenAppTour({ ...base, coarsePointer: false }), false)
  assert.equal(shouldAutoOpenAppTour({ ...base, readerOpen: true }), false)
})

test("steps move forward and back, and finish after the last one", () => {
  assert.equal(stepAfter(0, 1), 1)
  assert.equal(stepAfter(1, 1), 2)
  assert.equal(stepAfter(2, 1), null)
  assert.equal(stepAfter(1, -1), 0)
  assert.equal(stepAfter(0, -1), 0)
})

test("the swipe step describes the sides the reader actually has", () => {
  assert.equal(getSwipeStepBodyKey(false), "app_tour.swipe_body")
  assert.equal(getSwipeStepBodyKey(true), "app_tour.swipe_body_swapped")
})
