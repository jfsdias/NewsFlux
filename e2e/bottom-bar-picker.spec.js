import { IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * BAR-PICK — the compact bottom bar shows at most 4 destinations picked by the owner in
 * Settings › Appearance › Bottom bar (DESIGN.md §6.1; default Home, Today, Starred, Sources).
 *
 *  1. At 390x844 with no stored pick the bar shows exactly the default 4 (home, today, starred,
 *     sources — "all" hidden), in canonical order, every tab >= 44px tall, no label ellipsized.
 *  2. At 344x882 a stored pick ["sources","all","home"] renders in canonical order
 *     (home, all, sources): the bar order never follows the pick order.
 *  3. Toggling a row in the picker changes the bar immediately and survives a reload; the stored
 *     settings keep the pick.
 *  4. With 4 picks on, the unchecked rows are disabled with the "Turn one off to pick another."
 *     hint; every row is a >= 44px target.
 *  5. With 2 picks on, the checked rows are disabled with the "Keep at least 2." hint (344x882).
 *  6. On a route whose destination is hidden (/all with the default pick) the bar shows no active
 *     item and never shrinks to a pill on scroll; the shown tabs still navigate.
 *  7. A corrupted stored value (unknown keys, duplicates, 5 valid keys, or a single key) falls
 *     back to the default 4 (checked at 344x882).
 *  8. At 344x882 with Today and Starred hidden (pick home/all/sources), both are reachable by
 *     tapping only: bar tab to a list page, then the title picker's top rows (hidden
 *     destinations, canonical order) navigate to /today and /starred.
 *  9. Same reachability at 420x912.
 * 10. With the default pick, /all is reachable by tapping only via the picker's existing
 *     "All folders" row (no duplicate row for a hidden "All").
 *
 * Reachability of a hidden destination (verified, no new navigation invented): the medium rail
 * (MediumNavigation, every width >= 600 incl. phone landscape) and the desktop sidebar show Highlights with
 * their fixed destinations; on compact itself /all and every category come from the list title picker, feeds and
 * categories from the picker, Home lanes and the Sources page, /history from the list menu.
 */

const PHONE_390 = { width: 390, height: 844 }
const PHONE_344 = { width: 344, height: 882 }
const LIST_SCROLLER = ".entry-list.adaptive-scroll-area-native"
const NAV = '[data-testid="compact-nav-bar"]'
const NAV_ITEMS_SELECTOR = `${NAV} .compact-nav-item`
const DEFAULT_PICK = ["home", "today", "starred", "sources"]

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 80))),
      ),
  )

const openPhone = async (openApp, { path = "/", viewport = PHONE_390, settings } = {}) => {
  const { page } = await openApp({
    path,
    ...viewport,
    touch: true,
    deviceScaleFactor: 2,
    // No `settings` argument means no seed init script, so a reload keeps what the page stored
    // (BAR-PICK-3 asserts exactly that).
    ...(settings
      ? {
          settings: {
            markReadBy: "manually",
            markReadOnScroll: false,
            showStatus: "all",
            ...settings,
          },
        }
      : {}),
  })
  await expect(page.locator(NAV)).toBeVisible()
  await settle(page)
  return page
}

const navKeys = (page) =>
  page
    .locator(NAV_ITEMS_SELECTOR)
    .evaluateAll((elements) => elements.map((element) => element.dataset.navKey))

const activeNavKeys = (page) =>
  page
    .locator(`${NAV_ITEMS_SELECTOR}.compact-nav-item-active`)
    .evaluateAll((elements) => elements.map((element) => element.dataset.navKey))

const pillState = (page) => page.locator(NAV).evaluate((element) => element.dataset.pill ?? null)

