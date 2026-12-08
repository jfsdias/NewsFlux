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
