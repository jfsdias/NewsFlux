import assert from "node:assert/strict"
import test from "node:test"

const { findScrollAnchor, getAnchoredScrollTop } = await import(
  new URL("scroll-anchor.js", import.meta.url)
)

const block = (top, height) => ({
  getBoundingClientRect: () => ({ top, bottom: top + height, height }),
})

const scrollerWith = (blocks, { top = 100, scrollTop = 0 } = {}) => ({
  scrollTop,
  getBoundingClientRect: () => ({ top }),
  querySelectorAll: () => blocks,
})

test("SCROLL-ANCHOR: the block crossing the top edge is chosen with its fraction", () => {
  const blocks = [block(20, 60), block(80, 100), block(180, 50)]
  const anchor = findScrollAnchor(scrollerWith(blocks), ".block")

  assert.equal(anchor.element, blocks[1])
  assert.equal(anchor.fraction, 0.2)
})

test("SCROLL-ANCHOR: nothing to anchor on returns null", () => {
  assert.equal(findScrollAnchor(scrollerWith([block(0, 50)]), ".block"), null)
})

test("SCROLL-ANCHOR: the same spot is restored after the block reflows", () => {
  const anchor = { element: block(60, 200), fraction: 0.5 }

  // The block now starts 40px above the edge and is 200px tall: its midpoint is 60px below it.
  const scroller = scrollerWith([], { top: 100, scrollTop: 300 })
  assert.equal(getAnchoredScrollTop(scroller, anchor), 300 + (60 - 100) + 100)
})
