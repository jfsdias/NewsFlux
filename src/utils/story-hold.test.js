import assert from "node:assert/strict"
import test from "node:test"

import { createStoryHold } from "./story-hold.js" // eslint-disable-line import/extensions

// A startLongPress stand-in that records the press and lets the test fire it by hand.
const fakeLongPress = () => {
  const presses = []
  const start = (params) => {
    const press = { params, cancelled: false }
    presses.push(press)
    return {
      cancel: () => {
        press.cancelled = true
      },
      move: () => {},
    }
  }
  start.presses = presses
  start.fire = (index = 0) => {
    presses[index].params.onLongPress({ x: presses[index].params.x, y: presses[index].params.y })
  }
  return start
}

// Stands in for the window, which is where the click that ends a hold is caught.
const clicks = new EventTarget()
const click = () => clicks.dispatchEvent(new Event("click", { cancelable: true }))

const pointerDown = (overrides = {}) => ({
  button: 0,
  clientX: 100,
  clientY: 200,
  target: { closest: () => null },
  preventDefault: () => {},
  stopPropagation: () => {},
  ...overrides,
})

test("without AI a held finger on a card does nothing: no press is even started", () => {
  const start = fakeLongPress()
  let summarized = 0
  const hold = createStoryHold({
    clicks,
    isEnabled: () => false,
    onSummarize: () => {
      summarized += 1
    },
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  assert.equal(start.presses.length, 0)
  hold.onPointerMove({ clientX: 130, clientY: 200 })
  hold.onPointerUp({})
  assert.equal(summarized, 0)
})

test("with AI the hold starts on pointer down, fires once, and the click that ends it is swallowed", () => {
  const start = fakeLongPress()
  const summaries = []
  const hold = createStoryHold({
    clicks,
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  assert.equal(start.presses.length, 1)
  assert.equal(start.presses[0].params.delayMs, 500)
  assert.equal(start.presses[0].params.tolerance, 10)
  assert.equal(start.presses[0].params.x, 100)
  assert.equal(start.presses[0].params.y, 200)

  start.fire(0)
  assert.deepEqual(summaries, ["summarize"])

  // The click that ends a fired hold is swallowed wherever it lands, the sheet that came up under
  // the finger included; a later, ordinary click goes through.
  hold.onPointerUp({})
  assert.equal(click(), false)
  assert.equal(click(), true)

  // A second press starts a new hold; releasing it early cancels it and swallows nothing.
  hold.onPointerDown(pointerDown({ clientX: 300, clientY: 400 }))
  hold.onPointerUp({})
  assert.equal(start.presses.length, 2)
  assert.equal(start.presses[1].cancelled, true)
  assert.equal(click(), true)
  hold.dispose()
})

test("a hold that begins with a text selection under way yields to it", () => {
  const start = fakeLongPress()
  const summaries = []
  const hold = createStoryHold({
    clicks,
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  const original = globalThis.getSelection
  globalThis.getSelection = () => ({ toString: () => "morning" })
  try {
    start.fire(0)
  } finally {
    if (original === undefined) {
      delete globalThis.getSelection
    } else {
      globalThis.getSelection = original
    }
  }
  assert.deepEqual(summaries, [])
})

test("presses on buttons never start a hold", () => {
  const start = fakeLongPress()
  const hold = createStoryHold({
    clicks,
    isEnabled: () => true,
    onSummarize: () => {},
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown({ target: { closest: () => ({ tagName: "BUTTON" }) } }))
  hold.onPointerDown(pointerDown({ button: 2 }))
  assert.equal(start.presses.length, 0)
})
