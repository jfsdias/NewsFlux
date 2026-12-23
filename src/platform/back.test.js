import assert from "node:assert/strict"
import test, { after, afterEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { closeTopLayer, leaveLastBackToSystem } = await dom.load("/src/platform/back.js")

afterEach(() => document.body.replaceChildren())
after(dom.close)

// The library's own markup: the dialog listens inside its focus lock, a list to taps outside it.
const DIALOG =
  '<div class="arco-modal-wrapper"><div class="arco-modal" role="dialog"><div id="lock"><div class="arco-modal-content"><input></div></div></div></div>'
const LIST = '<div class="arco-trigger arco-select-popup"></div>'

const listen = (closed) => {
  document.querySelector("#lock").addEventListener("keydown", ({ key }) => closed.push(key))
  document.addEventListener("mousedown", () => closed.push("outside"), { once: true })
}

test("with only the page left, Back is not taken", () => {
  document.body.innerHTML = '<main></main><div class="arco-trigger arco-tooltip"></div>'
  assert.equal(closeTopLayer(), false)
})

test("Back closes a list before the dialog under it, whatever has the focus", () => {
  const closed = []
  document.body.innerHTML = DIALOG + LIST
  listen(closed)
  const field = document.querySelector("input")
  // A select keeps Escape for itself.
  field.addEventListener("keydown", (event) => event.stopPropagation())
  field.focus()
  assert.equal(closeTopLayer(), true)
  assert.deepEqual(closed, ["outside"])
  document.querySelector(".arco-trigger").remove()
  assert.equal(closeTopLayer(), true)
  assert.deepEqual(closed, ["outside", "Escape"])
})

test("Back leaves a selection of stories, unless an open story comes first", () => {
  document.body.innerHTML = '<div class="article-selection-controls"></div>'
  assert.equal(closeTopLayer(), false)
  document.addEventListener("keydown", (event) => event.preventDefault(), { once: true })
  assert.equal(closeTopLayer(), true)
})

test("the last Back is the system's; a page or a layer takes it again", async () => {
  const wanted = []
  leaveLastBackToSystem((next) => wanted.push(next))
  assert.deepEqual(wanted, [false])
  history.pushState({ idx: 1 }, "", "/feed/1")
  // Told once, not on every step.
  history.pushState({ idx: 2 }, "", "/feed/1/entry/1")
  assert.deepEqual(wanted, [false, true])
  history.replaceState({ idx: 0 }, "", "/")
  assert.deepEqual(wanted, [false, true, false])
  // A menu opens some frames after the tap, with no entry of its own.
  document.body.click()
  document.body.innerHTML = LIST
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual(wanted, [false, true, false, true])
})
