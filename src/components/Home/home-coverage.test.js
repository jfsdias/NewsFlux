/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: HomeCoverage } = await dom.load("/src/components/Home/HomeCoverage.jsx")
const { default: UndoSlot } = await dom.load("/src/components/ui/UndoSlot.jsx")
const { polyglotState } = await dom.load("/src/hooks/useLanguage.js")
const data = await dom.load("/src/store/dataState.js")
const { homeCoverageSplitState, resetHomeCoverageSplits } = await dom.load(
  "/src/store/homeCoverageSplitState.js",
)
const { dismissUndoNotice } = await dom.load("/src/utils/undo-notice.js")

const feeds = [
  { id: 1, title: "Outlet One", site_url: "https://one.test/", category: { id: 1, title: "News" } },
  { id: 2, title: "Outlet Two", site_url: "https://two.test/", category: { id: 1, title: "News" } },
]
const entryOf = ({ id, feedId, title, url, status = "unread" }) => ({
  id,
  title,
  url,
  published_at: new Date(Date.now() - 30 * 60_000).toISOString(),
  created_at: new Date().toISOString(),
  status,
  starred: false,
  content: "",
  feed_id: feedId,
  feed: feeds.find((feed) => feed.id === feedId),
})

const articleActivation = { getPrimaryLinkProps: (entry) => ({ href: `#/entry/${entry.id}` }) }
const polyglot = () => polyglotState.get().polyglot

// The Home header's own Undo slot is mounted, so the split's Undo offer goes there, not to the
// snackbar (whose Arco fallback needs a DOM API happy-dom does not provide).
const mount = (props) =>
  render(
    createElement(
      "div",
      null,
      createElement(UndoSlot, { look: "pill" }),
      createElement(HomeCoverage, {
        articleActivation,
        polyglot: polyglot(),
        ...props,
      }),
    ),
  )

const toggleOf = (container) => container.querySelector("button[aria-expanded]")
const memberItems = (container) => [...container.querySelectorAll("li")]
const splitButtons = (container) =>
  [...container.querySelectorAll("li button")].filter(
    (button) => button.textContent.trim() === "Show separately",
  )

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  data.commitCatalogData({ feedsData: feeds, categoriesData: [{ id: 1, title: "News" }] })
  resetHomeCoverageSplits("snapshot-1")
})

test("the counts line, the members, and Show separately with the right id", async () => {
  const entry = entryOf({
    id: 500,
    feedId: 1,
    title: "Harbour bridge closes for repairs",
    url: "https://one.test/bridge",
  })
  const other = entryOf({
    id: 501,
    feedId: 2,
    title: "Harbour bridge closes for repairs",
    url: "https://two.test/bridge",
  })
  const { container } = await mount({ entry, others: [other], reason: "headline" })

  assert.equal(
    toggleOf(container).getAttribute("aria-label"),
    "2 sources · 2 articles. Show coverage",
    "the counts line says how many sources and articles the group holds",
  )
  assert.equal(memberItems(container).length, 0, "the members stay closed until the toggle")

  await act(async () => toggleOf(container).click())
  assert.equal(toggleOf(container).getAttribute("aria-expanded"), "true")
  const items = memberItems(container)
  assert.equal(items.length, 2, "every member of the group is listed")
  const links = items.map((item) => item.querySelector("a"))
  assert.ok(
    links.every((link) => link.getAttribute("aria-label")?.includes("Harbour bridge closes")),
    "each member is tappable to its article, named by its title",
  )
  assert.ok(
    container.textContent.includes("Outlet One") && container.textContent.includes("Outlet Two"),
    "each member names its source",
  )

  const buttons = splitButtons(container)
  assert.equal(buttons.length, 1, "only the non-representative member can be split out")
  await act(async () => buttons[0].click())
  assert.ok(
    homeCoverageSplitState.get().entryIds.has("501"),
    "Show separately called its handler with the member's id",
  )
  await act(async () => dismissUndoNotice("home-coverage-split-501"))
})

test("a group of copies from one source counts copies", async () => {
  const entry = entryOf({
    id: 600,
    feedId: 1,
    title: "Harbour bridge closes for repairs",
    url: "https://one.test/bridge",
  })
  const copy = entryOf({
    id: 601,
    feedId: 1,
    title: "Harbour bridge closes for repairs",
    url: "https://one.test/bridge",
  })
  const { container } = await mount({ entry, others: [copy], reason: "duplicate" })
  assert.equal(toggleOf(container).getAttribute("aria-label"), "2 copies. Show coverage")
})
