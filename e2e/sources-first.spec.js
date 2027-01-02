import { box, inBand, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * SOURCES-FIRST — the owner reads by opening one source after the other. The title menu reaches any
 * source (a folder opens its sources in place, and the one on screen starts open), and on the Sources
 * page the folders come right after search and filters. On the open book the page has two columns
 * that stack on their own.
 */

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36"
const AIR = { width: 420, height: 912, userAgent: IPHONE_UA, insets: { bottom: 34 } }
const DUO_CLOSED = { width: 466, height: 678, userAgent: IPHONE_UA, insets: { right: 84 } }
const DUO_OPEN = {
  width: 951,
  height: 669,
  userAgent: IPHONE_UA,
  insets: { right: 84, bottom: 34 },
}
const FOLD_CLOSED = { width: 475, height: 751, userAgent: ANDROID_UA }
const FOLD_OPEN = { width: 933, height: 704, userAgent: ANDROID_UA }
const CREASE = [467, 483]

const open = async (openApp, mock, device, options = {}) => {
  const { dataset = "morning", path = "/sources", settings = {}, prepare } = options
  if (dataset) {
    await mock.dataset(dataset)
  }
  const { insets, ...size } = device
  const app = await openApp({
    ...size,
    touch: true,
    path: "",
    settings: { themeMode: "dark", showStatus: "unread", ...settings },
  })
  if (insets) {
    const cdp = await app.context.newCDPSession(app.page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  }
  await prepare?.(app)
  await app.page.goto(path)
  return app
}

const height = (locator) => box(locator).then((rect) => rect.height)
const top = (locator) => box(locator).then((rect) => rect.top)

// The same place twice in a row: a sheet or a popover that has finished opening.
const settled = async (locator) => {
  let previous = null
  await expect
    .poll(async () => {
      const next = JSON.stringify(await box(locator))
      const same = next === previous
      previous = next
      await locator.page().waitForTimeout(120)
      return same
    })
    .toBe(true)
}

// The words of each match that take more than one line although they have no place to break.
const splitWords = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.flatMap((root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const split = []
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement.closest("[aria-hidden=true]")) {
          continue
        }
        for (const { 0: word, index } of node.data.matchAll(/[^\s/·-]+/gu)) {
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + word.length)
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
          if (lines.size > 1) {
            split.push(word)
          }
        }
      }
      return split
    }),
  )

/* ---------- the title menu ---------- */

const menu = (page) => page.getByRole("dialog", { name: /^(Go to|Ir para)$/ })
const titleButton = (page) => page.locator(".list-title-button").filter({ visible: true }).first()
const openMenu = async (page) => {
  await titleButton(page).click()
  await expect(menu(page)).toBeVisible()
  await settled(menu(page))
}
const expander = (page, name) =>
  menu(page).getByRole("button", { name: new RegExp(`^(Expand|Collapse) ${name}$`) })
const folderRow = (page, name) =>
  menu(page).getByRole("button", { name: new RegExp(String.raw`^${name}, \d+ unread$`) })
const folderSources = (page) =>
  menu(page).locator(".list-title-picker-folder-sources .list-title-picker-source-action")
const sourceNames = (page) => folderSources(page).locator(".list-title-picker-name").allInnerTexts()
const openFolders = (page) =>
  menu(page)
    .locator(".list-title-picker-expand[aria-expanded=true]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")))
// The row of what is on screen lies inside what the menu's scroller shows.
const currentInSight = (page) =>
  menu(page).evaluate((dialog) => {
    const scroller = dialog.querySelector(".list-title-picker-scroll")
    const row = dialog.querySelector('[aria-current="page"]')
    const view = scroller.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    return {
      inside: rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1,
      scrolled: Math.round(scroller.scrollTop),
    }
  })

