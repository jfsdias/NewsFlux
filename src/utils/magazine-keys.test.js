import assert from "node:assert/strict"
import test from "node:test"

const { normalizeEventKey, resolveSwipeTurnAction, resolveTurnKeyAction } = await import(
  new URL("magazine-keys.js", import.meta.url)
)

test("j advances and k goes back in every browsing direction, like the app's list hotkeys", () => {
  for (const direction of ["ltr", "rtl", undefined]) {
    assert.equal(resolveTurnKeyAction("j", direction), "next")
    assert.equal(resolveTurnKeyAction("k", direction), "previous")
  }
})

test("the horizontal arrows follow contentBrowsingDirection; the page keys do not", () => {
  assert.equal(resolveTurnKeyAction("ArrowRight", "ltr"), "next")
  assert.equal(resolveTurnKeyAction("ArrowLeft", "ltr"), "previous")
  assert.equal(resolveTurnKeyAction("ArrowRight", "rtl"), "previous")
  assert.equal(resolveTurnKeyAction("ArrowLeft", "rtl"), "next")
  assert.equal(resolveTurnKeyAction("PageDown", "ltr"), "next")
  assert.equal(resolveTurnKeyAction("PageDown", "rtl"), "next")
  assert.equal(resolveTurnKeyAction("PageUp", "ltr"), "previous")
  assert.equal(resolveTurnKeyAction("PageUp", "rtl"), "previous")
})

test("l is no longer bound: the catch-up keys are the app's j/k", () => {
  assert.equal(resolveTurnKeyAction("l", "ltr"), null)
  assert.equal(resolveTurnKeyAction("l", "rtl"), null)
})

test("summarize and undo keep their keys; unknown keys do nothing", () => {
  assert.equal(resolveTurnKeyAction("s", "ltr"), "summarize")
  assert.equal(resolveTurnKeyAction("z", "rtl"), "undo")
  assert.equal(resolveTurnKeyAction("Enter", "ltr"), null)
  assert.equal(resolveTurnKeyAction("m", "ltr"), null)
})

test("single-character event keys are lowercased before matching", () => {
  assert.equal(normalizeEventKey({ key: "J" }), "j")
  assert.equal(normalizeEventKey({ key: "K" }), "k")
  assert.equal(normalizeEventKey({ key: "ArrowLeft" }), "ArrowLeft")
  assert.equal(normalizeEventKey({ key: "PageUp" }), "PageUp")
})

test("a swipe turns like the arrow pointing the same way, swapped in RTL browsing", () => {
  assert.equal(resolveSwipeTurnAction(-200, "ltr"), "next")
  assert.equal(resolveSwipeTurnAction(200, "ltr"), "previous")
  assert.equal(resolveSwipeTurnAction(-200, "rtl"), "previous")
  assert.equal(resolveSwipeTurnAction(200, "rtl"), "next")
  assert.equal(resolveSwipeTurnAction(0, "ltr"), null)
  assert.equal(resolveSwipeTurnAction(0, "rtl"), null)
})
