import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * MOBILE-SETTINGS / MOBILE-SOURCES: Settings as a list of categories with subpages and Sources as
 * a full page (R6, R8). Phones (width < 600, height >= 480) get the compact Settings; the Fold open
 * width (884) keeps the Settings tabs and opens the same Sources page from the rail.
 */

const PHONE = { width: 390, height: 844, touch: true }
const FOLD_OPEN = { width: 884, height: 1104 }
const SCHEMES = ["light", "dark"]
const MIN_TARGET = 44

const openPhone = async (openApp, { path = "/all", settings = {}, ...rest } = {}) => {
  const app = await openApp({
    path,
    ...PHONE,
    settings: { showStatus: "all", ...settings },
    ...rest,
  })
  if (path) {
    await expect(cards(app.page).first()).toBeVisible()
  }
  return app
}

const openSources = async (page) => {
  await page.getByTestId("compact-nav-sources").click()
  await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
}

const openSettings = async (page) => {
  await openSources(page)
  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
}

const openSettingsPage = async (page, name) => {
  await openSettings(page)
  await page.locator(`[data-settings-tab-key="${name}"]`).click()
}

const hasHorizontalOverflow = (page) =>
  page.evaluate(() => {
    const root = document.documentElement
    const scroller = document.querySelector(".settings-compact-scroll, .sources-page")
    return (
      root.scrollWidth > root.clientWidth + 1 ||
      (scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false)
    )
  })

// Feeds with a health problem: one stale (checked nine days ago), one with a provider error.
const routeUnhealthyFeeds = (page, mockUrl) =>
  page.route(`${mockUrl}/v1/feeds`, async (route) => {
    const response = await route.fetch()
    const feeds = await response.json()
    const stale = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString()
    Object.assign(feeds[3], { checked_at: stale }) // Delta Ciência
    Object.assign(feeds[1], {
      parsing_error_count: 3,
      parsing_error_message: "Fixture parse error",
    }) // Beta Mundo
    await route.fulfill({ response, json: feeds })
  })

const sourcesCategory = (page, name) =>
  page.locator("section.sources-category").filter({ has: page.getByRole("heading", { name }) })

const categoryToggle = (page, name) =>
  sourcesCategory(page, name).locator("button.sources-category-toggle")

const retryHits = async (mock, feedId) => {
  const requests = await mock.requests()
  return requests.filter((hit) => hit.startsWith(`PUT /v1/feeds/${feedId}/refresh`)).length
}

// Contrast and geometry helpers for the restyle scenarios. Colours are read from computed styles
// (hex tokens resolve to rgb(); colour-mix to color(srgb ...)), so the check follows the real tokens.
const PAINT_HELPERS = String.raw`
  const parse = (value) => {
    const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/.exec(value)
    if (srgb) return { rgb: srgb.slice(1, 4).map((part) => Math.round(Number(part) * 255)), alpha: srgb[4] === undefined ? 1 : Number(srgb[4]) }
    const rgb = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?\)/.exec(value)
    return { rgb: rgb.slice(1, 4).map(Number), alpha: rgb[4] === undefined ? 1 : Number(rgb[4]) }
  }
  const lum = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
    return 0.2126 * x + 0.7152 * y + 0.0722 * z
  }
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((m, n) => n - m); return (hi + 0.05) / (lo + 0.05) }
  const paint = (element) => parse(getComputedStyle(element).backgroundColor).rgb
  const opaqueBackground = (element) => {
    for (let node = element; node; node = node.parentElement) {
      const { rgb, alpha } = parse(getComputedStyle(node).backgroundColor)
      if (alpha === 1) return rgb
    }
    return [255, 255, 255]
  }
  const textContrast = (element) => ratio(parse(getComputedStyle(element).color).rgb, opaqueBackground(element))
`

const settingsPaint = (page) =>
  page.evaluate(`(() => {
    ${PAINT_HELPERS}
    const card = document.querySelector(".settings-compact .setting-section-items")
    const canvas = document.querySelector(".settings-compact")
    const rows = [...document.querySelectorAll(".settings-compact .setting-row")]
    const titles = [...document.querySelectorAll(".settings-compact .setting-row-header .arco-typography:not(.arco-typography-secondary)")]
    const notes = [...document.querySelectorAll(".settings-compact .setting-row-header .arco-typography-secondary")]
    return {
      cardLift: ratio(paint(card), paint(canvas)),
      rowHeights: rows.map((row) => row.getBoundingClientRect().height),
      selectHeights: [...document.querySelectorAll(".settings-compact .arco-select-view")].map((el) => el.getBoundingClientRect().height),
      titleContrast: Math.min(...titles.map(textContrast)),
      noteContrast: Math.min(...notes.map(textContrast)),
      count: rows.length,
    }
  })()`)

const sourcesPaint = (page) =>
  page.evaluate(`(() => {
    ${PAINT_HELPERS}
    const card = document.querySelector(".sources-category")
    const page = document.querySelector(".sources-page")
    const titles = [...document.querySelectorAll(".sources-feed-title, .sources-category-name")]
    const notes = [...document.querySelectorAll(".sources-feed-meta, .sources-category-meta")]
    const badges = [...document.querySelectorAll(".sources-page .count-badge")]
    return {
      cardLift: ratio(paint(card), paint(page)),
      feedHeights: [...document.querySelectorAll(".sources-feed-link")].map((el) => el.getBoundingClientRect().height),
      headerHeights: [...document.querySelectorAll("button.sources-category-toggle")].map((el) => el.getBoundingClientRect().height),
      titleContrast: Math.min(...titles.map(textContrast)),
      noteContrast: Math.min(...notes.map(textContrast)),
      badgeContrast: Math.min(...badges.map(textContrast)),
      feeds: titles.length,
    }
  })()`)

const SIGNALS = "**/api/reading-signals/**"
const learningService = (page, { sources }) =>
  page.route(SIGNALS, async (route) => {
    const { pathname } = new URL(route.request().url())
    const body = pathname.endsWith("/v1/affinity")
      ? { half_life_days: 30, account_open_rate: 0.3, sources }
      : { status: "ok" }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    })
  })