// Opens Settings › Appearance on the phone and returns the picker rows.
const openBottomBarPicker = async (page) => {
  await page.getByRole("button", { name: "Account and settings" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-settings-tab-key="appearance"]').click()
  await expect(dialog.getByRole("heading", { name: "Look and bars", level: 1 })).toBeVisible()
  const picker = page.getByTestId("bottom-bar-picker")
  await expect(picker).toBeVisible()
  return { dialog, picker }
}

const closeSettings = async (page, dialog) => {
  // Escape steps back from the subpage to the list, then closes Settings.
  await page.keyboard.press("Escape")
  await expect(dialog.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
}

test("BAR-PICK-1-390: at 390x844 the default bar shows exactly Home, Today, Starred, Sources — 4 tabs, canonical order, >= 44px, no ellipsized label", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, { path: "/", viewport: PHONE_390 })

  expect(await navKeys(page)).toEqual(DEFAULT_PICK)
  expect(await activeNavKeys(page)).toEqual(["home"])

  const items = page.locator(NAV_ITEMS_SELECTOR)
  const count = await items.count()
  expect(count).toBe(4)
  for (let index = 0; index < count; index += 1) {
    const box = await items.nth(index).boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(44)
    // The label fits its tab at this width (the picker's own rows additionally never ellipsize).
    const metrics = await items
      .nth(index)
      .locator(".compact-nav-label")
      .evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }))
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  }
})

test("BAR-PICK-2-344: at 344x882 a stored pick renders in canonical order, not pick order", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, {
    path: "/sources",
    viewport: PHONE_344,
    settings: { compactNavDestinations: ["sources", "all", "home"] },
  })

  expect(await navKeys(page)).toEqual(["home", "all", "sources"])
  expect(await activeNavKeys(page)).toEqual(["sources"])
  const box = await page.locator(NAV_ITEMS_SELECTOR).first().boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)
})

const checkHiddenCounts = async (openApp, mock, viewport) => {
  const page = await openPhone(openApp, { viewport })
  // One source with a provider error, so the Sources page has a health count to keep.
  await page.route(`${mock.url}/v1/feeds`, async (route) => {
    const response = await route.fetch()
    const feeds = await response.json()
    Object.assign(feeds[1], { parsing_error_count: 3, parsing_error_message: "Fixture error" })
    await route.fulfill({ response, json: feeds })
  })
  const today = page.getByTestId("compact-nav-today")
  await expect(today.locator(".compact-nav-badge")).toBeVisible()
  const { dialog } = await openBottomBarPicker(page)
  await dialog.getByRole("button", { name: "Back to Settings" }).click()
  await dialog.locator('[data-settings-tab-key="lists"]').click()
  await dialog.getByRole("switch", { name: "Hide unread numbers" }).click()
  await closeSettings(page, dialog)
  await expect(today).toHaveAccessibleName("Today, unread stories")
  await page.reload()
  await expect(today).toHaveAccessibleName("Today, unread stories")
  await expect(today.locator(".navigation-unread-dot")).toBeVisible()
  await expect(page.locator(NAV)).not.toContainText(/\d/)
  await expect(
    page.getByTestId("compact-nav-starred").locator(".navigation-unread-dot"),
  ).toHaveCount(0)
  await today.click()
  await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
  await expect(page.locator(".list-header-overlay")).not.toContainText(/\d/)
  await expect(page.locator(".list-header-count")).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath(`hidden-list-${viewport.width}.png`) })
  await openTitlePicker(page)
  await expect(page.locator(".list-title-picker-item").first()).toBeVisible()
  await expect(page.locator(PICKER_SHEET)).not.toContainText(/\d/)
  await expect(page.locator(".list-title-picker-count")).toHaveCount(0)
  await page.screenshot({
    path: test.info().outputPath(`hidden-picker-${viewport.width}.png`),
  })
  await page.keyboard.press("Escape")
  await page.getByTestId("compact-nav-sources").click()
  await expect(page.locator(".sources-category-name").first()).toBeVisible()
  // How many sources there are is not an unread number, and stays.
  await expect(page.locator(".sources-category-meta").first()).toHaveText(/^\d+ sources?$/)
  await expect(page.getByTestId("mode-all")).toContainText(/\d/)
  await expect(page.getByTestId("filter-error")).toContainText(/\d/)
  await expect(page.getByTestId("mode-unread")).not.toContainText(/\d/)
  await expect(page.locator(".sources-page .count-badge")).toHaveCount(0)
  await page.screenshot({
    path: test.info().outputPath(`hidden-sources-${viewport.width}.png`),
  })
  // The phone has no side rail: the Sources page itself leads to Catch up.
  await page.locator(".sources-page").getByText("Catch up", { exact: true }).click()
  await expect(page.locator(".morning-title")).toBeVisible()
  await expect(page.locator(".morning-heading")).not.toContainText(/\d/)
}

