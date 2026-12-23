/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: ListButtonsPicker } = await dom.load(
  "/src/components/Settings/ListButtonsPicker.jsx",
)
const { listRailButtonsState, settingsState, updateSettings } = await dom.load(
  "/src/store/settingsState.js",
)
const { DEFAULT_LIST_RAIL_BUTTONS, LIST_RAIL_BUTTON_ORDER } = await dom.load(
  "/src/utils/list-rail-buttons.js",
)

// The picker's rows: one labelled checkbox per rail button, named what the reader sees.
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

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  updateSettings({ listRailButtons: [...DEFAULT_LIST_RAIL_BUTTONS] })
})

test("all seven rail buttons are picked until the owner chooses", async () => {
  const { container } = await render(createElement(ListButtonsPicker))
  const rows = rowsOf(container)
  assert.deepEqual(
    rows.map((row) => row.name),
    [
      "Search",
      "Date",
      "Sort",
      "Select",
      "Mark older articles as read",
      "Refresh",
      "Mark all as read",
    ],
  )
  assert.ok(
    rows.every((row) => row.input.checked),
    "every row starts checked",
  )
})

test("toggling a row writes the setting", async () => {
  const { container } = await render(createElement(ListButtonsPicker))
  await act(async () => rowNamed(container, "Search").input.click())
  assert.deepEqual(
    [...listRailButtonsState.get()].toSorted(),
    LIST_RAIL_BUTTON_ORDER.filter((key) => key !== "search").toSorted(),
    "the search button moved out of the rail pick",
  )
  await act(async () => rowNamed(container, "Mark all as read").input.click())
  assert.ok(!listRailButtonsState.get().includes("mark-all"))
  assert.equal(listRailButtonsState.get().length, 5)
})

test("an empty pick is allowed: only More stays", async () => {
  const { container } = await render(createElement(ListButtonsPicker))
  for (const name of [
    "Search",
    "Date",
    "Sort",
    "Select",
    "Mark older articles as read",
    "Refresh",
    "Mark all as read",
  ]) {
    await act(async () => rowNamed(container, name).input.click())
  }
  assert.deepEqual(settingsState.get().listRailButtons, [])
  assert.ok(rowsOf(container).every((row) => !row.input.checked))
})
