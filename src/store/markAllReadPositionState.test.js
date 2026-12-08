import assert from "node:assert/strict"
import test from "node:test"

const {
  markAllReadMovedState,
  markAllReadRestoreRequestState,
  requestMarkAllReadRestore,
  setMarkAllReadMoved,
} = await import(new URL("markAllReadPositionState.js", import.meta.url))

test("the moved flag follows the control", () => {
  assert.equal(markAllReadMovedState.get(), false)
  setMarkAllReadMoved(true)
  assert.equal(markAllReadMovedState.get(), true)
  setMarkAllReadMoved(false)
  assert.equal(markAllReadMovedState.get(), false)
})

test("every restore request is a distinct change", () => {
  const seen = []
  const unbind = markAllReadRestoreRequestState.listen((value) => seen.push(value))
  requestMarkAllReadRestore()
  requestMarkAllReadRestore()
  unbind()
  assert.equal(seen.length, 2)
  assert.notEqual(seen[0], seen[1])
})
