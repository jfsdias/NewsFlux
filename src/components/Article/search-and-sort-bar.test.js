/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

import { MemoryRouter } from "react-router"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

// A MEDIUM window: on COMPACT the bar renders its phone header instead of the control rail.
const dom = await createDomHarness({
  media: {
    "(max-width: 359px)": false,
    "(max-width: 768px)": true,
    "(max-width: 992px)": true,
  },
})
const { act, createElement, render } = dom

const { default: SearchAndSortBar } = await dom.load("/src/components/Article/SearchAndSortBar.jsx")
const { ContentContext } = await dom.load("/src/components/Content/ContentContext.jsx")
const { default: DesktopSidebarContext } = await dom.load(
  "/src/contexts/desktop-sidebar-context.js",
)
const { contentState } = await dom.load("/src/store/contentState.js")
const { settingsState, updateSettings } = await dom.load("/src/store/settingsState.js")
const { LIST_RAIL_BUTTON_ORDER } = await dom.load("/src/utils/list-rail-buttons.js")

// The rail renders on MEDIUM and DESKTOP windows; the harness page is 420 px wide (COMPACT),
// so the window is widened to a MEDIUM width before anything mounts.
Object.defineProperty(globalThis, "innerWidth", { configurable: true, value: 900 })

// The rail the bar portals into, as Content does on wide windows.
const rail = document.createElement("div")
document.body.append(rail)

const settle = () =>
  act(async () => {
    for (let tick = 0; tick < 30; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  })

const mount = async () => {
  const element = createElement(
    MemoryRouter,
    null,
    createElement(
      DesktopSidebarContext.Provider,
      {
        value: {
          expandDesktopSidebar: () => {},
          isDesktopSidebarCollapsed: false,
          reopenButtonRef: { current: null },
        },
      },
      createElement(
        ContentContext.Provider,
        { value: { closeActiveContent: () => {}, entryListRef: { current: null } } },
        createElement(SearchAndSortBar, {
          railMode: true,
          railTarget: rail,
          selectionAvailable: true,
          markAllAction: { run: () => {} },
          onRefresh: () => {},
        }),
      ),
    ),
  )
  const view = await render(element)
  await settle()
  return view
}

// The rail's round buttons, by their accessible names, in rail order (More excluded: it is the
// menu trigger, not one of the picked buttons).
const railButtonNames = () =>
  [...rail.querySelectorAll("button")]
    .map((button) => button.getAttribute("aria-label"))
    .filter((name) => name !== null && name !== "More list options")
const moreTrigger = () => rail.querySelector('button[aria-label="More list options"]')
const openMore = async () => {
  await act(async () => moreTrigger().click())
  await settle()
}
// The menu items, by their labels (the trailing value — date, sort direction — is dropped).
const menuItemNames = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => {
    const text = item.textContent.trim()
    for (const value of ["Any time", "Newest first", "Oldest first"]) {
      if (text.endsWith(value)) {
        return text.slice(0, -value.length)
      }
    }
    return text
  })
const sortLabel = () =>
  settingsState.get().orderDirection === "desc" ? "Newest first" : "Oldest first"

// The lazily imported SmartViews chunk can still be loading when the last test ends; let it
// finish before the Vite server closes, or its fetch rejects after the run.
after(async () => {
  await new Promise((resolve) => setTimeout(resolve, 250))
  await dom.close()
})
afterEach(async () => {
  await dom.cleanup()
  rail.replaceChildren()
  for (const node of document.body.querySelectorAll(".arco-trigger-popup, .arco-dropdown-popup")) {
    node.remove()
  }
})
beforeEach(() => {
  updateSettings({ listTools: [...LIST_RAIL_BUTTON_ORDER] })
  contentState.set({ ...contentState.get(), infoFrom: "all", isArticleListReady: true })
})

test("with the full set picked, the four first-group buttons are in the rail and there is no More", async () => {
  await mount()
  assert.deepEqual(railButtonNames(), [
    "Search",
    "Dates: Select date",
    `Sort: ${sortLabel()}`,
    "Select",
  ])
  assert.equal(moreTrigger(), null, "nothing is hidden, so no More button")
})

test("with one button picked, it is in the rail and the others are in More", async () => {
  updateSettings({ listTools: ["sort"] })
  await mount()
  assert.deepEqual(railButtonNames(), [`Sort: ${sortLabel()}`])
  assert.ok(moreTrigger(), "the hidden buttons moved to More")

  await openMore()
  assert.deepEqual(menuItemNames(), [
    "Search",
    "Refresh",
    "Mark all as read",
    "Select",
    "Date",
    "Mark older articles as read",
    "Choose buttons",
  ])
})

test("with none picked, the rail is empty and More holds every action plus Choose buttons", async () => {
  updateSettings({ listTools: [] })
  await mount()
  assert.deepEqual(railButtonNames(), [])
  assert.ok(moreTrigger())

  await openMore()
  assert.deepEqual(menuItemNames(), [
    "Search",
    "Refresh",
    "Mark all as read",
    "Select",
    "Date",
    "Sort",
    "Mark older articles as read",
    "Choose buttons",
  ])
})