const captureHighlightsNavigation = async (openApp) => {
  for (const [name, width, height] of [
    ["air", 420, 912],
    ["duo-closed", 466, 678],
    ["duo-open", 951, 669],
    ["fold-open", 933, 704],
    ["desktop", 1280, 800],
  ]) {
    const duo = name.startsWith("duo")
    const { context, page } = await openApp({
      path: null,
      width,
      height,
      touch: name !== "desktop",
      userAgent: duo ? IPHONE_UA : undefined,
      deviceScaleFactor: 1,
      settings: {
        themeMode: "dark",
        compactNavDestinations: ["home", "starred", "highlights", "sources"],
      },
    })
    if (duo) {
      const cdp = await context.newCDPSession(page)
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { right: 84, bottom: 34 } })
    }

    await page.goto("/settings")
    const dialog = page.getByRole("dialog", { name: "Settings" })
    await dialog.locator('[data-settings-tab-key="appearance"]').click()
    const picker = dialog.getByTestId("bottom-bar-picker")
    await expect(picker.getByTestId("bottom-bar-pick-highlights")).toBeChecked()
    await picker.scrollIntoViewIfNeeded()
    await page.screenshot({
      path: test.info().outputPath(`picker-${name}.png`),
      animations: "disabled",
    })

    await page.goto("/highlights")
    const selected =
      width < 600
        ? page.getByTestId("compact-nav-highlights")
        : width < 993
          ? page.locator('[data-nav-key="starred"] + [data-nav-key="highlights"]')
          : page.locator(
              '.custom-menu-link[href="/starred"] + .custom-menu-link[href="/highlights"]',
            )
    await expect(selected).toHaveAttribute("aria-current", "page")
    await expect(selected).toHaveAccessibleName(width < 993 ? "Highlights" : "Highlights & Notes")
    await page.screenshot({
      path: test.info().outputPath(`nav-${name}.png`),
      animations: "disabled",
    })
    await page.close()
  }
}