for (const [id, device] of [
  ["air", AIR],
  ["duo-open", DUO_OPEN],
]) {
  test(`SOURCES-FIRST-MENU-${id}: a folder opens its sources in place, and the one on screen starts open`, async ({
    openApp,
    mock,
  }, testInfo) => {
    const { page, errors } = await open(openApp, mock, device, { path: "/all" })
    await openMenu(page)

    // From "All": every folder closed, each with its own button of 44px and a down arrow.
    await expect(menu(page).locator(".list-title-picker-expand")).toHaveCount(4)
    expect(await openFolders(page)).toEqual([])
    if (id === "air") {
      // The sheet goes down with its rows in it, not empty.
      await page.evaluate(() => {
        globalThis.rowsOnTheWayDown = new Promise((resolve) => {
          const count = () => resolve(document.querySelectorAll(".list-title-picker-expand").length)
          const waitOneFrame = () => requestAnimationFrame(count)
          const options = { capture: true, once: true }
          addEventListener("keydown", () => requestAnimationFrame(waitOneFrame), options)
        })
      })
      await page.keyboard.press("Escape")
      expect(await page.evaluate(() => globalThis.rowsOnTheWayDown)).toBe(4)
      await expect(menu(page)).toBeHidden()
      await openMenu(page)
    }
    await expect(folderSources(page)).toHaveCount(0)
    const kitchen = expander(page, "Kitchen")
    await expect(kitchen).toHaveAttribute("aria-expanded", "false")
    await expect(kitchen.locator("svg.arco-icon-down")).toHaveCount(1)
    const target = await box(kitchen)
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(43.5)

    // Opening never moves the row that was tapped; the focus stays on its button.
    const before = await top(kitchen)
    await kitchen.click()
    await expect(kitchen).toHaveAttribute("aria-expanded", "true")
    await expect(kitchen).toHaveAccessibleName("Collapse Kitchen")
    await expect(kitchen).toBeFocused()
    expect(await sourceNames(page)).toEqual(["Pantry Dispatch", "Slow Oven"])
    const controlled = await kitchen.getAttribute("aria-controls")
    await expect(page.locator(`[id="${controlled}"] .list-title-picker-source-row`)).toHaveCount(2)
    await settled(menu(page))
    expect(Math.abs((await top(kitchen)) - before)).toBeLessThanOrEqual(1)
    // The sources read as inside the folder: indented, and right under its row.
    const folder = await box(folderRow(page, "Kitchen"))
    const first = await box(folderSources(page).first().locator(".list-title-picker-source-mark"))
    expect(first.left).toBeGreaterThan(folder.left + 24)
    expect(first.top).toBeGreaterThan(folder.bottom - 1)
    if (device === DUO_OPEN) {
      const popover = await box(page.locator(".list-title-picker-popup"))
      expect(popover.right).toBeLessThanOrEqual(CREASE[0])
      expect(popover.bottom).toBeLessThanOrEqual(device.height)
    }
    await page.screenshot({ path: testInfo.outputPath(`menu-${id}-open.png`) })

    await kitchen.click()
    await expect(folderSources(page)).toHaveCount(0)
    await expect(kitchen).toBeFocused()
    await settled(menu(page))
    expect(Math.abs((await top(kitchen)) - before)).toBeLessThanOrEqual(1)

    // Two taps to a source of another folder.
    await kitchen.click()
    await folderSources(page).filter({ hasText: "Slow Oven" }).click()
    await expect(page).toHaveURL(/\/feed\/26$/)
    await expect(menu(page)).toBeHidden()

    // From a source: its folder starts open, and the next one is a tap away.
    await openMenu(page)
    expect(await openFolders(page)).toEqual(["Collapse Kitchen"])
    await expect(folderSources(page).filter({ hasText: "Slow Oven" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    await folderSources(page).filter({ hasText: "Pantry Dispatch" }).click()
    await expect(page).toHaveURL(/\/feed\/22$/)

    // The folder's row still goes to its list in one tap; from there its sources start open.
    await openMenu(page)
    await folderRow(page, "Science Desk").click()
    await expect(page).toHaveURL(/\/category\/13$/)
    await openMenu(page)
    expect(await openFolders(page)).toEqual(["Collapse Science Desk"])
    expect(await sourceNames(page)).toEqual(["Field Lens", "Quiet Orbit"])

    // Nothing about it is kept: back on All, everything is closed again.
    await menu(page)
      .getByRole("button", { name: /^All folders, / })
      .click()
    await expect(page).toHaveURL(/\/all$/)
    await openMenu(page)
    expect(await openFolders(page)).toEqual([])
    expect(errors).toEqual([])
  })

  test(`SOURCES-FIRST-LONG-${id}: in a long catalogue the current source is in sight when the menu opens`, async ({
    openApp,
    mock,
  }, testInfo) => {
    const { page, errors } = await open(openApp, mock, device, {
      dataset: "sidebar",
      path: "/feed/30",
    })
    await expect(titleButton(page)).toContainText("Source 30")
    await openMenu(page)
    expect(await openFolders(page)).toEqual(["Collapse Tecnologia"])
    const { inside, scrolled } = await currentInSight(page)
    expect(inside).toBe(true)
    expect(scrolled).toBeGreaterThan(0)
    // Only the menu moved, never the page.
    expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0)
    await page.screenshot({ path: testInfo.outputPath(`menu-long-${id}.png`) })

    // Closing a folder at the very end of the menu does not move the row that was tapped.
    const last = expander(page, "Viagem")
    await last.click()
    await menu(page)
      .locator(".list-title-picker-scroll")
      .evaluate((node) => (node.scrollTop = node.scrollHeight))
    await settled(last)
    const before = await top(last)
    await last.click()
    await expect(last).toHaveAttribute("aria-expanded", "false")
    await expect(last).toBeFocused()
    await settled(last)
    expect(Math.abs((await top(last)) - before)).toBeLessThanOrEqual(1)
    expect(errors).toEqual([])
  })
}

test("SOURCES-FIRST-PINNED: a pinned current source is shown by its pinned row and pinned sources can be reordered", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, AIR, {
    dataset: "sidebar",
    path: "/feed/30",
    settings: { pinnedSources: [30] },
  })
  await openMenu(page)
  expect(await openFolders(page)).toEqual(["Collapse Tecnologia"])
  const current = menu(page).locator('[aria-current="page"]')
  await expect(current).toHaveCount(2)
  expect(await currentInSight(page)).toEqual({ inside: true, scrolled: 0 })

  // With one pinned source, the heading reorder control is not shown.
  const pinnedGroup = menu(page).getByRole("group", { name: "Pinned" })
  await expect(pinnedGroup.getByRole("button", { name: "Reorder" })).toHaveCount(0)
  expect(errors).toEqual([])

  // With multiple pinned sources on both compact sheet and Duo popover, Reorder switches rows to
  // 44px ↑ / ↓ buttons, changes order immediately, keeps the picker open and in place, and saves.
  for (const device of [AIR, DUO_OPEN]) {
    const app = await open(openApp, mock, device, {
      dataset: "sidebar",
      path: "/all",
      settings: { pinnedSources: [30, 31, 10] },
    })
    await openMenu(app.page)
    const group = menu(app.page).getByRole("group", { name: "Pinned" })
    const toggle = group.getByRole("button", { name: "Reorder" })
    await expect(toggle).toBeVisible()
    const toggleBox = await box(toggle)
    expect(toggleBox.height).toBeGreaterThanOrEqual(43.5)

    expect(
      await group
        .locator(".list-title-picker-name")
        .evaluateAll((nodes) => nodes.map((n) => n.textContent)),
    ).toEqual(["Source 30", "Source 31", "Source 10"])

    await toggle.click()
    await expect(group.getByRole("button", { name: "Done" })).toBeVisible()

    // Ensure the menu has scroll room so keeping scrollTop fixed is meaningful.
    await expander(app.page, "Tecnologia").click()
    const scroller = menu(app.page).locator(".list-title-picker-scroll")
    await scroller.evaluate((node) => {
      node.scrollTop = 24
    })
    const scrollBefore = await scroller.evaluate((node) => node.scrollTop)
    expect(scrollBefore).toBe(24)

    const moveFirstUp = group.getByRole("button", { name: "Move Source 30 up" })
    const moveSecondUp = group.getByRole("button", { name: "Move Source 31 up" })
    const moveLastDown = group.getByRole("button", { name: "Move Source 10 down" })
    await expect(moveFirstUp).toBeDisabled()
    await expect(moveLastDown).toBeDisabled()
    const arrowBox = await box(moveSecondUp)
    expect(Math.min(arrowBox.width, arrowBox.height)).toBeGreaterThanOrEqual(43.5)

    await moveSecondUp.click()
    await expect(menu(app.page)).toBeVisible()
    expect(
      await group
        .locator(".list-title-picker-name")
        .evaluateAll((nodes) => nodes.map((n) => n.textContent)),
    ).toEqual(["Source 31", "Source 30", "Source 10"])
    expect(await scroller.evaluate((node) => node.scrollTop)).toBe(scrollBefore)

    const stored = await app.page.evaluate(
      () => JSON.parse(localStorage.getItem("settings") ?? "{}").pinnedSources,
    )
    expect(stored).toEqual([31, 30, 10])
    await group.getByRole("button", { name: "Done" }).click()
    await expect(group.getByRole("button", { name: "Reorder" })).toBeVisible()
    expect(app.errors).toEqual([])
  }
})

