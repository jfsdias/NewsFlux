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

// Stands in for the window, which is where the end of a fired hold is caught.
const root = new EventTarget()
const click = () => root.dispatchEvent(new Event("click", { cancelable: true }))
const pointer = (type, isPrimary = true) =>
  root.dispatchEvent(Object.assign(new Event(type), { isPrimary }))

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
    isEnabled: () => false,
    onSummarize: () => {
      summarized += 1
    },
    startLongPressImpl: start,
    root,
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
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
    root,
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
  pointer("pointerup")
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
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
    root,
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
    isEnabled: () => true,
    onSummarize: () => {},
    startLongPressImpl: start,
    root,
  })
  hold.onPointerDown(pointerDown({ target: { closest: () => ({ tagName: "BUTTON" }) } }))
  hold.onPointerDown(pointerDown({ button: 2 }))
  assert.equal(start.presses.length, 0)
})

test("a click that is not the hold's goes through", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const start = fakeLongPress()
  const hold = createStoryHold({ onSummarize: () => {}, root, startLongPressImpl: start })
  const press = () => {
    hold.onPointerDown(pointerDown())
    start.fire(start.presses.length - 1)
  }
  // A mouse let go away from the card, or outside the page: no click follows it.
  press()
  pointer("pointerup")
  t.mock.timers.tick(400)
  assert.equal(click(), true)
  // The browser took the press over.
  press()
  pointer("pointercancel")
  assert.equal(click(), true)
  // A card that left the page.
  press()
  hold.dispose()
  assert.equal(click(), true)
})

test("a second finger calls the hold off, and never frees the first one's click", () => {
  const start = fakeLongPress()
  const hold = createStoryHold({ onSummarize: () => {}, root, startLongPressImpl: start })
  hold.onPointerDown(pointerDown())
  hold.onPointerDown(pointerDown({ isPrimary: false }))
  assert.equal(start.presses.length, 1)
  assert.equal(start.presses[0].cancelled, true)

  hold.onPointerDown(pointerDown())
  start.fire(1)
  hold.onPointerDown(pointerDown({ isPrimary: false }))
  pointer("pointerup", false)
  pointer("pointerup")
  assert.equal(click(), false)
  hold.dispose()
})
