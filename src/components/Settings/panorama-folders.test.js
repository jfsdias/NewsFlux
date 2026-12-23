/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: PanoramaFolderList } = await dom.load(
  "/src/components/Settings/PanoramaFolderList.jsx",
)
const { default: PanoramaFolders } = await dom.load("/src/components/Settings/PanoramaFolders.jsx")
const { settingsState, updateSettings } = await dom.load("/src/store/settingsState.js")
const { commitCatalogData } = await dom.load("/src/store/dataState.js")

const categoriesData = [
  { id: 1, title: "01 · City desk" },
  { id: 2, title: "World wires" },
  { id: 3, title: "Empty folder" },
]
const feedsData = [1, 1, 2].map((categoryId, index) => ({
  id: index + 1,
  title: `Outlet ${index + 1}`,
  site_url: `https://outlet-${index + 1}.test/`,
  category: categoriesData[categoryId - 1],
}))

const groups = () => [...document.querySelectorAll('[role="radiogroup"]')]
const optionOf = (folder, label) => {
  const group = groups().find((candidate) => candidate.getAttribute("aria-label") === folder)
  assert.ok(group, `a row for ${folder} exists`)
  const option = [...group.querySelectorAll("label")].find(
    (candidate) => candidate.textContent.trim() === label,
  )
  assert.ok(option, `${folder} offers ${label}`)
  return option.querySelector("input")
}
after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  commitCatalogData({ feedsData, categoriesData })
  updateSettings({ panoramaScopes: {} })
})

test("one row per folder with sources, none marked at first", async () => {
  await render(createElement(PanoramaFolderList))
  assert.deepEqual(
    groups().map((group) => group.getAttribute("aria-label")),
    ["City desk", "World wires"],
  )
  assert.ok(optionOf("City desk", "None").checked)
  assert.ok(optionOf("World wires", "None").checked)
})

test("a choice is saved at once; None takes the mark away", async () => {
  await render(createElement(PanoramaFolderList))
  await act(async () => optionOf("City desk", "Local").click())
  assert.deepEqual(settingsState.get().panoramaScopes, { 1: "local" })
  await act(async () => optionOf("World wires", "World").click())
  assert.deepEqual(settingsState.get().panoramaScopes, { 1: "local", 2: "world" })
  assert.ok(optionOf("World wires", "World").checked)
  await act(async () => optionOf("City desk", "None").click())
  assert.deepEqual(settingsState.get().panoramaScopes, { 2: "world" })
})

test("the button counts the marked folders that are there, not one that is gone", async () => {
  const { container } = await render(createElement(PanoramaFolders))
  const button = container.querySelector("button")
  assert.equal(button.textContent, "Choose folders")
  await act(async () => updateSettings({ panoramaScopes: { 1: "local", 77: "world" } }))
  assert.equal(button.textContent, "1 folder chosen")
  await act(async () => updateSettings({ panoramaScopes: { 1: "local", 2: "world" } }))
  assert.equal(button.textContent, "2 folders chosen")
})