test("SOURCES-FIRST-SEARCH: the results of a search start at the top, and so does their absence", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, AIR, { dataset: "sidebar", path: "/feed/30" })
  const scroller = menu(page).locator(".list-title-picker-scroll")
  const scrolled = () => scroller.evaluate((node) => Math.round(node.scrollTop))
  const search = menu(page).getByRole("searchbox").or(menu(page).getByRole("textbox"))
  const inView = async (locator) => {
    const [view, rect] = [await box(scroller), await box(locator)]
    return rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1
  }
  await openMenu(page)
  expect(await scrolled()).toBeGreaterThan(0)
  await search.fill("s")
  expect(await inView(menu(page).locator(".list-title-picker-item").first())).toBe(true)

  // Without a search the current source is in sight again.
  await search.fill("")
  await expect.poll(() => currentInSight(page).then(({ inside }) => inside)).toBe(true)

  // A folder closed further down keeps the menu's height; the words "no result" are still seen.
  const folder = expander(page, "Tecnologia")
  await folder.click()
  await expect(folder).toHaveAttribute("aria-expanded", "false")
  expect(await scrolled()).toBeGreaterThan(0)
  await search.fill("zzzz")
  expect(await inView(menu(page).locator(".list-title-picker-empty"))).toBe(true)

  // The height kept for a closed folder is gone once the reader is back at the top.
  await search.fill("")
  const last = expander(page, "Viagem")
  await last.click()
  await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight))
  await last.click()
  await expect(last).toHaveAttribute("aria-expanded", "false")
  await scroller.evaluate((node) => (node.scrollTop = 0))
  await expect
    .poll(() =>
      scroller.evaluate((node) => {
        const row = [...node.querySelectorAll(".list-title-picker-folder-head")].at(-1)
        const end = row.getBoundingClientRect().bottom - node.getBoundingClientRect().top
        return Math.round(node.scrollHeight - Math.max(end, node.clientHeight))
      }),
    )
    .toBeLessThanOrEqual(24)
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-NUMBERS: hidden unread numbers stay hidden in a folder's sources", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, AIR, {
    path: "/category/12",
    settings: { hideCounts: true },
  })
  await openMenu(page)
  await expect(folderSources(page)).toHaveCount(2)
  await expect(menu(page).locator(".list-title-picker-count")).toHaveCount(0)
  await expect(menu(page)).not.toContainText(/\d/)
  await expect(menu(page).getByRole("button", { name: "Slow Oven", exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-ONE: with one folder only, it starts open", async ({ openApp, mock }) => {
  const { page, errors } = await open(openApp, mock, AIR, {
    path: "/all",
    prepare: async ({ page }) => {
      await page.route(`${mock.url}/v1/categories*`, async (route) => {
        const response = await route.fetch()
        const categories = await response.json()
        await route.fulfill({ response, json: categories.filter(({ id }) => id === 12) })
      })
      await page.route(`${mock.url}/v1/feeds`, async (route) => {
        const response = await route.fetch()
        const feeds = await response.json()
        await route.fulfill({ response, json: feeds.filter((feed) => feed.category.id === 12) })
      })
    },
  })
  await openMenu(page)
  expect(await openFolders(page)).toEqual(["Collapse Kitchen"])
  await expect(folderSources(page)).toHaveCount(2)
  expect(errors).toEqual([])
})

/* ---------- the Sources page ---------- */

const card = (page, name) =>
  page.locator("section.sources-category").filter({ has: page.getByRole("heading", { name }) })
const cards = (page) => page.locator("section.sources-category")
const toggle = (page, name) => card(page, name).locator("button.sources-category-toggle")

const PAGE_DEVICES = [
  { id: "air", device: AIR, rail: false },
  { id: "duo-closed", device: DUO_CLOSED, rail: false },
  { id: "fold-closed", device: FOLD_CLOSED, rail: false, theme: "light" },
  { id: "duo-open", device: DUO_OPEN, rail: true },
  { id: "fold-open", device: FOLD_OPEN, rail: true },
]

for (const { id, device, rail, theme = "dark" } of PAGE_DEVICES) {
  test(`SOURCES-FIRST-PAGE-${id}: the folders come right after search and filters`, async ({
    openApp,
    mock,
  }, testInfo) => {
    const { page, errors } = await open(openApp, mock, device, { settings: { themeMode: theme } })
    await expect(cards(page).first()).toBeVisible()

    // Nothing that has nothing to show: no "Stale 0", no "Error 0".
    await expect(page.getByTestId("mode-all")).toBeVisible()
    await expect(page.getByTestId("mode-unread")).toBeVisible()
    await expect(page.getByTestId("filter-stale")).toHaveCount(0)
    await expect(page.getByTestId("filter-error")).toHaveCount(0)

    const chips = await box(page.locator(".sources-chips"))
    const first = await box(cards(page).first())
    const views = page.getByTestId("sources-views")
    if (rail) {
      // Catch up and Discover are on the rail: with no highlight there is nothing to draw.
      await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()
      await expect(views).toHaveCount(0)
      expect(first.top - chips.bottom).toBeLessThanOrEqual(16)
    } else {
      const line = await box(views)
      expect(line.height).toBeLessThanOrEqual(52)
      expect(line.top - chips.bottom).toBeLessThanOrEqual(8)
      expect(first.top - line.bottom).toBeLessThanOrEqual(16)
      await expect(page.getByRole("region", { name: "Views" })).toBeVisible()
      await expect(page.getByRole("heading", { name: "Views" })).toHaveCount(0)
      await expect(views.locator("svg.arco-icon-right")).toHaveCount(0)
      const catchUp = await box(page.getByTestId("sources-catch-up"))
      const discover = await box(page.getByTestId("sources-discover"))
      expect(Math.abs(catchUp.top - discover.top)).toBeLessThanOrEqual(1)
      expect(Math.abs(catchUp.width - discover.width)).toBeLessThanOrEqual(1)
      expect(Math.min(catchUp.height, discover.height)).toBeGreaterThanOrEqual(44)
    }
    if (id === "air") {
      expect(first.top).toBeLessThan(260)
    }

    // A closed folder shows what is inside, without growing, and points down.
    const kitchen = card(page, "Kitchen")
    const marks = kitchen.locator(".sources-category-marks")
    await expect(marks).toHaveAttribute("aria-hidden", "true")
    await expect(marks.locator(".source-mark")).toHaveCount(2)
    await expect(marks.locator(".source-mark").first()).toBeVisible()
    expect(await height(toggle(page, "Kitchen"))).toBeLessThanOrEqual(64.5)
    const count = await box(kitchen.locator(".sources-category-meta"))
    const mark = await box(marks.locator(".source-mark").first())
    expect(mark.width).toBe(20)
    expect(mark.left).toBeGreaterThanOrEqual(count.right)
    expect(mark.top).toBeLessThan(count.bottom)
    expect(mark.bottom).toBeGreaterThan(count.top)
    const chevron = kitchen.locator(".sources-category-chevron")
    const arrow = chevron.locator("svg.arco-icon-down")
    await expect(arrow).toHaveCSS("transform", "none")
    await page.screenshot({ path: testInfo.outputPath(`sources-${id}.png`) })

    await toggle(page, "Kitchen").click()
    await expect(kitchen.getByRole("link", { name: /Slow Oven/ })).toBeVisible()
    await expect(marks).toHaveCount(0)
    await expect(arrow).toHaveCSS("transform", /^matrix\(-1, /)
    expect(errors).toEqual([])
  })
}

const HIGHLIGHT = {
  id: "seed-1",
  account: "1:audit",
  entryId: 501,
  url: "https://feed21.example.invalid/story/501",
  title: "Canal boats carry the early shift across the old harbour",
  source: "Morning Lantern",
  publishedAt: "2026-01-02T06:00:00Z",
  quote: "morning crew arrives before the light",
  prefix: "The ",
  suffix: " does, and the work",
  position: 4,
  note: "",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
}

const seedHighlight = async ({ context }) => {
  await context.addInitScript((value) => {
    localStorage.setItem("highlights-v1", JSON.stringify({ version: 1, highlights: [value] }))
  }, HIGHLIGHT)
}

test("SOURCES-FIRST-RAIL: beside the rail or the sidebar only Highlights is a shortcut", async ({
  openApp,
  mock,
}) => {
  for (const device of [FOLD_OPEN, { width: 1280, height: 800 }]) {
    const { page, errors } = await open(openApp, mock, device, { prepare: seedHighlight })
    await expect(cards(page).first()).toBeVisible()
    const views = page.getByTestId("sources-views")
    await expect(views.getByRole("link")).toHaveText(["Highlights & Notes"])
    expect(await height(views)).toBeLessThanOrEqual(52)
    expect(errors).toEqual([])
  }
})

test("SOURCES-FIRST-THREE: with highlights, three shortcuts still share one line on a phone", async ({
  openApp,
  mock,
}, testInfo) => {
  for (const [id, device] of [
    ["air", AIR],
    ["duo-closed", DUO_CLOSED],
  ]) {
    for (const language of ["en-US", "pt-BR"]) {
      const { page, errors } = await open(openApp, mock, device, {
        prepare: seedHighlight,
        settings: { language },
      })
      await expect(cards(page).first()).toBeVisible()
      const views = page.getByTestId("sources-views")
      const cells = views.getByRole("link")
      await expect(cells).toHaveCount(3)
      expect(await height(views)).toBeLessThanOrEqual(52)
      const all = await cells.all()
      const rects = await Promise.all(all.map((cell) => box(cell)))
      expect(new Set(rects.map((rect) => Math.round(rect.top))).size).toBe(1)
      expect(Math.max(...rects.map((rect) => rect.width))).toBeLessThanOrEqual(
        Math.min(...rects.map((rect) => rect.width)) + 1,
      )
      expect(await splitWords(views)).toEqual([])
      await page.screenshot({ path: testInfo.outputPath(`three-${id}-${language}.png`) })
      expect(errors).toEqual([])
    }
  }
})

test("SOURCES-FIRST-FILTERS: Stale and Error appear with something to show, and stay while pressed", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, AIR, {
    prepare: () => mock.seedFeed(22, { state: "stale" }),
  })
  const stale = page.getByTestId("filter-stale")
  await expect(stale).toContainText("1")
  await expect(page.getByTestId("filter-error")).toHaveCount(0)
  await stale.click()
  await expect(stale).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("sources-views")).toHaveCount(0)

  // The source recovers while its filter is on: the chip stays until the reader leaves it.
  await page.getByRole("button", { name: "Actions for Pantry Dispatch" }).click()
  await page.getByRole("menuitem", { name: "Refresh source" }).click()
  await expect(stale).toContainText("0")
  await expect(stale).toHaveAttribute("aria-pressed", "true")
  await page.getByTestId("mode-all").click()
  await expect(stale).toHaveCount(0)
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-LOADING: no filter says a number before the server has given it", async ({
  openApp,
  mock,
}) => {
  const { context, page, errors } = await open(openApp, mock, AIR)
  await expect(page.getByTestId("mode-all")).toContainText(/[1-9]/u)

  const { promise: held, resolve: answer } = Promise.withResolvers()
  const wait = async (route) => {
    await held
    await route.continue().catch(() => null)
  }
  await context.route(`${mock.url}/**`, wait)
  await page.reload()
  await expect(page.locator(".sources-body .arco-skeleton")).toBeVisible()
  await expect(page.getByTestId("mode-all")).toHaveText("All")
  await expect(page.getByTestId("mode-unread")).toHaveText("Unread")

  await context.unroute(`${mock.url}/**`, wait)
  answer()
  await expect(page.getByTestId("mode-all")).toHaveText(/^All\s*[1-9]/u)
  await expect(page.getByTestId("mode-unread")).toHaveText(/^Unread\s*[1-9]/u)
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-COUNTS: with the Unread filter, nothing is said to be missing before the counts come", async ({
  openApp,
  mock,
}) => {
  // The first visit, with no count kept on the device: a failure, with a way to ask again.
  const { context, page, errors } = await open(openApp, mock, AIR, {
    settings: { showUnreadFeedsOnly: true },
    prepare: () => mock.fault("counters", "500"),
  })
  const nothing = page.getByText("No sources match.")
  await expect(page.getByText("Unable to load sources")).toBeVisible()
  await expect(page.getByTestId("mode-unread")).toHaveText("Unread")
  await expect(nothing).toHaveCount(0)
  await mock.fault("counters", "none")
  await page.locator(".sources-body").getByRole("button", { name: "Retry" }).click()
  await expect(cards(page).first()).toBeVisible()
  const folders = await cards(page).count()
  const failures = errors.length

  // While they are on their way, the list waits.
  const address = `${mock.url}/v1/feeds/counters`
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const wait = async (route) => {
    await held
    await route.continue().catch(() => null)
  }
  await context.route(address, wait)
  await page.reload()
  await expect(page.getByTestId("mode-all")).toHaveText(/^All\s*[1-9]/u)
  await expect(page.getByTestId("mode-unread")).toHaveText("Unread")
  await expect(page.locator(".sources-body .arco-skeleton")).toBeVisible()
  await expect(nothing).toHaveCount(0)
  await context.unroute(address, wait)
  answer()
  await expect(cards(page)).toHaveCount(folders)
  expect(errors.slice(failures)).toEqual([])
})

