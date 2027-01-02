import assert from "node:assert/strict"
import { test } from "node:test"

// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import { holdListPlace } from "./hold-list-place.js"

const rect = (top, height) => ({ top, bottom: top + height, height })

// One story whose row starts at 900px in the list, with the headline 40px into it, under a 60px bar.
const ROW = 900
const makeScroller = () => {
  const scroller = {
    scrollTop: 0,
    dispatchEvent: () => {},
    getBoundingClientRect: () => rect(0, 600),
    closest: (selector) =>
      selector === ".entry-col"
        ? { querySelector: () => ({ getBoundingClientRect: () => rect(0, 60) }) }
        : null,
    querySelectorAll: () => [
      {
        dataset: { entryId: 7 },
        closest: () => null,
        querySelector: () => ({
          getBoundingClientRect: () => rect(ROW + 40 - scroller.scrollTop, 40),
        }),
      },
    ],
  }
  return scroller
}

test("a jump the virtualizer repeats late does not move a list already on screen", (t) => {
  let next = null
  t.mock.method(globalThis, "setTimeout", (callback) => {
    next = callback
  })
  globalThis.addEventListener ??= () => {}
  const scroller = makeScroller()
  // The virtualizer: it keeps its last jump, and makes it again whenever it measures a row.
  let target = 0
  const jump = () => {
    scroller.scrollTop = target
  }
  const jumpTo = (offset) => {
    target = ROW + offset
    jump()
  }
  let isSeen = false
  jumpTo(0)
  holdListPlace(
    { entryId: 7, y: 80 },
    {
      getScroller: () => scroller,
      showEntry: () => jumpTo(0),
      keepEntry: () => jumpTo(scroller.scrollTop - ROW),
      onPlaced: () => {
        isSeen = true
      },
    },
  )
  const headline = () => ROW + 40 - scroller.scrollTop - 60
  assert.equal(headline(), -20)
  while (!isSeen) {
    next()
  }
  assert.equal(headline(), 80)
  jump()
  assert.equal(headline(), 80)
})