test.describe("MOBILE-SETTINGS compact Settings list", () => {
  for (const scheme of SCHEMES) {
    test(`MOBILE-SETTINGS-1-${scheme}: the category list opens a subpage and back returns to it`, async ({
      openApp,
    }, testInfo) => {
      const { page } = await openPhone(openApp, { settings: { themeMode: scheme } })
      await openSettings(page)
      const dialog = page.getByRole("dialog", { name: "Settings" })
      await expect(dialog).toBeVisible()

      // One row per category, no horizontal tab strip, desktop-only tabs stay out. The Discover row
      // comes last and only in the build with Discover, which is the build the scenarios run against.
      // AI & summaries needs the AI build flag and a provisioned key; this build has neither, so
      // the row must not appear (the tab would render empty).
      const rows = dialog.locator("[data-settings-tab-key]")
      await expect(rows).toHaveText([
        /General/,
        /Reading & gestures/,
        /Offline & data/,
        /Appearance/,
        /Categories/,
        /Discover/,
      ])
      await expect(dialog.locator('[data-settings-tab-key="ai-summaries"]')).toHaveCount(0)
      await expect(page.getByRole("tab")).toHaveCount(0)
      await expect(rows.nth(3)).toContainText(scheme === "dark" ? "Dark" : "Light")
      for (const row of await rows.all()) {
        const box = await row.boundingBox()
        expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET)
      }
      expect(await hasHorizontalOverflow(page)).toBe(false)
      await page.screenshot({ path: testInfo.outputPath(`settings-list-${scheme}.png`) })

      // Text at 200%: a row's name and value never share the same space.
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "32px"
      })
      const collisions = await rows.evaluateAll((nodes) =>
        nodes
          .filter((row) => {
            const value = row.querySelector(".settings-compact-nav-value")
            const range = document.createRange()
            range.selectNodeContents(row.querySelector(".settings-compact-nav-label"))
            return (
              value &&
              range.getBoundingClientRect().right > value.getBoundingClientRect().left &&
              range.getBoundingClientRect().bottom > value.getBoundingClientRect().top
            )
          })
          .map((row) => row.textContent),
      )
      expect(collisions).toEqual([])
      expect(await hasHorizontalOverflow(page)).toBe(false)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = ""
      })

      // Into a subpage: large title takes focus, back is a 44px target.
      await rows.nth(1).click()
      const title = dialog.getByRole("heading", { name: "Reading & gestures", level: 1 })
      await expect(title).toBeFocused()
      const back = dialog.getByRole("button", { name: "Back to Settings" })
      const backBox = await back.boundingBox()
      expect(backBox.width).toBeGreaterThanOrEqual(MIN_TARGET)
      expect(backBox.height).toBeGreaterThanOrEqual(MIN_TARGET)
      await expect(dialog.getByRole("heading", { name: "Article list" })).toBeVisible()
      expect(await hasHorizontalOverflow(page)).toBe(false)
      await page.screenshot({ path: testInfo.outputPath(`settings-reading-${scheme}.png`) })

      // Back returns to the list with focus on the row that opened the subpage.
      await back.click()
      await expect(dialog.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
      await expect(rows.nth(1)).toBeFocused()

      // Escape steps back from a subpage first and closes Settings from the list.
      await dialog.locator('[data-settings-tab-key="appearance"]').click()
      await expect(dialog.getByRole("heading", { name: "Appearance", level: 1 })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(dialog.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(page.getByRole("button", { name: "User menu" })).toBeFocused()
    })
  }

  test("MOBILE-SETTINGS-2: switches sit at the end of the row and toggle from their own control", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSettingsPage(page, "reading")
    const toggle = page.getByRole("switch", { name: /scrolled off screen/ })
    await toggle.scrollIntoViewIfNeeded()
    const row = page.locator(".setting-row").filter({ has: toggle })
    const [rowBox, switchBox, titleBox] = await Promise.all([
      row.boundingBox(),
      toggle.boundingBox(),
      row.locator(".setting-row-header .arco-typography").first().boundingBox(),
    ])
    expect(switchBox.x + switchBox.width).toBeGreaterThan(rowBox.x + rowBox.width - 24)
    expect(switchBox.x).toBeGreaterThan(titleBox.x + titleBox.width - 1)
    expect(switchBox.height).toBeGreaterThanOrEqual(MIN_TARGET - 20) // visual track; hit area below
    const hits = await toggle.evaluate((element, min) => {
      const box = element.getBoundingClientRect()
      const probe = (y) =>
        document.elementFromPoint(box.left + box.width / 2, y)?.closest('[role="switch"]') ===
        element
      return [
        probe(box.top + box.height / 2 - (min / 2 - 1)),
        probe(box.top + box.height / 2 + (min / 2 - 1)),
      ]
    }, MIN_TARGET)
    expect(hits).toEqual([true, true])

    const before = await toggle.getAttribute("aria-checked")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", before === "true" ? "false" : "true")
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("settings")))
    expect(stored.markReadOnScroll).toBe(before !== "true")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", before)
  })

  test("MOBILE-SETTINGS-3: the Data group ends Offline & Data and every action confirms first", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSettingsPage(page, "offline-data")
    const panel = page.locator('[data-settings-panel-key="offline-data"]')
    const sections = panel.locator("section.setting-section")
    await expect(sections.last().getByRole("heading", { name: "Data" })).toBeVisible()

    const clear = panel.getByRole("button", { name: "Clear reading positions" })
    const learning = panel.getByRole("button", { name: /^Reset learning/ })
    const resetAll = panel.getByRole("button", { name: "Reset all settings" })
    await expect(learning).toBeDisabled() // learning is off
    await expect(learning).toContainText("Off")
    for (const action of [clear, resetAll]) {
      await action.scrollIntoViewIfNeeded()
      const actionBox = await action.boundingBox()
      expect(actionBox.height).toBeGreaterThanOrEqual(MIN_TARGET)
    }

    // Clear reading positions: confirmation, cancel keeps everything.
    await clear.click()
    const confirm = page.locator(".app-confirm-modal")
    await expect(confirm.getByText("Clear reading positions?")).toBeVisible()
    await confirm.getByRole("button", { name: "Cancel" }).click()
    await expect(confirm).toBeHidden()

    // Reset all settings: change a setting on Reading & Gestures, confirm the reset on
    // Offline & Data, the default is back.
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="reading"]').click()
    const toggle = page.getByRole("switch", { name: /scrolled off screen/ })
    const initial = await toggle.getAttribute("aria-checked")
    await toggle.click()
    await expect(toggle).not.toHaveAttribute("aria-checked", initial)
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="offline-data"]').click()
    await resetAll.scrollIntoViewIfNeeded()
    await resetAll.click()
    await expect(confirm.getByText("Confirm reset")).toBeVisible()
    await confirm.getByRole("button", { name: "Cancel" }).click()
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="reading"]').click()
    await expect(toggle).not.toHaveAttribute("aria-checked", initial)
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="offline-data"]').click()
    await resetAll.click()
    await confirm.getByRole("button", { name: "Reset all settings" }).click()
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="reading"]').click()
    await expect(toggle).toHaveAttribute("aria-checked", initial)
  })

  test("MOBILE-SETTINGS-4: Reset learning follows the learning data and keeps its confirmation", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp, {
      provisionedApiKey: true,
      settings: { learnFromReading: true },
      path: "",
    })
    const resets = []
    await page.route(SIGNALS, async (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith("/v1/signals/reset")) {
        resets.push(pathname)
      }
      const body = pathname.endsWith("/v1/affinity")
        ? {
            half_life_days: 30,
            account_open_rate: 0.3,
            sources: [
              {
                feed_id: 1,
                decayed_impressions: 40,
                decayed_opens: 12,
                decayed_read_to_end: 5,
                decayed_stars: 0,
                affinity: 0.3,
                read_to_end_rate: 0.4,
                state: "neutral",
                weight: 1,
                reason: "service text",
              },
            ],
          }
        : { status: "ok", reset: true }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    })
    await page.goto("/all")
    await expect(cards(page).first()).toBeVisible()
    await openSettingsPage(page, "offline-data")
    const learning = page.getByRole("button", { name: /^Reset learning/ })
    await learning.scrollIntoViewIfNeeded()
    await expect(learning).toBeEnabled()
    await expect(learning).toContainText("1 source")
    await learning.click()
    const confirm = page.locator(".app-confirm-modal")
    await expect(confirm.getByText("Reset learning?")).toBeVisible()
    await confirm.getByRole("button", { name: "Cancel" }).click()
    await expect(confirm).toBeHidden()
    expect(resets).toEqual([])
    await learning.click()
    await confirm.getByRole("button", { name: "Reset learning" }).click()
    await expect(page.getByText("Learning was reset.")).toBeVisible()
    expect(resets).toHaveLength(1)

    // With nothing stored the action is disabled and says so.
    const empty = await openApp({
      path: "",
      ...PHONE,
      provisionedApiKey: true,
      settings: { learnFromReading: true },
    })
    await learningService(empty.page, { sources: [] })
    await empty.page.goto("/all")
    await openSettingsPage(empty.page, "offline-data")
    const emptyLearning = empty.page.getByRole("button", { name: /^Reset learning/ })
    await emptyLearning.scrollIntoViewIfNeeded()
    await expect(emptyLearning).toBeDisabled()
    await expect(emptyLearning).toContainText("No data yet")
  })

  test("MOBILE-SETTINGS-5: copy, and the account menu no longer holds the destructive actions", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSettingsPage(page, "reading")
    await expect(page.getByText("Group duplicate stories")).toBeVisible()
    await expect(page.getByText("Remove duplicate articles")).toHaveCount(0)
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="offline-data"]').click()
    const description = await page
      .locator(".setting-row")
      .filter({ hasText: "Learn from my reading" })
      .locator(".arco-typography-secondary")
      .first()
      .textContent()
    expect(description.match(/[.!?](\s|$)/g)).toHaveLength(2)
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "User menu" }).click()
    await expect(page.getByRole("menuitem", { name: "Settings", exact: true })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "Clear reading positions" })).toHaveCount(0)
    await expect(page.getByRole("menuitem", { name: /Reset/ })).toHaveCount(0)
  })

  test("MOBILE-SETTINGS-6: the Fold open width keeps the Settings tabs and splits the old Reading tab", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all", ...FOLD_OPEN })
    await expect(cards(page).first()).toBeVisible()
    await page.getByTestId("medium-nav-sources").click()
    await page.getByRole("button", { name: "User menu" }).click()
    await expect(page.getByRole("menuitem", { name: "Clear reading positions" })).toHaveCount(0)
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Settings" })
    await expect(dialog.getByRole("tab", { name: "General", exact: true })).toBeVisible()
    await expect(dialog.locator(".settings-compact")).toHaveCount(0)
    await dialog.getByRole("tab", { name: "Reading & gestures", exact: true }).click()
    await expect(dialog.getByText("Group duplicate stories")).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Reset all settings" })).toHaveCount(0)
    await dialog.getByRole("tab", { name: "Offline & data", exact: true }).click()
    await expect(dialog.getByRole("button", { name: "Reset all settings" })).toBeVisible()
  })
})