test("SOURCES-FIRST-MARKS: a folder is as tall with its sources' marks as without them", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, DUO_CLOSED, {
    prepare: async () => {
      await mock.seedFeed(21, { state: "error", message: "Fixture parse error", count: 3 })
      await mock.seedFeed(22, { state: "stale" })
    },
  })
  await expect(page.locator(".sources-category .source-pill").first()).toBeVisible()
  await expect(page.locator(".sources-category-marks").first()).toBeAttached()
  const taller = await page.evaluate(() => {
    const body = document.querySelector(".sources-body")
    const heights = () =>
      [...document.querySelectorAll(".sources-category")].map((node) => node.offsetHeight).join(",")
    const marks = [...document.querySelectorAll(".sources-category-marks")]
    const found = []
    for (let width = 240; width <= 420; width += 1) {
      body.style.width = `${width}px`
      const withMarks = heights()
      for (const node of marks) {
        node.style.display = "none"
      }
      const without = heights()
      for (const node of marks) {
        node.style.display = ""
      }
      if (withMarks !== without) {
        found.push([width, withMarks, without])
      }
    }
    return found
  })
  expect(taller).toEqual([])
  expect(errors).toEqual([])
})

/* ---------- the open book: two columns that stack on their own ---------- */

const columns = (page) =>
  page.locator(".sources-column").evaluateAll((nodes) =>
    nodes.map((column) =>
      [...column.children].map((node) => {
        const rect = node.getBoundingClientRect()
        const name =
          node.querySelector(".sources-category-name")?.textContent ?? node.getAttribute("class")
        return { name, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
      }),
    ),
  )
const folderNames = (column) =>
  column.map(({ name }) => name).filter((name) => !name.startsWith("sources-"))
// The space between neighbours of one column.
const gaps = (column) =>
  column.slice(1).map((item, index) => Math.round(item.top - column[index].bottom))

// Folders are listed by name.
const CATALOGUE = [
  "Ciência",
  "Cultura",
  "Economia",
  "Esportes",
  "Mundo",
  "Saúde",
  "Tecnologia",
  "Viagem",
]

test("SOURCES-FIRST-BOOK: on the open Duo each column stacks on its own and no folder changes page", async ({
  openApp,
  mock,
}, testInfo) => {
  const { page, errors } = await open(openApp, mock, DUO_OPEN, { dataset: "sidebar" })
  await expect(cards(page)).toHaveCount(8)
  const before = await columns(page)
  expect(before).toHaveLength(2)
  const [left, right] = before
  // The catalogue's order, the left page first; the keyboard reads it the same way.
  expect([...folderNames(left), ...folderNames(right)]).toEqual(CATALOGUE)
  expect(folderNames(left)).toEqual(CATALOGUE.slice(0, 3))
  expect(left.every((item) => item.right <= CREASE[0])).toBe(true)
  expect(right.every((item) => item.left >= CREASE[1])).toBe(true)
  // The right page starts at the top of the page, beside the title.
  expect(right[0].top).toBeLessThanOrEqual((await top(page.locator(".sources-title"))) + 8)
  await expect(
    card(page, "Tecnologia").locator(".sources-category-marks .source-mark"),
  ).toHaveCount(5)

  // A folder opened on either side pushes only what is under it in the same column.
  for (const name of ["Ciência", "Tecnologia"]) {
    await toggle(page, name).click()
    await expect(toggle(page, name)).toHaveAttribute("aria-expanded", "true")
    const after = await columns(page)
    expect(after.map((column) => folderNames(column))).toEqual(
      before.map((column) => folderNames(column)),
    )
    for (const column of after) {
      expect(gaps(column).every((gap) => gap === 12)).toBe(true)
    }
    expect(await inBand(page, ".sources-page", CREASE)).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`book-${name}.png`) })
    await toggle(page, name).click()
  }
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-BOOK-SEARCH: opening and closing the Duo keeps the search in use", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, DUO_CLOSED, { dataset: "sidebar" })
  const search = page.getByTestId("source-search")
  await expect(cards(page).first()).toBeVisible()
  await search.click()
  await search.pressSequentially("Source 3")
  await search.evaluate((node) => {
    globalThis.searchField = node
  })
  const kept = () =>
    search.evaluate(
      (node) => node === globalThis.searchField && node === document.activeElement && node.value,
    )
  const cdp = await page.context().newCDPSession(page)
  for (const { insets, width, height: tall } of [DUO_OPEN, DUO_CLOSED]) {
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
    await page.setViewportSize({ width, height: tall })
    await expect(page.locator(".app")).toHaveAttribute(
      "data-window-class",
      width === 951 ? "MEDIUM" : "COMPACT",
    )
    expect(await kept()).toBe("Source 3")
  }
  // While filtering, both pages of the open book are used.
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: DUO_OPEN.insets })
  await page.setViewportSize({ width: DUO_OPEN.width, height: DUO_OPEN.height })
  await expect
    .poll(() => columns(page).then((pages) => pages.map((column) => column.length > 0)))
    .toEqual([true, true])
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-BOOK-FOCUS: the focus goes along with a folder that changes page", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, DUO_CLOSED, { dataset: "sidebar" })
  await expect(cards(page)).toHaveCount(8)
  const last = page.getByRole("region", { name: "Viagem" })
  await last.locator(".sources-category-toggle").focus()
  const cdp = await page.context().newCDPSession(page)
  for (const { insets, width, height: tall, columns: filled } of [
    { ...DUO_OPEN, columns: [true, true] },
    { ...DUO_CLOSED, columns: [true, false] },
  ]) {
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
    await page.setViewportSize({ width, height: tall })
    await expect
      .poll(() => columns(page).then((pages) => pages.map((column) => column.length > 0)))
      .toEqual(filled)
    await expect(last.locator(".sources-category-toggle")).toBeFocused()
  }
  expect(errors).toEqual([])
})

