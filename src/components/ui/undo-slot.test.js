import assert from "node:assert/strict"
import test, { after, afterEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom
const { default: UndoSlot } = await dom.load("/src/components/ui/UndoSlot.jsx")
const { showUndoNotice } = await dom.load("/src/utils/undo-notice.js")
after(dom.close)
afterEach(dom.cleanup)

test("the slot says nothing until there is something to undo", async () => {
  const { container } = await render(createElement(UndoSlot, { look: "pill" }))
  assert.equal(container.querySelector("[role=status]").textContent, "")
  assert.equal(container.querySelector("button"), null)
})

test("an offer is announced, and its button undoes once and leaves", async () => {
  const { container } = await render(createElement(UndoSlot, { look: "pill" }))
  let undone = 0
  await act(async () =>
    showUndoNotice({
      message: "3 marked as read",
      onUndo: () => (undone += 1),
      duration: 8000,
      id: "offer",
    }),
  )
  assert.match(container.querySelector("[role=status]").textContent, /3 marked as read/)
  await act(async () => container.querySelector("button").click())
  assert.equal(undone, 1)
  assert.equal(container.querySelector("button"), null)
  assert.equal(container.querySelector("[role=status]").textContent, "")
})

test("the same focusable list control dims after use and ignores further clicks", async () => {
  const { container } = await render(createElement(UndoSlot, { permanent: true }))
  const button = container.querySelector("button")
  assert.equal(button.getAttribute("aria-disabled"), "true")
  assert.equal(button.disabled, false)
  let undone = 0
  await act(async () =>
    showUndoNotice({
      message: "Saved",
      onUndo: () => (undone += 1),
      duration: 4000,
      id: "swipe",
    }),
  )
  assert.equal(button.getAttribute("aria-disabled"), "false")
  button.focus()
  await act(async () => button.click())
  assert.equal(button.ownerDocument.activeElement, button)
  assert.equal(button.getAttribute("aria-disabled"), "true")
  button.click()
  assert.equal(undone, 1)
})