test.describe("MOBILE-SOURCES compact Sources page", () => {
  for (const scheme of SCHEMES) {
    test(`MOBILE-SOURCES-1-${scheme}: the tab opens a Sources page with collapsible categories`, async ({
      openApp,
    }, testInfo) => {
      const { page } = await openPhone(openApp, { settings: { themeMode: scheme } })
      const tab = page.getByTestId("compact-nav-sources")
      await expect(tab).toContainText("Sources")
      await expect(tab).not.toHaveAttribute("aria-haspopup", /.+/)
      await tab.click()
      await expect(page).toHaveURL(/\/sources$/)
      await expect(tab).toHaveAttribute("aria-current", "page")
      await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeFocused()
      await expect(page.locator("#mobile-sidebar-drawer")).toBeHidden()

      // Items that are already tabs are not repeated.
      const body = page.getByTestId("sources-page")
      for (const name of ["All", "Today", "Saved", "History"]) {
        await expect(body.getByRole("link", { name, exact: true })).toHaveCount(0)
      }

      // Categories: feed count in the meta line, the unread count as a badge before the actions
      // button, chevron at the far right, collapsed until opened.
      const science = sourcesCategory(page, "Ciência")
      const toggle = categoryToggle(page, "Ciência")
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await expect(science.locator(".sources-category-meta")).toHaveText("2 sources")
      await expect(science.locator(".sources-category-toggle .count-badge")).toHaveText(/^\d+$/)
      await expect(toggle).toContainText(/\d+ unread/)
      const [chevron, name, cardBox] = await Promise.all([
        science.locator(".sources-category-chevron").boundingBox(),
        science.locator(".sources-category-name").boundingBox(),
        science.boundingBox(),
      ])
      expect(chevron.x).toBeGreaterThan(name.x + name.width)
      expect(chevron.x + chevron.width).toBeGreaterThan(cardBox.x + cardBox.width - 24)
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-expanded", "true")
      await expect(science.getByRole("link", { name: /Delta Ciência/ })).toBeVisible()
      await expect(science.getByRole("link", { name: /Theta Lab/ })).toBeVisible()
      await toggle.click()
      await expect(science.getByRole("link", { name: /Delta Ciência/ })).toBeHidden()
      await toggle.click()

      // Every target is at least 44px and nothing overflows horizontally.
      const small = await page.getByTestId("sources-page").evaluate((root, min) => {
        const targets = root.querySelectorAll("a[href], button, input")
        return [...targets]
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => {
            const { height, width } = element.getBoundingClientRect()
            return {
              height,
              label: element.getAttribute("aria-label") ?? element.textContent?.trim(),
              width,
            }
          })
          .filter(({ height }) => height < min - 0.5)
      }, MIN_TARGET)
      expect(small).toEqual([])
      expect(await hasHorizontalOverflow(page)).toBe(false)
      await page.screenshot({ path: testInfo.outputPath(`sources-${scheme}.png`) })
    })
  }

  test("MOBILE-SOURCES-2: health pills carry text and the chips filter stale and error sources", async ({
    openApp,
    mock,
  }, testInfo) => {
    const { page } = await openApp({
      path: "",
      ...PHONE,
      settings: { showStatus: "all", themeMode: "dark" },
    })
    await routeUnhealthyFeeds(page, mock.url)
    await page.goto("/all")
    await expect(cards(page).first()).toBeVisible()
    await openSources(page)
    for (const name of ["Ciência", "Mundo", "Tecnologia"]) {
      await categoryToggle(page, name).click()
    }
    await categoryToggle(page, "Economia").click()

    const stale = page.locator('li.sources-feed[data-source-health="stale"]')
    const error = page.locator('li.sources-feed[data-source-health="error"]')
    await expect(stale).toHaveCount(1)
    await expect(stale).toContainText("Delta Ciência")
    await expect(stale.locator(".source-pill")).toHaveText("Stale")
    await expect(stale).toContainText("Not checked for 9 days")
    await expect(error).toHaveCount(1)
    await expect(
      error.getByRole("button", { name: /Source update error for Beta Mundo/ }),
    ).toContainText("Error")
    // A healthy source shows no pill at all.
    await expect(page.locator('li.sources-feed[data-source-health="ok"]').first()).toBeVisible()
    await expect(page.locator('li.sources-feed[data-source-health="ok"] .source-pill')).toHaveCount(
      0,
    )
    await page.screenshot({ path: testInfo.outputPath("sources-health-dark.png") })

    // Error pill opens the provider's message with a retry.
    await error.getByRole("button", { name: /Source update error/ }).click()
    const details = page.getByRole("dialog", { name: /Source update error: Beta Mundo/ })
    await expect(details).toContainText("Fixture parse error")
    await expect(details.getByRole("button", { name: "Refresh source" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(details).toBeHidden()
    await expect(error.getByRole("button", { name: /Source update error/ })).toBeFocused()

    // Chips: counts, single selection, categories without a match disappear.
    const chips = page.getByRole("group", { name: "Filter sources" })
    await expect(chips.getByRole("button", { name: /Stale 1/ })).toBeVisible()
    await expect(chips.getByRole("button", { name: /Error 1/ })).toBeVisible()
    await chips.getByRole("button", { name: /Stale/ }).click()
    await expect(chips.getByRole("button", { name: /Stale/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await expect(page.locator("li.sources-feed")).toHaveCount(1)
    await expect(page.locator("li.sources-feed")).toContainText("Delta Ciência")
    await expect(page.locator("section.sources-category")).toHaveCount(1)
    await chips.getByRole("button", { name: /Error/ }).click()
    await expect(page.locator("li.sources-feed")).toHaveCount(1)
    await expect(page.locator("li.sources-feed")).toContainText("Beta Mundo")
    await chips.getByRole("button", { name: /All/ }).click()
    await expect(page.locator("li.sources-feed")).toHaveCount(8)
  })

  test("MOBILE-SOURCES-3: search narrows the list, clears with Escape and reports no match", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSources(page)
    const search = page.getByRole("searchbox", { name: "Search sources" })
    await search.fill("zeta")
    await expect(page.locator("li.sources-feed")).toHaveCount(1)
    await expect(page.locator("li.sources-feed")).toContainText("Zeta Brasil")
    await expect(page.locator("section.sources-category")).toHaveCount(1)
    await search.fill("nothing matches this")
    await expect(page.getByRole("status").filter({ hasText: "No sources match" })).toBeVisible()
    await page.getByRole("button", { name: "Clear filters" }).click()
    await expect(search).toHaveValue("")
    await expect(page.locator("section.sources-category")).toHaveCount(4)
    await search.fill("eta")
    await search.press("Escape")
    await expect(search).toHaveValue("")

    // Unread chip keeps the drawer's Unread | All mode.
    const chips = page.getByRole("group", { name: "Filter sources" })
    await chips.getByRole("button", { name: /Unread/ }).click()
    await expect(chips.getByRole("button", { name: /Unread/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await chips.getByRole("button", { name: /^All/ }).click()
    await expect(chips.getByRole("button", { name: /^All/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
  })

  test("MOBILE-SOURCES-4: Add source in the header opens the existing dialog and focus returns", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSources(page)
    const add = page.getByRole("button", { name: "Add source", exact: true })
    const addBox = await add.boundingBox()
    expect(addBox.height).toBeGreaterThanOrEqual(MIN_TARGET)
    await add.click()
    const dialog = page.getByRole("dialog", { name: "Add source" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("textbox").first()).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(add).toBeFocused()
  })

  test("MOBILE-SOURCES-5: nothing the drawer offered is lost: row and category menus, options, account", async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp)
    await openSources(page)
    const science = sourcesCategory(page, "Ciência")
    await categoryToggle(page, "Ciência").click()

    // Feed row menu: edit, refresh, mark all as read, delete, home page.
    await science.getByRole("button", { name: "Actions for Delta Ciência" }).click()
    for (const name of ["Edit source", "Refresh source", "Mark all as read", "Delete source"]) {
      await expect(page.getByRole("menuitem", { name: new RegExp(name, "i") })).toBeVisible()
    }
    await page.getByRole("menuitem", { name: /Edit source/i }).click()
    const editDialog = page.getByRole("dialog", { name: "Edit source" })
    await expect(editDialog).toBeVisible()
    await page.getByRole("button", { name: "Close Edit source" }).click()
    await expect(editDialog).toBeHidden()

    // Category menu opens the category list and offers the category actions.
    await science.getByRole("button", { name: "Actions for Ciência" }).click()
    for (const name of ["Edit category", "Refresh category", "Mark all as read"]) {
      await expect(page.getByRole("menuitem", { name: new RegExp(name, "i") })).toBeVisible()
    }
    await page.getByRole("menuitem", { name: "Open category" }).click()
    await expect(page).toHaveURL(/\/category\/\d+$/)
    await expect(cards(page).first()).toBeVisible()

    // A feed link opens its list; History is in the list menu; the account menu is on the page.
    await openSources(page)
    // The expanded category is remembered across visits.
    await expect(categoryToggle(page, "Ciência")).toHaveAttribute("aria-expanded", "true")
    await science.getByRole("link", { name: /Delta Ciência/ }).click()
    await expect(page).toHaveURL(/\/feed\/4$/)
    await page.getByRole("button", { name: "More list options" }).click()
    await expect(page.getByRole("menuitem", { name: "History" })).toBeVisible()
    await page.keyboard.press("Escape")
    await openSources(page)
    await page.getByRole("button", { name: "More source options", exact: true }).click()
    for (const name of [/hidden items/, /Import OPML/, /Export OPML/]) {
      await expect(page.getByRole("menuitem", { name })).toBeVisible()
    }
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "User menu" }).click()
    await expect(page.getByRole("menuitem", { name: "Settings", exact: true })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "About" })).toBeVisible()
  })

  test("MOBILE-SOURCES-6: the Fold open rail opens the same Sources page under the same name", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all", ...FOLD_OPEN })
    await expect(cards(page).first()).toBeVisible()
    const railItem = page.getByTestId("medium-nav-sources")
    await expect(railItem).toContainText("Sources")
    await expect(railItem).not.toHaveAttribute("aria-haspopup", /.+/)
    await railItem.click()
    await expect(page).toHaveURL(/\/sources$/)
    await expect(railItem).toHaveAttribute("aria-current", "page")
    await expect(page.getByTestId("sources-page")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeFocused()
    await expect(page.locator("#mobile-sidebar-drawer")).toHaveCount(0)
  })

  test("MOBILE-SOURCES-10: on a source at MEDIUM width the rail opens Settings", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/feed/1", width: 951, height: 669, touch: true })
    await expect(cards(page).first()).toBeVisible()
    const settings = page.getByTestId("medium-nav-settings")
    await expect(settings).toBeVisible()
    await expect(settings).toHaveAttribute("aria-haspopup", "dialog")
    await settings.click()
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible()
  })

  const BADGE_VIEWPORTS = [
    { id: "382", width: 382, height: 660, touch: true },
    { id: "884", width: 884, height: 1104, touch: false },
    { id: "951", width: 951, height: 669, touch: true },
  ]
  for (const { id, ...viewport } of BADGE_VIEWPORTS) {
    test(`MOBILE-SOURCES-7-${id}: unread badges are exact up to 999, name the exact count and never overflow`, async ({
      mock,
      openApp,
    }, testInfo) => {
      await mock.inject(100, { feed: 1 })
      await mock.inject(1000, { feed: 2 })
      const { unreads } = await mock.json("/v1/feeds/counters")
      const { page } = await openApp({
        path: "/sources",
        ...viewport,
        settings: { showStatus: "all" },
      })
      await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
      for (const name of ["Tecnologia", "Mundo", "Economia", "Ciência"]) {
        await categoryToggle(page, name).click()
        await expect(categoryToggle(page, name)).toHaveAttribute("aria-expanded", "true")
      }

      // Over 99 the number is still exact, on the feed and on its category.
      const technology = sourcesCategory(page, "Tecnologia")
      const alpha = technology.locator("li.sources-feed").filter({ hasText: "Alfa Tech" })
      expect(unreads[1]).toBeGreaterThan(99)
      await expect(alpha.locator(".count-badge")).toHaveText(String(unreads[1]))
      await expect(alpha.getByRole("link", { name: /Alfa Tech/ })).toContainText(
        `${unreads[1]} unread`,
      )
      await expect(technology.locator(".sources-category-toggle .count-badge")).toHaveText(
        /^[1-9]\d\d$/,
      )
      await expect(technology.locator(".sources-category-meta")).toHaveText("2 sources")

      // From 1000 on it is 999+, the exact count stays in the accessible name, and the meta line has
      // no "· N unread" left.
      const beta = sourcesCategory(page, "Mundo").locator("li.sources-feed").first()
      await expect(beta.locator(".count-badge")).toHaveText("999+")
      await expect(beta.getByRole("link", { name: /Beta Mundo/ })).toContainText(
        `${unreads[2]} unread`,
      )
      await expect(page.locator(".sources-feed-meta").filter({ hasText: "unread" })).toHaveCount(0)

      // Every badge sits inside its card, left of the actions button, with no horizontal overflow.
      const layout = await page.getByTestId("sources-page").evaluate((root) => {
        const rows = [...root.querySelectorAll("li.sources-feed, .sources-category-header")]
        return rows.map((row) => {
          const badge = row.querySelector(".count-badge")?.getBoundingClientRect()
          const more = row.querySelector(".sources-more").getBoundingClientRect()
          const card = row.closest(".sources-category").getBoundingClientRect()
          return {
            badge: Boolean(badge),
            clear: badge ? badge.right <= more.left + 0.5 && badge.left >= card.left : true,
          }
        })
      })
      expect(layout.filter(({ badge }) => badge).length).toBeGreaterThan(8)
      expect(layout.filter(({ clear }) => !clear)).toEqual([])
      expect(await hasHorizontalOverflow(page)).toBe(false)
      await technology.evaluate((node) => node.scrollIntoView({ block: "center" }))
      await page.screenshot({ path: testInfo.outputPath(`sources-badges-${id}.png`) })
    })
  }

  const UNREACHABLE =
    'Get "https://feed2.example.invalid/rss": dial tcp: lookup feed2.example.invalid: no such host'

  // Narrow phones: the pills used to stand beside the name and left it 0 to 34 px.
  for (const width of [360, 420]) {
    test(`MOBILE-SOURCES-11-${width}: a closed category with an error and a stale source keeps its name whole`, async ({
      mock,
      openApp,
    }) => {
      await mock.inject(1000, { feed: 2 })
      await mock.seedFeed(2, { state: "error", message: UNREACHABLE, count: 4 })
      await mock.seedFeed(6, { state: "stale" })
      const { page } = await openApp({
        path: "/sources",
        width,
        height: 800,
        touch: true,
        settings: { showStatus: "all" },
      })
      const toggle = categoryToggle(page, "Mundo")
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await expect(toggle.locator(".source-pill")).toHaveText(["1 error", "1 stale"])
      await expect(toggle.locator(".count-badge")).toHaveText("999+")
      const { lines, outside, room } = await toggle.evaluate((node) => {
        const name = node.querySelector(".sources-category-name")
        const range = document.createRange()
        range.selectNodeContents(name)
        const edge = node.getBoundingClientRect()
        return {
          lines: range.getClientRects().length,
          outside: [...node.querySelectorAll(".source-pill, .count-badge")].filter((item) => {
            const box = item.getBoundingClientRect()
            return box.left < edge.left || box.right > edge.right || box.bottom > edge.bottom
          }).length,
          room: name.getBoundingClientRect().width,
        }
      })
      expect(lines).toBe(1)
      expect(room).toBeGreaterThan(120)
      expect(outside).toBe(0)
      expect(await hasHorizontalOverflow(page)).toBe(false)
    })
  }

  test("MOBILE-SOURCES-8: Needs attention explains a failing source and Retry reports its result", async ({
    mock,
    openApp,
  }, testInfo) => {
    await mock.seedFeed(2, { state: "error", message: UNREACHABLE, count: 4, refresh: "keep" })
    await mock.seedFeed(4, { state: "stale" })
    await mock.seedFeed(6, { state: "paused" })
    const { page } = await openApp({ path: "/sources", ...PHONE, settings: { showStatus: "all" } })
    const section = page.getByTestId("sources-attention")
    await expect(section.getByRole("heading", { name: /Needs attention/ })).toBeVisible()

    // Errors first, then paused, then stale.
    await expect(section.locator("article")).toHaveText([
      /Beta Mundo/,
      /Zeta Brasil/,
      /Delta Ciência/,
    ])
    const card = section.locator('[data-feed-attention-id="2"]')
    await expect(card).toContainText("The site could not be reached")
    await expect(card).toContainText("Failed 4 times in a row")
    await expect(card).toContainText("Last checked")
    const rawDetails = card.locator("details p")
    await expect(rawDetails).toBeHidden()
    await card.getByText("Details", { exact: true }).click()
    await expect(rawDetails).toBeVisible()
    await expect(rawDetails).toContainText("no such host")

    // Open site: a plain http(s) link that opens a new tab without handing over the opener.
    const site = card.getByRole("link", { name: "Open the site of Beta Mundo" })
    await expect(site).toHaveAttribute("href", "https://feed2.example.invalid/")
    await expect(site).toHaveAttribute("target", "_blank")
    await expect(site).toHaveAttribute("rel", /noopener/)
    await expect(site).toHaveAttribute("rel", /noreferrer/)

    // Every control in the section is a 44 pt target.
    const small = await section.evaluate((root, min) => {
      const targets = root.querySelectorAll("a[href], button, summary")
      return [...targets]
        .map((element) => ({
          height: element.getBoundingClientRect().height,
          label: element.getAttribute("aria-label") ?? element.textContent?.trim(),
        }))
        .filter(({ height }) => height < min - 0.5)
    }, MIN_TARGET)
    expect(small).toEqual([])
    expect(await hasHorizontalOverflow(page)).toBe(false)
    await page.screenshot({ path: testInfo.outputPath("sources-attention.png") })

    // Retry while the source keeps failing: the request is sent and the card says so.
    await card.getByRole("button", { name: "Retry Beta Mundo" }).click()
    await expect.poll(() => retryHits(mock, 2)).toBe(1)
    await expect(card.getByRole("status")).toContainText("Still failing")
    await expect(card).toContainText("Failed 5 times in a row")

    // Retry once the source works again: the card leaves and focus stays in the section.
    await mock.seedFeed(2, { state: "error", message: UNREACHABLE, count: 5, refresh: "clear" })
    await card.getByRole("button", { name: "Retry Beta Mundo" }).click()
    await expect.poll(() => retryHits(mock, 2)).toBe(2)
    await expect(section.locator('[data-feed-attention-id="2"]')).toHaveCount(0)
    await expect(section.locator("article")).toHaveCount(2)
    await expect(section.getByRole("heading", { name: /Needs attention/ })).toBeFocused()
  })

  test("MOBILE-SOURCES-9: Edit URL opens the dialog on the address; Disable confirms and moves to paused, Resume checks it at once", async ({
    mock,
    openApp,
  }) => {
    await mock.seedFeed(3, {
      state: "error",
      message: "Status code 403 Forbidden",
      count: 3,
      refresh: "keep",
    })
    await mock.seedFeed(6, { state: "paused" })
    const { page } = await openApp({ path: "/sources", ...PHONE, settings: { showStatus: "all" } })
    const section = page.getByTestId("sources-attention")
    const paused = section.locator('[data-feed-attention-id="6"]')
    const failing = section.locator('[data-feed-attention-id="3"]')
    await expect(failing).toContainText("The site refused access")
    await expect(paused).toContainText("Paused")

    // Edit URL: the existing dialog opens with the feed address focused.
    await paused.getByRole("button", { name: "Edit the URL of Zeta Brasil" }).click()
    const editDialog = page.getByRole("dialog", { name: "Edit source" })
    await expect(editDialog).toBeVisible()
    await expect(page.locator(":focus")).toHaveValue("https://feed6.example.invalid/rss")
    await page.getByRole("button", { name: "Close Edit source" }).click()
    await expect(editDialog).toBeHidden()

    // Disable asks first; Cancel changes nothing.
    const confirm = page.locator(".app-confirm-modal")
    await failing.getByRole("button", { name: "Disable Gama Econ" }).click()
    await expect(confirm.getByText("Disable this source?")).toBeVisible()
    await confirm.getByRole("button", { name: "Cancel" }).click()
    await expect(confirm).toBeHidden()
    expect(await mock.feedUpdates()).toEqual([])

    // Confirming sends disabled:true and the card becomes a paused one.
    await failing.getByRole("button", { name: "Disable Gama Econ" }).click()
    await confirm.getByRole("button", { name: "Disable" }).click()
    await expect.poll(() => mock.feedUpdates()).toEqual([{ id: 3, payload: { disabled: true } }])
    await expect(failing).toHaveAttribute("data-attention-status", "paused")
    await expect(failing.getByRole("button", { name: "Disable Gama Econ" })).toHaveCount(0)

    // Resume sends disabled:false and checks the source at once, so it does not come back as a
    // failing one: the next check succeeds and the card leaves the section.
    await mock.seedFeed(3, { state: "none", refresh: "clear" })
    await failing.getByRole("button", { name: "Resume Gama Econ" }).click()
    await expect
      .poll(() => mock.feedUpdates())
      .toEqual([
        { id: 3, payload: { disabled: true } },
        { id: 3, payload: { disabled: false } },
      ])
    await expect.poll(() => retryHits(mock, 3)).toBe(1)
    await expect(section.locator('[data-feed-attention-id="3"]')).toHaveCount(0)
    await expect(section.locator("article")).toHaveCount(1)
  })
})

test.describe("MOBILE-RESTYLE grouped cards on the canvas", () => {
  for (const scheme of SCHEMES) {
    test(`MOBILE-RESTYLE-1-${scheme}: Settings and Sources rows are raised cards with readable text at 375`, async ({
      openApp,
    }) => {
      const { page } = await openPhone(openApp, { width: 375, settings: { themeMode: scheme } })
      await openSettingsPage(page, "reading")
      await expect(page.getByRole("heading", { name: "Article list" })).toBeVisible()

      const settings = await settingsPaint(page)
      expect(settings.count).toBeGreaterThan(3)
      expect(await hasHorizontalOverflow(page)).toBe(false)
      // The group card is visibly lifted off the canvas it sits on (1.08:1 or more), in both themes.
      expect(settings.cardLift).toBeGreaterThanOrEqual(1.08)
      for (const height of settings.rowHeights) {
        expect(height).toBeGreaterThanOrEqual(48)
      }
      for (const height of settings.selectHeights) {
        expect(height).toBeGreaterThanOrEqual(MIN_TARGET)
      }
      expect(settings.titleContrast).toBeGreaterThanOrEqual(4.5)
      expect(settings.noteContrast).toBeGreaterThanOrEqual(4.5)

      // Sources: close Settings, open every folder, then measure rows, cards and text.
      await page.keyboard.press("Escape")
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog", { name: "Settings" })).toBeHidden()
      await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
      const collapsed = page.locator("button.sources-category-toggle[aria-expanded=false]")
      while ((await collapsed.count()) > 0) {
        await collapsed.first().click()
      }
      const sources = await sourcesPaint(page)
      expect(sources.feeds).toBeGreaterThan(4)
      expect(await hasHorizontalOverflow(page)).toBe(false)
      expect(sources.cardLift).toBeGreaterThanOrEqual(1.08)
      for (const height of [...sources.feedHeights, ...sources.headerHeights]) {
        expect(height).toBeGreaterThanOrEqual(48)
      }
      expect(sources.titleContrast).toBeGreaterThanOrEqual(4.5)
      expect(sources.noteContrast).toBeGreaterThanOrEqual(4.5)
      expect(sources.badgeContrast).toBeGreaterThanOrEqual(4.5)
    })
  }
})

// MOBILE-RESTYLE-2: the Categories and Hotkeys tabs share the grouped-card language of the other tabs.
// RESTYLE_SHOTS=<dir> saves screenshots of both tabs for visual review.
const shoot = async (page, name) => {
  if (process.env.RESTYLE_SHOTS) {
    await page.screenshot({ path: `${process.env.RESTYLE_SHOTS}/${name}.png` })
  }
}

const openDesktopSettingsTab = async (page, tabName) => {
  const userMenu = page.getByRole("button", { name: "User menu" })
  if (!(await userMenu.isVisible())) {
    await page.getByTestId("medium-nav-sources").click()
  }
  await userMenu.click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  await page.getByRole("tab", { name: tabName, exact: true }).click()
  // The tab panes slide; measure once the active pane has stopped moving.
  const pane = page.locator(".settings-modal .arco-tabs-content-item-active")
  let previous = Number.NaN
  await expect
    .poll(async () => {
      const paneBox = await pane.boundingBox()
      const left = paneBox?.x
      const settled = left === previous
      previous = left
      return settled
    })
    .toBe(true)
}

const tabGeometry = (page, scopeSelector) =>
  page.evaluate((scope) => {
    const root = document.querySelector(scope)
    // eslint-disable-next-line unicorn/consistent-function-scoping
    const box = (el) => el.getBoundingClientRect()
    const modal = document.querySelector(
      ".settings-modal .arco-modal-content, .settings-compact-scroll",
    )
    const rows = [...root.querySelectorAll(".setting-row")]
    return {
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      scrollerOverflow: modal ? modal.scrollWidth > modal.clientWidth + 1 : false,
      cardOverflow: [...root.querySelectorAll(".setting-section-items")].some(
        (card) => card.scrollWidth > card.clientWidth + 1,
      ),
      rowHeights: rows.map((row) => box(row).height),
      rowClipped: rows.some((row) => {
        const rowBox = box(row)
        return [...row.querySelectorAll("button, .arco-btn, input")].some((el) => {
          const b = box(el)
          return b.right > rowBox.right + 0.5 || b.left < rowBox.left - 0.5
        })
      }),
      targets: [
        ...root.querySelectorAll(
          ".category-edit-button, .add-category-button, .category-delete, .hotkey-caps",
        ),
      ].map((el) => ({ cls: el.className, h: box(el).height, w: box(el).width })),
      caps: [...root.querySelectorAll(".hotkey-caps")].map((el) => el.textContent.trim()),
      tables: root.querySelectorAll(".arco-table").length,
    }
  }, scopeSelector)

test.describe("MOBILE-RESTYLE-2 Categories and Hotkeys", () => {
  for (const scheme of SCHEMES) {
    test(`MOBILE-RESTYLE-2-categories-466-${scheme}: Categories is a raised card of 44px rows without overflow`, async ({
      openApp,
    }) => {
      const { page } = await openPhone(openApp, { width: 466, settings: { themeMode: scheme } })
      await openSettingsPage(page, "categories")
      await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible()
      await expect(page.locator(".category-edit-button").first()).toBeVisible()
      await shoot(page, `after-categories-466-${scheme}`)

      const geometry = await tabGeometry(page, ".settings-compact")
      expect(geometry.docOverflow).toBe(false)
      expect(geometry.scrollerOverflow).toBe(false)
      expect(geometry.cardOverflow).toBe(false)
      expect(geometry.rowClipped).toBe(false)
      expect(geometry.rowHeights.length).toBeGreaterThan(4)
      for (const height of geometry.rowHeights) {
        expect(height).toBeGreaterThanOrEqual(56)
      }
      expect(geometry.targets.length).toBeGreaterThan(4)
      for (const { h, w } of geometry.targets) {
        expect(h).toBeGreaterThanOrEqual(MIN_TARGET)
        expect(w).toBeGreaterThanOrEqual(MIN_TARGET)
      }
      const paint = await settingsPaint(page)
      expect(paint.cardLift).toBeGreaterThanOrEqual(1.08)
    })

    test(`MOBILE-RESTYLE-2-hotkeys-951-${scheme}: Hotkeys rows show non-empty key caps or Not set in the 951x669 dialog`, async ({
      openApp,
    }) => {
      const { page } = await openApp({
        path: "/all",
        width: 951,
        height: 669,
        settings: { showStatus: "all", themeMode: scheme },
      })
      await expect(cards(page).first()).toBeVisible()
      await openDesktopSettingsTab(page, "Hotkeys")
      await expect(page.locator(".hotkey-caps").first()).toBeVisible()
      await shoot(page, `after-hotkeys-951-${scheme}`)

      const geometry = await tabGeometry(page, ".settings-modal .arco-tabs-content-item-active")
      expect(geometry.docOverflow).toBe(false)
      expect(geometry.scrollerOverflow).toBe(false)
      expect(geometry.cardOverflow).toBe(false)
      expect(geometry.rowClipped).toBe(false)
      expect(geometry.tables).toBe(0)
      expect(geometry.caps).toHaveLength(18)
      for (const text of geometry.caps) {
        expect(text.length).toBeGreaterThan(0)
      }
      // The four actions without a default binding are shown as unassigned, never as an empty cap.
      expect(geometry.caps.filter((text) => text === "Not set")).toHaveLength(4)
      for (const height of geometry.rowHeights) {
        expect(height).toBeGreaterThanOrEqual(56)
      }
      for (const { h } of geometry.targets) {
        expect(h).toBeGreaterThanOrEqual(MIN_TARGET)
      }
    })
  }

  test("MOBILE-RESTYLE-2-hotkeys-edit: a key can be added, shown as a cap and removed again", async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/all",
      width: 951,
      height: 669,
      settings: { showStatus: "all" },
    })
    await expect(cards(page).first()).toBeVisible()
    await openDesktopSettingsTab(page, "Hotkeys")
    const row = page.locator(".setting-row").filter({ hasText: "Navigate to the next category" })
    await expect(row.locator(".hotkey-caps")).toHaveText("Not set")

    await row.getByRole("button", { name: /Edit keys for/ }).focus()
    await page.keyboard.press("Enter")
    await row.getByRole("button", { name: /Add a key for/ }).click()
    await page.keyboard.press("g")
    await expect(row.locator(".hotkey-tag")).toHaveText("g")
    await shoot(page, "after-hotkeys-951-editing")

    // Leaving edit mode shows the key as a cap.
    await page
      .locator(".settings-modal .arco-tabs-content-item-active .setting-section-title")
      .click()
    await expect(row.locator(".hotkey-cap")).toHaveText("G")

    // Remove it again: the row is unassigned.
    await row.getByRole("button", { name: /Edit keys for/ }).click()
    await row.locator(".hotkey-tag .arco-tag-close-btn").click()
    await page
      .locator(".settings-modal .arco-tabs-content-item-active .setting-section-title")
      .click()
    await expect(row.locator(".hotkey-caps")).toHaveText("Not set")
  })
})