test("BAR-PICK-3: toggling a row in the Bottom bar picker changes the bar and survives a reload", async ({
  mock,
  openApp,
}) => {
  test.slow()
  // No seeded settings: the pick the scenario makes in the UI is the only stored one.
  const page = await openPhone(openApp, { path: "/", viewport: PHONE_390 })
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)

  const { dialog, picker } = await openBottomBarPicker(page)
  await expect(picker.getByTestId("bottom-bar-pick-today")).toBeChecked()
  // 4 picks are on, so the unchecked "all" row is locked meanwhile.
  await expect(picker.getByTestId("bottom-bar-pick-all")).toBeDisabled()
  await picker.getByTestId("bottom-bar-pick-today").click()
  await expect(picker.getByTestId("bottom-bar-pick-today")).not.toBeChecked()

  await closeSettings(page, dialog)
  expect(await navKeys(page)).toEqual(["home", "starred", "sources"])
  expect(await activeNavKeys(page)).toEqual(["home"])

  // The pick is persisted through the settings encode path and survives a reload.
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem("settings"))?.compactNavDestinations),
    )
    .toEqual(["home", "starred", "sources"])
  await page.reload()
  await expect(page.locator(NAV)).toBeVisible()
  await settle(page)
  expect(await navKeys(page)).toEqual(["home", "starred", "sources"])

  const highlightsLabel = "Highlights & Notes"
  await page.getByTestId("compact-nav-starred").click()
  await openTitlePicker(page)
  await page.getByTestId("list-title-pick-highlights").click()
  await expect(page).toHaveURL(/\/highlights$/)
  expect(await activeNavKeys(page)).toEqual([])

  await page.getByTestId("compact-nav-home").click()
  const reopened = await openBottomBarPicker(page)
  const highlightsPick = reopened.picker.getByRole("checkbox", { name: highlightsLabel })
  await highlightsPick.click()
  await expect(highlightsPick).toBeChecked()
  await closeSettings(page, reopened.dialog)
  expect(await navKeys(page)).toEqual(["home", "starred", "highlights", "sources"])

  const highlightsTab = page.getByRole("button", { name: "Highlights", exact: true })
  await highlightsTab.tap()
  await expect(page).toHaveURL(/\/highlights$/)
  await expect(highlightsTab).toHaveAttribute("aria-current", "page")
  // One line, like the other names of the bar.
  const labelFits = await highlightsTab.locator(".compact-nav-label").evaluate((label) => {
    const tab = label.closest("button").getBoundingClientRect()
    const bar = label.closest(".compact-nav-items").getBoundingClientRect()
    const text = label.getBoundingClientRect()
    return (
      label.scrollWidth <= label.clientWidth + 1 &&
      tab.top >= bar.top &&
      tab.bottom <= bar.bottom &&
      text.bottom <= tab.bottom
    )
  })
  expect(labelFits).toBe(true)

  for (const viewport of [
    { width: 420, height: 912 },
    { width: 475, height: 751 },
  ]) {
    await checkHiddenCounts(openApp, mock, viewport)
  }
  for (const [width, height] of [
    [933, 704],
    [951, 669],
  ]) {
    const { page: wide } = await openApp({
      path: "/today",
      width,
      height,
      touch: true,
      userAgent: width === 951 ? IPHONE_UA : undefined,
      settings: { hideCounts: true },
    })
    const rail = wide.getByTestId("medium-navigation-rail")
    await expect(wide.getByTestId("medium-nav-today")).toHaveAccessibleName("Today, unread stories")
    await expect(rail.locator(".navigation-unread-dot").first()).toHaveCSS("width", "8px")
    await expect(rail).not.toContainText(/\d/)
    const highlightsLink = wide.getByTestId("medium-nav-highlights")
    await expect(highlightsLink).toHaveAccessibleName("Highlights")
    await expect(wide.locator(".entry-list a.article-entry").first()).toBeVisible()
    await expect(wide.locator(".list-title-count")).toHaveCount(0)
    await wide.screenshot({ path: test.info().outputPath(`hidden-rail-${width}.png`) })
  }
  await captureHighlightsNavigation(openApp)
})

test("BAR-PICK-4-limit: with 4 picks on, the unchecked rows are disabled with the max hint, rows >= 44px", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, { path: "/", viewport: PHONE_390 })

  const { dialog, picker } = await openBottomBarPicker(page)
  for (const key of DEFAULT_PICK) {
    await expect(picker.getByTestId(`bottom-bar-pick-${key}`)).toBeChecked()
  }
  const allBox = picker.getByTestId("bottom-bar-pick-all")
  await expect(allBox).toBeDisabled()
  await expect(page.getByTestId("bottom-bar-picker-hint")).toHaveText(
    "Turn one off to pick another.",
  )

  const rows = picker.locator(".bottom-bar-picker-row")
  expect(await rows.count()).toBe(6)
  for (let index = 0; index < 6; index += 1) {
    const box = await rows.nth(index).boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(44)
    const label = rows.nth(index).locator(".bottom-bar-picker-label")
    const metrics = await label.evaluate((element) => ({
      overflow: getComputedStyle(element).textOverflow,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }))
    expect(metrics.overflow).not.toBe("ellipsis")
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  }
  // The bar itself still shows the default 4.
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)

  await closeSettings(page, dialog)
})

