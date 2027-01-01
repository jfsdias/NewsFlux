import assert from "node:assert/strict"
import test, { after } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { choicesSyncState } = await dom.load("/src/store/choicesSyncState.js")
const { default: SharedChoicesWarning } = await dom.load(
  "/src/components/ui/SharedChoicesWarning.jsx",
)
after(() => dom.close())

test("a dialog already open says that the other devices change too, once they would", async () => {
  const { container } = await dom.render(
    dom.createElement(SharedChoicesWarning, { phrase: "choices.views_also" }),
  )
  assert.equal(container.textContent, "")
  const off = choicesSyncState.get()
  await dom.act(() => choicesSyncState.set({ ...off, isOn: true }))
  assert.equal(container.textContent, "They will also be deleted on your other devices.")
  await dom.act(() => choicesSyncState.set(off))
  assert.equal(container.textContent, "")
})