test("SOURCES-FIRST-BOOK-ATTENTION: what needs attention stays on the left page, with no hole beside it", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await open(openApp, mock, DUO_OPEN, {
    prepare: async () => {
      for (const id of [21, 22]) {
        await mock.seedFeed(id, { state: "error", message: "Fixture parse error", count: 3 })
      }
    },
  })
  await expect(page.getByTestId("sources-attention")).toBeVisible()
  const [left, right] = await columns(page)
  // Two cards on show are taller than the four folders: all of them go to the right page.
  expect(folderNames(left)).toEqual([])
  expect(folderNames(right)).toEqual(["Cities", "Gadgets", "Kitchen", "Science Desk"])
  expect(gaps(right).every((gap) => gap === 12)).toBe(true)
  expect(await inBand(page, ".sources-page", CREASE)).toEqual([])
  expect(errors).toEqual([])
})

/* ---------- large text and Portuguese ---------- */

for (const [id, device] of [
  ["air", AIR],
  ["duo-closed", DUO_CLOSED],
]) {
  test(`SOURCES-FIRST-TEXT-${id}: in Portuguese at 200% text no word is cut and every target holds`, async ({
    openApp,
    mock,
  }, testInfo) => {
    const { page, errors } = await open(openApp, mock, device, { settings: { language: "pt-BR" } })
    await expect(cards(page).first()).toBeVisible()
    await page.addStyleTag({ content: "html { font-size: 200% !important }" })
    const fits = () =>
      page.evaluate(() => {
        const scroller = document.querySelector(".sources-page")
        return scroller.scrollWidth <= scroller.clientWidth + 1
      })

    const views = page.getByTestId("sources-views")
    const cells = await views.getByRole("link").all()
    expect(cells).toHaveLength(2)
    expect(await splitWords(views)).toEqual([])
    for (const cell of cells) {
      const rect = await box(cell)
      expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44)
    }
    expect(await splitWords(page.locator(".sources-category-name"))).toEqual([])
    expect(await splitWords(page.locator(".sources-category-meta"))).toEqual([])
    expect(await fits()).toBe(true)
    // No mark is cut in half: it is on show whole, or not at all.
    const cut = await page.locator(".sources-category-marks").evaluateAll((strips) =>
      strips.flatMap((strip) => {
        const view = strip.getBoundingClientRect()
        return [...strip.querySelectorAll(".source-mark")].filter((mark) => {
          const rect = mark.getBoundingClientRect()
          const onShow = rect.top < view.bottom - 1
          return onShow && (rect.left < view.left - 1 || rect.right > view.right + 1)
        })
      }),
    )
    expect(cut).toHaveLength(0)
    await page.screenshot({ path: testInfo.outputPath(`sources-text-${id}.png`) })

    await page.goto("/category/12")
    await page.addStyleTag({ content: "html { font-size: 200% !important }" })
    await openMenu(page)
    const expand = menu(page).locator(".list-title-picker-expand[aria-expanded=true]")
    await expect(expand).toHaveAccessibleName("Recolher Kitchen")
    const target = await box(expand)
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(43.5)
    expect(target.right).toBeLessThanOrEqual(device.width - (device.insets?.right ?? 0))
    await expect(folderSources(page)).toHaveCount(2)
    expect(await splitWords(menu(page).locator(".list-title-picker-name"))).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`menu-text-${id}.png`) })
    expect(errors).toEqual([])
  })
}