test("BAR-PICK-5-minimum-344: with 2 picks on, the checked rows are disabled with the min hint at 344x882", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, {
    path: "/",
    viewport: PHONE_344,
    settings: { compactNavDestinations: ["home", "sources"] },
  })
  expect(await navKeys(page)).toEqual(["home", "sources"])

  const { dialog, picker } = await openBottomBarPicker(page)
  await expect(picker.getByTestId("bottom-bar-pick-home")).toBeChecked()
  await expect(picker.getByTestId("bottom-bar-pick-home")).toBeDisabled()
  await expect(picker.getByTestId("bottom-bar-pick-sources")).toBeChecked()
  await expect(picker.getByTestId("bottom-bar-pick-sources")).toBeDisabled()
  await expect(picker.getByTestId("bottom-bar-pick-all")).toBeEnabled()
  await expect(page.getByTestId("bottom-bar-picker-hint")).toHaveText("Keep at least 2.")

  await closeSettings(page, dialog)
})

test("BAR-PICK-6-hidden-active: on /all with the default pick the bar shows no active item and no pill on scroll, and shown tabs still navigate", async ({
  openApp,
  mock,
}) => {
  const page = await openPhone(openApp, { path: "/all", viewport: PHONE_390 })
  // "all" is hidden by the default pick: the route is active but no tab is.
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)
  expect(await activeNavKeys(page)).toEqual([])

  // Make the list scrollable, then wheel down: the pill must NOT appear (same as /history).
  await mock.inject(600, { feed: 1 })
  await page.reload()
  await expect(page.locator(LIST_SCROLLER).first()).toBeVisible()
  await expect(page.locator(`${LIST_SCROLLER} [role="list"] a.article-entry`).first()).toBeVisible()
  await expect(page.locator(NAV)).toBeVisible()
  await settle(page)
  expect(await activeNavKeys(page)).toEqual([])

  const box = await page.locator(LIST_SCROLLER).first().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 300))
  await page.mouse.wheel(0, 160)
  await settle(page)
  expect(await pillState(page)).toBeNull()
  expect(await page.locator(`${NAV}.compact-nav-bar-pill`).count()).toBe(0)
  // The full bar stays and its tabs navigate.
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)
  await page.getByTestId("compact-nav-today").click()
  await expect(page).toHaveURL(/\/today$/u)
  await expect(page.getByTestId("compact-nav-today")).toHaveAttribute("aria-current", "page")
})

test("BAR-PICK-7-corrupt-344: a corrupted stored pick falls back to the default 4 at 344x882", async ({
  openApp,
}) => {
  // Five valid keys (more than 4) and a single valid key (fewer than 2) both fall back.
  const fiveKeys = await openPhone(openApp, {
    path: "/",
    viewport: PHONE_344,
    settings: {
      compactNavDestinations: ["bogus", "home", "all", "today", "starred", "sources", "all"],
    },
  })
  expect(await navKeys(fiveKeys)).toEqual(DEFAULT_PICK)

  const oneKey = await openPhone(openApp, {
    path: "/",
    viewport: PHONE_344,
    settings: { compactNavDestinations: ["only-one", 7, null] },
  })
  expect(await navKeys(oneKey)).toEqual(DEFAULT_PICK)
})

// --- BAR-PICK reachability: on compact portrait, hidden destinations are reachable by tapping
// only, through the list title picker (lead decision). No URL is opened after the start page.

const TITLE_PICKER_BUTTON = ".search-and-sort-bar-compact .list-title-button"
const PICKER_SHEET = ".list-title-picker-sheet"

const pickerNavTestIds = (page) =>
  page
    .locator(`${PICKER_SHEET} [data-testid]`)
    .evaluateAll((elements) => elements.map((element) => element.dataset.testid))

const openTitlePicker = async (page) => {
  await page.locator(TITLE_PICKER_BUTTON).click()
  await expect(page.getByRole("dialog", { name: "Go to" })).toBeVisible()
  // Its rows come from a file of their own, which a quick tap may still wait for.
  await expect(page.locator(`${PICKER_SHEET} .list-title-picker-item`).first()).toBeVisible()
}

