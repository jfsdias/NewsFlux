/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

import Polyglot from "node-polyglot"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, load, render } = dom
const { polyglotState } = await load("/src/hooks/useLanguage.js")
const { contentState, setFilterDate } = await load("/src/store/contentState.js")
const { activeSmartViewState } = await load("/src/store/smartViewsState.js")
const { default: ActiveDateFilter } = await load("/src/components/Article/ActiveDateFilter.jsx")
const { default: useDateLabels } = await load("/src/hooks/useDateLabels.js")
const { default: portuguese } = await load("/src/locales/pt-BR.json")
const english = polyglotState.get()

const chip = (container) => container.querySelector("button.active-date-filter")
const list = (infoFrom, filterDate) =>
  act(async () => contentState.set({ ...contentState.get(), infoFrom, filterDate }))

beforeEach(() => list("feed", null))
afterEach(async () => {
  await dom.cleanup()
  polyglotState.set(english)
  activeSmartViewState.set(null)
})
after(dom.close)

test("the list says which period cuts it, and one tap removes it", async () => {
  const { container } = await render(createElement(ActiveDateFilter))
  assert.equal(chip(container), null, "nothing to say without a filter")

  await act(async () => setFilterDate("7d"))
  assert.equal(chip(container).textContent, "Last 7 days")
  assert.equal(chip(container).getAttribute("aria-label"), "Remove date filter: Last 7 days")

  await act(async () => chip(container).click())
  assert.equal(contentState.get().filterDate, null)
  assert.equal(chip(container), null)
})

test("Today and a single day are named too", async () => {
  const { container } = await render(createElement(ActiveDateFilter))
  await act(async () => setFilterDate("today"))
  assert.equal(chip(container).textContent, "Today")
  await act(async () => setFilterDate("2019-03-05"))
  assert.equal(chip(container).textContent, "Mar 5, 2019")
})

test("lists without a date filter, and an open view, do not show it", async () => {
  const { container } = await render(createElement(ActiveDateFilter))
  await list("today", "7d")
  assert.equal(chip(container), null, "Today ignores the filter")
  await list("feed", "7d")
  assert.ok(chip(container))
  await act(async () => activeSmartViewState.set({ key: "a", view: { id: "view-1" } }))
  assert.equal(chip(container), null, "the view shows its own date chip")
})

test("the period follows a change of language while it is on screen", async () => {
  const Label = () => createElement("p", null, useDateLabels().formatListDate("30d"))
  const { container } = await render(createElement(Label))
  assert.equal(container.textContent, "Last 30 days")
  await act(async () =>
    polyglotState.set({ polyglot: new Polyglot({ locale: "pt-BR", phrases: portuguese }) }),
  )
  assert.equal(container.textContent, "Últimos 30 dias")
})
