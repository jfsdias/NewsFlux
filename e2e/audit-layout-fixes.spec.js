import { expect, test } from "./support/fixtures.js"

/*
 * AUDIT-FIX — three layout defects found by design audits, asserted as geometry:
 *  1. On a phone the floating "Mark all as read" control must not sit over row content: it is a
 *     compact circular icon button and the list ends clear of it and of the bottom navigation.
 *  2. The phone card layout caps its image so at least two cards fit between header and navigation.
 *  3. On a wide window the editorial header and pill row share the list column's left edge, with
 *     the same gutter from the navigation rail.
 */

const PHONE = { width: 390, height: 844 }
const DUO_OPEN = { width: 951, height: 669 }
const LIST_SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"
const MIN_TOUCH_TARGET = 44

const openList = (openApp, { viewport, layout, path = "/all", settings = {} }) =>
  openApp({
    path,
    ...viewport,
    touch: true,
    settings: {
      articleListLayout: layout,
      // Geometry assertions are about the base list; feed triage (badges, collapsed groups)
      // has its own spec in e2e/feed-triage.spec.js.
      feedTriage: false,
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
      ...settings,
    },
  })

const rect = (box) =>
  box ? { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height } : null
const intersects = (a, b) =>
  a.left < b.right - 0.5 &&
  a.right > b.left + 0.5 &&
  a.top < b.bottom - 0.5 &&
  a.bottom > b.top + 0.5

// Scrolls the virtualised list to its end until the scroll height stops growing.
const scrollToEnd = async (page) => {
  let previous = -1
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const height = await page
      .locator(LIST_SCROLLER)
      .first()
      .evaluate((node) => {
        node.scrollTop = node.scrollHeight
        return node.scrollHeight
      })
    await page.waitForTimeout(120)
    if (height === previous) {
      break
    }
    previous = height
  }
  await page.waitForTimeout(250)
}

for (const layout of ["column", "card"]) {
  test(`AUDIT-FIX-1-${layout}: the phone list ends clear of a compact Mark all button and the navigation`, async ({
    openApp,
  }) => {
    const { page } = await openList(openApp, { viewport: PHONE, layout })
    const button = page.getByRole("button", { name: "Mark all as read", exact: true })
    await expect(button).toBeVisible()
    await scrollToEnd(page)

    const buttonBox = await button.boundingBox()
    const navBox = await page.locator(".compact-nav-bar .compact-nav-items").boundingBox()
    const lastRow = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".article-entry-card-shell")]
      const last = rows.toSorted(
        (a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom,
      )[0]
      const box = last.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    })

    expect(buttonBox.width).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET)
    expect(buttonBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET)
    // Icon only: the pill's text no longer takes width.
    expect(buttonBox.width).toBeLessThanOrEqual(64)
    expect(intersects(rect(lastRow), rect(buttonBox))).toBe(false)
    expect(intersects(rect(lastRow), rect(navBox))).toBe(false)
  })
}

test("AUDIT-FIX-2: the phone card layout fits at least two whole cards above the navigation", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, { viewport: PHONE, layout: "card" })
  await expect(page.locator(".article-entry-card-shell").first()).toBeVisible()
  await page
    .locator(LIST_SCROLLER)
    .first()
    .evaluate((node) => {
      node.scrollTop = 0
    })
  await page.waitForTimeout(300)
  const metrics = await page.evaluate(() => {
    const header = document.querySelector(".search-and-sort-bar-compact").getBoundingClientRect()
    const nav = document
      .querySelector(".compact-nav-bar .compact-nav-items")
      .getBoundingClientRect()
    const cards = [...document.querySelectorAll(".article-entry-card-shell")].map((card) => {
      const box = card.getBoundingClientRect()
      return { top: box.top, bottom: box.bottom, height: box.height }
    })
    const media = document.querySelector(
      ".article-entry-card-shell img, .article-entry-card-shell .grid-card-media",
    )
    return {
      headerBottom: header.bottom,
      navTop: nav.top,
      cards,
      mediaHeight: media?.getBoundingClientRect().height,
    }
  })
  const whole = metrics.cards.filter(
    (card) => card.top >= metrics.headerBottom - 0.5 && card.bottom <= metrics.navTop + 0.5,
  )
  expect(whole.length).toBeGreaterThanOrEqual(2)
})

test("AUDIT-FIX-3: the editorial header, pill row and list share one left edge clear of the rail", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, {
    viewport: DUO_OPEN,
    layout: "editorial",
    path: "/feed/1",
    settings: { themeMode: "dark" },
  })
  await expect(page.locator(".list-pill-bar")).toBeVisible()
  await expect(page.locator("[data-editorial-module] a.article-entry").first()).toBeVisible()
  const edges = await page.evaluate(() => {
    const left = (selector) => document.querySelector(selector)?.getBoundingClientRect().left
    const rail = document.querySelector(".medium-navigation-rail, .desktop-sidebar-slot .sidebar")
    const pills = document.querySelector(".list-pill-bar > *")
    return {
      railRight: rail?.getBoundingClientRect().right,
      title: left(".list-title-text") ?? left(".list-title"),
      pills: pills?.getBoundingClientRect().left,
      row: document.querySelector(".editorial-section-title").getBoundingClientRect().left,
      sectionTitle: left(".editorial-section-title"),
      innerWidth: window.innerWidth,
    }
  })
  expect(Math.abs(edges.title - edges.row)).toBeLessThanOrEqual(2)
  expect(Math.abs(edges.pills - edges.row)).toBeLessThanOrEqual(2)
  expect(edges.title - edges.railRight).toBeGreaterThanOrEqual(12)
  expect(edges.pills - edges.railRight).toBeGreaterThanOrEqual(12)
})
