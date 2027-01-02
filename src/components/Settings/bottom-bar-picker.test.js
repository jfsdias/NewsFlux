/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: BottomBarPicker } = await dom.load("/src/components/Settings/BottomBarPicker.jsx")
const { compactNavDestinationsState, settingsState, updateSettings } = await dom.load(
  "/src/store/settingsState.js",
)
const { COMPACT_NAV_DESTINATION_ORDER, DEFAULT_COMPACT_NAV_DESTINATIONS } = await dom.load(
  "/src/utils/compact-navigation.js",
)

// The picker's rows: one labelled checkbox per destination, named what the reader sees.
const rowsOf = (container) =>
  [...container.querySelectorAll('[role="group"] label')].map((label) => ({
    name: label.textContent.trim(),
    input: label.querySelector("input"),
  }))
const rowNamed = (container, name) => {
  const row = rowsOf(container).find((candidate) => candidate.name === name)
  assert.ok(row, `a row named ${name} exists`)
  return row
}
const hintOf = (container) => container.querySelector('[role="status"]')?.textContent ?? null

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  updateSettings({ compactNavDestinations: [...DEFAULT_COMPACT_NAV_DESTINATIONS] })
})

test("the default bar shows four destinations, and at the maximum the unchecked rows lock", async () => {
  const { container } = await render(createElement(BottomBarPicker))
  assert.deepEqual(
    rowsOf(container).map((row) => row.name),
    ["Home", "All", "Today", "Saved", "Highlights & Notes", "Sources"],
  )
  assert.deepEqual(compactNavDestinationsState.get(), [...DEFAULT_COMPACT_NAV_DESTINATIONS])
  assert.equal(
    rowNamed(container, "All").input.disabled,
    true,
    "at 4 picks, picking another is locked",
  )
  assert.ok(
    rowsOf(container)
      .filter((row) => row.input.checked)
      .every((row) => !row.input.disabled),
    "the picked rows stay unlocked so one can be turned off",
  )
  assert.equal(hintOf(container), "Turn one off to pick another.")
})

test("toggling a row writes the setting, within the maximum", async () => {
  const { container } = await render(createElement(BottomBarPicker))

  await act(async () => rowNamed(container, "All").input.click())
  assert.equal(
    compactNavDestinationsState.get().length,
    4,
    "a locked row does not write: the bar stays at the maximum",
  )

  await act(async () => rowNamed(container, "Saved").input.click())
  assert.deepEqual(
    [...compactNavDestinationsState.get()].toSorted(),
    ["home", "sources", "today"],
    "turning one off is written",
  )
  assert.equal(hintOf(container), null, "between the minimum and the maximum there is no hint")

  await act(async () => rowNamed(container, "All").input.click())
  assert.deepEqual(
    [...settingsState.get().compactNavDestinations].toSorted(),
    COMPACT_NAV_DESTINATION_ORDER.filter(
      (key) => !["starred", "highlights"].includes(key),
    ).toSorted(),
    "picking another below the maximum is written",
  )
})

test("at the minimum the picked rows lock, and the hint says so", async () => {
  updateSettings({ compactNavDestinations: ["home", "today"] })
  const { container } = await render(createElement(BottomBarPicker))

  assert.equal(hintOf(container), "Keep at least 2.")
  assert.ok(
    rowsOf(container)
      .filter((row) => row.input.checked)
      .every((row) => row.input.disabled),
    "at 2 picks, turning one off is locked",
  )

  await act(async () => rowNamed(container, "Home").input.click())
  assert.deepEqual(
    compactNavDestinationsState.get(),
    ["home", "today"],
    "the locked row does not write",
  )

  await act(async () => rowNamed(container, "Saved").input.click())
  assert.deepEqual(
    [...compactNavDestinationsState.get()].toSorted(),
    ["home", "starred", "today"],
    "picking above the minimum is written",
  )
})