test("BAR-PICK-8-reach-344: at 344x882 with Today and Starred hidden, both are reachable by tapping only (bar tab, then the title picker's top rows)", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, {
    path: "/",
    viewport: PHONE_344,
    settings: { compactNavDestinations: ["home", "all", "sources"] },
  })
  expect(await navKeys(page)).toEqual(["home", "all", "sources"])

  // Home -> All via the bar (tapping only).
  await page.getByTestId("compact-nav-all").tap()
  await expect(page).toHaveURL(/\/all$/u)
  expect(await navKeys(page)).toEqual(["home", "all", "sources"])

  // The title picker's TOP rows are the hidden destinations, in canonical order.
  await openTitlePicker(page)
  expect(await pickerNavTestIds(page)).toEqual([
    "list-title-pick-today",
    "list-title-pick-starred",
    "list-title-pick-highlights",
  ])

  await page.getByTestId("list-title-pick-today").tap()
  await expect(page).toHaveURL(/\/today$/u)

  await openTitlePicker(page)
  await page.getByTestId("list-title-pick-starred").tap()
  await expect(page).toHaveURL(/\/starred$/u)
  // The bar still shows the picked three; Starred is active nowhere on it.
  expect(await navKeys(page)).toEqual(["home", "all", "sources"])
  expect(await activeNavKeys(page)).toEqual([])
})

test("BAR-PICK-9-reach-420: at 420x912 with Today and Starred hidden, both are reachable by tapping only", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, {
    path: "/",
    viewport: { width: 420, height: 912 },
    settings: { compactNavDestinations: ["home", "all", "sources"] },
  })

  await page.getByTestId("compact-nav-all").tap()
  await expect(page).toHaveURL(/\/all$/u)

  await openTitlePicker(page)
  expect(await pickerNavTestIds(page)).toEqual([
    "list-title-pick-today",
    "list-title-pick-starred",
    "list-title-pick-highlights",
  ])
  await page.getByTestId("list-title-pick-starred").tap()
  await expect(page).toHaveURL(/\/starred$/u)

  await openTitlePicker(page)
  await page.getByTestId("list-title-pick-today").tap()
  await expect(page).toHaveURL(/\/today$/u)
})

test("BAR-PICK-10-all-default: with the default pick, /all is reachable by tapping only via the picker's All folders row", async ({
  openApp,
}) => {
  const page = await openPhone(openApp, { path: "/", viewport: PHONE_390 })
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)

  // Home -> Today via the bar, then the title picker's "All folders" row -> /all.
  await page.getByTestId("compact-nav-today").tap()
  await expect(page).toHaveURL(/\/today$/u)

  // The picker's file is fetched when the browser is idle. From then on its first opening goes
  // straight to the rows, with no "Loading" in between.
  await page.waitForFunction(() =>
    performance
      .getEntriesByType("resource")
      .some(({ name, responseEnd }) => name.includes("ListTitlePickerContent") && responseEnd > 0),
  )
  // Fetched is not yet run: a slow machine gets a moment for that.
  await page.waitForTimeout(500)
  await page.evaluate((sheet) => {
    globalThis.pickerWaited = false
    new MutationObserver(() => {
      globalThis.pickerWaited ||= document.querySelector(`${sheet} [role="status"]`) !== null
    }).observe(document.body, { childList: true, subtree: true })
  }, PICKER_SHEET)
  await openTitlePicker(page)
  expect(await page.evaluate(() => globalThis.pickerWaited)).toBe(false)
  // "all" is hidden from the bar, so it appears only as the existing All folders row — no
  // duplicate nav row for it.
  expect(await pickerNavTestIds(page)).toEqual(["list-title-pick-highlights"])
  const allFoldersButton = page.getByRole("button", { name: /^All folders/u })
  await expect
    .poll(async () => {
      const box = await allFoldersButton.boundingBox()
      return box?.height ?? 0
    })
    .toBeGreaterThanOrEqual(44)
  await allFoldersButton.tap()
  await expect(page).toHaveURL(/\/all$/u)
  expect(await navKeys(page)).toEqual(DEFAULT_PICK)
})
