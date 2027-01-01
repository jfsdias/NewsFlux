import assert from "node:assert/strict"
import { test } from "node:test"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { isInPlace, notePlace, putBack } from "./fold-place.js"
/* eslint-enable import/extensions */

const rect = (top, height) => ({ top, bottom: top + height, height })

// A list under a 60px bar in a 600px tall scroller. `stories` are headline tops in the content.
const makeScroller = (stories, { scrollTop = 0, bar = 60 } = {}) => {
  const scroller = {
    scrollTop,
    bar,
    events: 0,
    dispatchEvent: () => scroller.events++,
    getBoundingClientRect: () => rect(0, 600),
    closest: (selector) =>
      selector === ".entry-col"
        ? { querySelector: () => ({ getBoundingClientRect: () => rect(0, scroller.bar) }) }
        : null,
    querySelectorAll: () =>
      Object.entries(stories).map(([id, top]) => {
        const story = {
          dataset: { entryId: id },
          closest: () => null,
          querySelector: () => ({
            getBoundingClientRect: () => rect(top - scroller.scrollTop, 40),
          }),
        }
        return story
      }),
  }
  return scroller
}

const LIST = { height: 678, scopeKey: "all", width: 466 }

test("the place is the first headline whole below the bar, not the first with a pixel in sight", () => {
  // Story 1 is cut by the bar: 10px of it are behind.
  const place = notePlace(makeScroller({ 1: 100, 2: 200 }, { scrollTop: 50 }), null, LIST)
  assert.equal(place.entryId, 2)
  assert.equal(place.y, 90)
})

test("there is no place at the very top of the list", () => {
  assert.equal(notePlace(makeScroller({ 1: 100 }), null, LIST), null)
})

test("a scroll of one pixel reads the place again", () => {
  const scroller = makeScroller({ 1: 200, 2: 300 }, { scrollTop: 50 })
  const place = notePlace(scroller, null, LIST)
  scroller.scrollTop += 1
  assert.equal(notePlace(scroller, place, LIST).y, place.y - 1)
})

test("another list reads its own place, even while the last one is being put back", () => {
  const scroller = makeScroller({ 1: 200 }, { scrollTop: 50 })
  const place = { ...notePlace(scroller, null, LIST), isMoving: true }
  assert.equal(notePlace(scroller, place, LIST), place)
  assert.notEqual(notePlace(scroller, place, { ...LIST, scopeKey: "saved" }), place)
})

test("only a place held through a fold outlives a moved headline", () => {
  const kept = { at: 20, y: 20, top: 500, barEnd: 60 }
  // A photo that came late: the headline moved, the scroll did not.
  assert.equal(isInPlace(kept, { y: 80, barEnd: 60, top: 500 }), false)
  assert.equal(isInPlace({ ...kept, isHeld: true }, { y: 80, barEnd: 60, top: 500 }), true)
  // A safe area that changed: the bar and the headline moved together.
  assert.equal(isInPlace({ ...kept, isHeld: true }, { y: -22, barEnd: 102, top: 522 }), true)
  // The reader scrolled.
  assert.equal(isInPlace({ ...kept, isHeld: true }, { y: -40, barEnd: 60, top: 560 }), false)
})

test("putting back keeps the height read before, and as near as keeps the headline whole", () => {
  const scroller = makeScroller({ 7: 900 }, { scrollTop: 100 })
  const place = { entryId: 7, y: 20 }
  putBack(scroller, place)
  assert.equal(scroller.scrollTop, 820)
  assert.equal(place.at, 20)
  assert.equal(scroller.events, 1)
  // 540px show under the bar: a headline 40px tall stands at 500px at most.
  putBack(scroller, { entryId: 7, y: 700 })
  assert.equal(scroller.scrollTop, 340)
})
