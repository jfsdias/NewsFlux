import assert from "node:assert/strict"
import test, { mock } from "node:test"

import { claimSidewaysTouches, dropsTapAfterFlick, isSidewaysMove } from "./sideways-touch.js" // eslint-disable-line import/extensions

// A bare EventTarget stands in for the element: the helper only listens and reads `touches`.
const fire = (element, type, points, { cancelable = true } = {}) => {
  const event = new Event(type, { cancelable })
  event.touches = points.map(([clientX, clientY]) => ({ clientX, clientY }))
  element.dispatchEvent(event)
  return event
}

const cancelled = (element, points, options) =>
  fire(element, "touchmove", points, options).defaultPrevented

const two = (x) => [
  [x, 100],
  [x + 60, 100],
]

test("a move is sideways only when it is more sideways than vertical", () => {
  assert.equal(isSidewaysMove({ dx: 9, dy: 3 }), true)
  assert.equal(isSidewaysMove({ dx: -9, dy: 8 }), true)
  assert.equal(isSidewaysMove({ dx: 5, dy: 5 }), false)
  assert.equal(isSidewaysMove({ dx: 2, dy: -9 }), false)
  assert.equal(isSidewaysMove({ dx: 0, dy: 0 }), false)
})

test("every move of a touch that starts sideways is cancelled, from the first one", () => {
  const element = new EventTarget()
  claimSidewaysTouches(element)
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[190, 101]]), true)
  // It stays ours even when the finger then wanders down.
  assert.equal(cancelled(element, [[180, 160]]), true)
})

test("a touch that starts vertically is the browser's until the finger leaves", () => {
  const element = new EventTarget()
  claimSidewaysTouches(element)
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[201, 112]]), false)
  assert.equal(cancelled(element, [[120, 118]]), false)
  fire(element, "touchend", [])
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[188, 100]]), true)
})

test("a move the browser no longer lets be cancelled is left as it is", () => {
  const element = new EventTarget()
  claimSidewaysTouches(element)
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[150, 100]], { cancelable: false }), false)
})

test("two fingers are left alone, also when the second one comes later", () => {
  const element = new EventTarget()
  claimSidewaysTouches(element)
  fire(element, "touchstart", two(200))
  assert.equal(cancelled(element, two(180)), false)
  fire(element, "touchend", [])
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[190, 100]]), true)
  assert.equal(cancelled(element, two(180)), false)
  // The first finger alone again does not take the touch back.
  assert.equal(cancelled(element, [[170, 100]]), false)
})

test("canClaim is asked as the finger goes down, and a refused touch is left alone", () => {
  const element = new EventTarget()
  let allowed = false
  const canClaim = mock.fn(() => allowed)
  claimSidewaysTouches(element, { canClaim })
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[150, 100]]), false)
  assert.deepEqual(canClaim.mock.calls[0].arguments, [element, { clientX: 200, clientY: 100 }])
  fire(element, "touchend", [])
  allowed = true
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[150, 100]]), true)
  assert.equal(canClaim.mock.callCount(), 2)
})

test("vertical moves are cancelled too where the browser handles no direction", () => {
  const element = new EventTarget()
  claimSidewaysTouches(element, { everyDirection: true })
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[200, 140]]), true)
})

test("nothing is cancelled after the listeners are removed", () => {
  const element = new EventTarget()
  const release = claimSidewaysTouches(element)
  release()
  fire(element, "touchstart", [[200, 100]])
  assert.equal(cancelled(element, [[150, 100]]), false)
})

test("only Chromium, which has userAgentData, is taken as losing the tap", () => {
  assert.equal(dropsTapAfterFlick({ userAgentData: { mobile: true } }), true)
  assert.equal(dropsTapAfterFlick({ userAgent: "iPhone" }), false)
  assert.equal(dropsTapAfterFlick(null), false)
})
