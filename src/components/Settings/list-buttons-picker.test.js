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
const { listToolsState, settingsState, updateSettings } = await dom.load(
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
  updateSettings({ listTools: [...LIST_RAIL_BUTTON_ORDER] })
})

test("Search and Mark all are picked until the owner chooses", async () => {
  updateSettings({ listTools: [...DEFAULT_LIST_RAIL_BUTTONS] })
  const { container } = await render(createElement(ListButtonsPicker))
  assert.deepEqual(
    rowsOf(container)
      .filter((row) => row.input.checked)
      .map((row) => row.name),
    ["Search", "Mark all as read"],
  )
})

test("the picker offers all seven", async () => {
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
    [...listToolsState.get()].toSorted(),
    LIST_RAIL_BUTTON_ORDER.filter((key) => key !== "search").toSorted(),
    "the search button moved out of the rail pick",
  )
  await act(async () => rowNamed(container, "Mark all as read").input.click())
  assert.ok(!listToolsState.get().includes("mark-all"))
  assert.equal(listToolsState.get().length, 5)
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
  assert.deepEqual(settingsState.get().listTools, [])
  assert.ok(rowsOf(container).every((row) => !row.input.checked))
})
