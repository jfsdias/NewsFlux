import assert from "node:assert/strict"
import test from "node:test"

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import getListStartMargin from "./list-start-margin.js"

test("the start margin is the list's offset inside the scrolled content", () => {
  // A 302px header above the list, scroller at the top of the viewport, not scrolled.
  assert.equal(getListStartMargin({ listTop: 302, scrollerTop: 0, scrollTop: 0 }), 302)
  // The same list after scrolling 490px: the offset does not change with the scroll position.
  assert.equal(getListStartMargin({ listTop: -188, scrollerTop: 0, scrollTop: 490 }), 302)
  // A scroller lower in the window, with a top border.
  assert.equal(
    getListStartMargin({ listTop: 160.4, scrollerClientTop: 1, scrollerTop: 56, scrollTop: 0 }),
    103,
  )
})

test("a list flush with the top of its scroller has no start margin", () => {
  assert.equal(getListStartMargin({ listTop: 0, scrollerTop: 0, scrollTop: 0 }), 0)
  assert.equal(getListStartMargin({ listTop: -0.4, scrollerTop: 0, scrollTop: 0 }), 0)
})
