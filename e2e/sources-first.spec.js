import { box, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * SOURCES-FIRST — the owner reads by opening one source after the other. The title menu reaches any
 * source: a folder opens its sources in place, and the one on screen starts open.
 */

const AIR = { width: 420, height: 912, userAgent: IPHONE_UA, insets: { bottom: 34 } }
const DUO_OPEN = {
  width: 951,
  height: 669,
  userAgent: IPHONE_UA,
  insets: { right: 84, bottom: 34 },
}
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

/* ---------- the title menu ---------- */

const menu = (page) => page.getByRole("dialog", { name: "Go to" })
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

test("SOURCES-FIRST-PINNED: a pinned current source is shown by its pinned row", async ({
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
