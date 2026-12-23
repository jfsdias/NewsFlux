import assert from "node:assert/strict"
import test from "node:test"

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import resolveListHeaderInset from "./list-header-inset.js"

test("an expanded header sets the reserve to its rounded-up height", () => {
  assert.equal(resolveListHeaderInset({ isCollapsed: false, measured: 104.2, previous: 150 }), 105)
  assert.equal(resolveListHeaderInset({ isCollapsed: false, measured: 0, previous: 150 }), 0)
})

test("a collapsed header never shrinks the reserve, so rows do not jump", () => {
  assert.equal(resolveListHeaderInset({ isCollapsed: true, measured: 60, previous: 150 }), 150)
  assert.equal(resolveListHeaderInset({ isCollapsed: true, measured: 160, previous: 150 }), 160)
})

test("a header that is opening already reserves its open height, so rows do not jump", () => {
  // 60px of a 112px header showing: the fold still hides 52px, then 20px, then nothing.
  for (const [measured, hidden] of [
    [60, 52],
    [92, 20],
    [111.5, 0.5],
    [112, 0],
  ]) {
    assert.equal(
      resolveListHeaderInset({ hidden, isCollapsed: false, measured, previous: 112 }),
      112,
    )
  }
})

test("an opening header does not move the rows by a pixel of rounding", () => {
  assert.equal(
    resolveListHeaderInset({ hidden: 30, isCollapsed: false, measured: 82.4, previous: 112 }),
    112,
  )
  assert.equal(
    resolveListHeaderInset({ hidden: 30, isCollapsed: true, measured: 82.4, previous: 112 }),
    112,
  )
})

test("a header that opens over a new list takes that list's height at once", () => {
  // The last list's name took two lines (136px); this one takes one.
  assert.equal(
    resolveListHeaderInset({ hidden: 52, isCollapsed: false, measured: 60, previous: 136 }),
    112,
  )
})
