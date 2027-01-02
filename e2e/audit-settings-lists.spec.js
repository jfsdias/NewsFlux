/* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside page.evaluate */
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/*
 * AUDIT-SET — Settings, Sources and list defects found by design audits, asserted as geometry,
 * computed style or text at the viewport where each shows:
 *  S1 wide Settings scroller fades out and leaves clearance below the last row
 *  S2 Settings selects show their value without truncation, the title column keeps 120px
 *  S3 "Stories per page" stepper has a single 1px seam beside each button, light and dark
 *  S4 Sources: Stale and Error are not drawn at 0; above zero they take the tone colour
 *  S5 chip rows (Discover) fade the overflowing edge and snap; no fade when everything fits
 *  S6 Sources status chips and pills carry an icon beside the word, with any accent colour
 *  L1 touch list rows are at least 44px tall at a wide width; a fine pointer keeps the density
 *  L2 the wide folder hero uses the same count label as the other views
 *  L3 one overflow icon in an editorial list
 *  L4 a disabled rail button keeps the size and round shape of its neighbours
 * The Discover scenario needs the same build flag as discover.spec.js (VITE_DISCOVER=1).
 */

const WIDE = { width: 951, height: 669 }
const PHONE = { width: 390, height: 844, touch: true }
const SCHEMES = ["light", "dark"]

const openSettings = async (page, tab) => {
  await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  if (tab) {
    await dialog.getByRole("button", { name: tab, exact: true }).click()
  }
  return dialog
}

// Feeds with a health problem: one stale (checked nine days ago), one with a provider error.
const routeUnhealthyFeeds = (page, mockUrl) =>
  page.route(`${mockUrl}/v1/feeds`, async (route) => {
    const response = await route.fetch()
    const feeds = await response.json()
    const stale = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString()
    Object.assign(feeds[3], { checked_at: stale })
    Object.assign(feeds[1], {
      parsing_error_count: 3,
      parsing_error_message: "Fixture parse error",
    })
    await route.fulfill({ response, json: feeds })
  })

test("AUDIT-SET-S1: the wide Settings scroller fades out and the last row scrolls clear of the edge", async ({
  openApp,
}) => {
  // The desktop dialog uses the same grouped list beside the page; Lists scrolls at 768px height.
  const { page } = await openApp({ path: "/settings", width: 1024, height: 768 })
  await page.getByRole("button", { name: "Lists", exact: true }).click()
  const result = await page.evaluate(async () => {
    const root = document.querySelector(".settings-compact-pane--page .settings-compact-scroll")
    root.scrollTop = root.scrollHeight
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const rows = [...root.querySelectorAll(".setting-row")]
    return {
      mask: getComputedStyle(root).maskImage,
      clearance: root.getBoundingClientRect().bottom - rows.at(-1).getBoundingClientRect().bottom,
    }
  })
  expect(result.mask).not.toBe("none")
  expect(result.clearance).toBeGreaterThanOrEqual(24)
})

test("AUDIT-SET-S2: Settings selects fit their value and the title column keeps 120px", async ({
  openApp,
}) => {
  // The selects of Look and bars, Lists and Story page start on long labels ("System theme",
  // "Thumbnail", "Blurred", "Warm night", "LXGW WenKai Screen" - 140px of text -, "Relaxed",
  // "Center"), so the measurement needs no popup: a value wider than its select would show as
  // truncated. The old 130px select could not hold the 140px font name; the new width must.
  const { page } = await openApp({
    path: "/",
    ...WIDE,
    settings: {
      themeMode: "system",
      articleListLayout: "column",
      coverDisplayMode: "thumbnail",
      readerWideMode: "blurred",
      readerTheme: "warm-night",
      fontFamily: "'LXGW WenKai Screen', sans-serif",
      readerLineHeight: "relaxed",
      titleAlignment: "center",
    },
  })
  const dialog = await openSettings(page, "Look and bars")
  const selected = dialog.locator(".setting-control .arco-select-view-value")
  const values = []
  for (const name of ["Look and bars", "Lists", "Story page"]) {
    await page.setViewportSize(WIDE)
    await dialog.getByRole("button", { name, exact: true }).click()
    await expect(dialog.getByRole("heading", { name, level: 2 })).toBeVisible()
    values.push(...(await selected.allTextContents()))
    for (const rootSize of ["16px", "24px", "32px"]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size
      }, rootSize)
      const measured = await dialog.evaluate((node) => ({
        truncated: [...node.querySelectorAll(".setting-control .arco-select-view-value")]
          .filter((value) => value.getClientRects().length > 0)
          .filter((value) => value.scrollWidth > value.clientWidth + 1)
          .map((value) => value.textContent),
        narrowTitles: [...node.querySelectorAll(".setting-row-header")]
          .filter((header) => header.getClientRects().length > 0)
          .filter((header) => header.getBoundingClientRect().width < 120)
          .map((header) => header.textContent),
        outside: [...node.querySelectorAll(".setting-control > *")]
          .filter((control) => control.getClientRects().length > 0)
          .filter(
            (control) =>
              control.getBoundingClientRect().right >
              control.closest(".setting-row").getBoundingClientRect().right + 1,
          )
          .map((control) => control.textContent),
      }))
      if (rootSize !== "32px") {
        expect(measured.truncated, `${name} ${rootSize}`).toEqual([])
      }
      expect(measured.outside, `${name} ${rootSize}`).toEqual([])
      expect(measured.narrowTitles, `${name} ${rootSize}`).toEqual([])
    }

    // The closed Fold and the closed Duo, where the select stands beside its title too.
    await page.evaluate(() => (document.documentElement.style.fontSize = ""))
    for (const width of [475, 466]) {
      await page.setViewportSize({ width, height: 700 })
      await expect(dialog.getByRole("heading", { name, level: 1 })).toBeVisible()
      const cut = await selected.evaluateAll((nodes) =>
        nodes
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.textContent),
      )
      expect(cut, `${name} ${width}`).toEqual([])
    }
  }
  expect(values.length).toBeGreaterThanOrEqual(7)
  expect(values).toEqual(
    expect.arrayContaining([
      "System theme",
      "Thumbnail",
      "Blurred",
      "Warm night",
      "LXGW WenKai Screen",
      "Relaxed",
      "Center",
    ]),
  )
  // The font name needs more than the old 130px select width, so truncation here means a regression.
  const fontTextWidth = await selected
    .filter({ hasText: "LXGW WenKai Screen" })
    .evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getBoundingClientRect().width
    })
  expect(fontTextWidth).toBeGreaterThan(130)
})

for (const scheme of SCHEMES) {
  test(`AUDIT-SET-S3-${scheme}: the Stories per page stepper has one 1px seam per button`, async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/", ...WIDE, settings: { themeMode: scheme } })
    const dialog = await openSettings(page, "Lists")
    const stepper = dialog.locator(".arco-input-number-mode-button").first()
    await expect(stepper).toBeVisible()
    const borders = await stepper.evaluate((node) => {
      const widths = (element) => {
        const style = getComputedStyle(element)
        return {
          left: Number.parseFloat(style.borderLeftWidth),
          right: Number.parseFloat(style.borderRightWidth),
          top: Number.parseFloat(style.borderTopWidth),
          bottom: Number.parseFloat(style.borderBottomWidth),
        }
      }
      const before = node.querySelector(".arco-input-group-addbefore")
      const after = node.querySelector(".arco-input-group-addafter")
      return {
        beforeAddon: widths(before),
        afterAddon: widths(after),
        beforeButton: widths(before.querySelector(".arco-input-number-step-button")),
        afterButton: widths(after.querySelector(".arco-input-number-step-button")),
      }
    })
    const none = { left: 0, right: 0, top: 0, bottom: 0 }
    expect(borders.beforeAddon).toEqual(none)
    expect(borders.afterAddon).toEqual(none)
    expect(borders.beforeButton).toEqual({ ...none, right: 1 })
    expect(borders.afterButton).toEqual({ ...none, left: 1 })
  })
}

test("AUDIT-SET-S4: Stale and Error are not drawn at zero; counts above zero take the tone", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({
    path: null,
    ...PHONE,
    settings: { showStatus: "all" },
  })
  await page.goto("/sources")
  await expect(page.getByTestId("mode-all")).toBeVisible()
  await expect(page.getByTestId("mode-unread")).toBeVisible()
  await expect(page.locator(".sources-category").first()).toBeVisible()
  await expect(page.getByTestId("filter-stale")).toHaveCount(0)
  await expect(page.getByTestId("filter-error")).toHaveCount(0)

  await routeUnhealthyFeeds(page, mock.url)
  await page.reload()
  await expect(page.getByTestId("filter-stale")).toContainText("1")
  await expect(page.getByTestId("filter-error")).toContainText("1")
  const some = await page.evaluate(() => {
    const read = (testId) => {
      const chip = document.querySelector(`[data-testid="${CSS.escape(testId)}"]`)
      return {
        chip: getComputedStyle(chip).color,
        count: getComputedStyle(chip.querySelector("b")).color,
      }
    }
    return { stale: read("filter-stale"), error: read("filter-error") }
  })
  expect(some.stale.count).not.toBe(some.stale.chip)
  expect(some.error.count).not.toBe(some.error.chip)
})

for (const accent of ["Red", "Orange"]) {
  test(`AUDIT-SET-S6-${accent}: Error and Stale carry their own icon beside the word`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openApp({
      path: null,
      ...PHONE,
      settings: { showStatus: "all", themeColor: accent },
    })
    await routeUnhealthyFeeds(page, mock.url)
    await page.goto("/sources")
    const stale = page.getByTestId("filter-stale")
    const error = page.getByTestId("filter-error")
    await expect(stale).toContainText("Stale")
    await expect(error).toContainText("Error")
    const icons = await page.evaluate(() => {
      const icon = (testId) => {
        const svg = document.querySelector(`[data-testid="${CSS.escape(testId)}"] svg`)
        return svg && { markup: svg.innerHTML, hidden: svg.getAttribute("aria-hidden") }
      }
      return { stale: icon("filter-stale"), error: icon("filter-error") }
    })
    expect(icons.stale).not.toBeNull()
    expect(icons.error).not.toBeNull()
    expect(icons.stale.hidden).toBe("true")
    expect(icons.error.hidden).toBe("true")
    expect(icons.stale.markup).not.toBe(icons.error.markup)
    // The per-source pills carry the same icons.
    await expect(page.locator(".source-pill--stale svg").first()).toBeVisible()
    await expect(page.locator(".source-pill--error svg").first()).toBeVisible()
  })
}

for (const themeMode of SCHEMES) {
  test(`AUDIT-SET-S5-${themeMode}: an overflowing chip row fades its edge and snaps; a row that fits does not`, async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/discover",
      ...PHONE,
      settings: { themeMode },
    })
    const row = page.getByRole("group", { name: "Topics" })
    await expect(row.getByRole("button").first()).toBeVisible()
    const fade = () =>
      row.evaluate((node) => ({
        end: getComputedStyle(node).getPropertyValue("--chips-fade-end").trim(),
        mask: getComputedStyle(node).maskImage,
        snap: getComputedStyle(node).scrollSnapType,
        overflow: node.scrollWidth > node.clientWidth + 1,
      }))
    const overflowing = await fade()
    expect(overflowing.overflow).toBe(true)
    await expect.poll(() => fade().then(({ end }) => end)).toBe("28px")
    const faded = await fade()
    expect(faded.mask).not.toBe("none")
    expect(overflowing.snap).toContain("x")
    await expect(row).toHaveAttribute("data-fade-end", "")
    await expect(row).not.toHaveAttribute("data-fade-start", "")
    await row.evaluate((node) => {
      node.scrollLeft = node.scrollWidth
    })
    await expect(row).toHaveAttribute("data-fade-start", "")
    await expect(row).not.toHaveAttribute("data-fade-end", "")
    await row.evaluate((node) => {
      node.scrollLeft = 0
    })

    await row.evaluate((node) => {
      for (const chip of [...node.children].slice(2)) {
        chip.style.display = "none"
      }
    })
    await expect.poll(() => fade().then(({ overflow }) => overflow)).toBe(false)
    await expect.poll(() => fade().then(({ end }) => end)).toBe("0px")
  })
}

test("AUDIT-SET-S5-catch-up: sections that come after the page opened fade at the edge too", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  // With the numbers hidden, "All" keeps its width when the stories arrive: only the new chips tell.
  const { page } = await openApp({
    path: "/catch-up",
    ...PHONE,
    width: 320,
    settings: { hideCounts: true },
  })
  const row = page.getByRole("group", { name: "Sections" })
  await expect.poll(() => row.getByRole("button").count()).toBeGreaterThan(3)
  expect(await row.evaluate((node) => node.scrollWidth > node.clientWidth + 1)).toBe(true)
  await expect(row).toHaveAttribute("data-fade-end", "")
})

test("AUDIT-SET-L1: touch rows are at least 44px tall at a wide width; a fine pointer keeps the density", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const settings = { articleListLayout: "list", markReadBy: "manually", showStatus: "all" }
  const heights = async (options) => {
    const { page } = await openApp({ path: "/all", ...WIDE, ...options, settings })
    await expect(page.locator(".list-entry-wrapper").first()).toBeVisible()
    return page
      .locator(".list-entry-wrapper")
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height))
  }
  const touch = await heights({ touch: true })
  expect(touch.length).toBeGreaterThan(2)
  expect(Math.min(...touch)).toBeGreaterThanOrEqual(44)
  const fine = await heights({ touch: false })
  expect(Math.min(...fine)).toBeLessThan(44)
})

test("AUDIT-SET-L2: the wide folder hero counts unread under the Unread filter", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { page } = await openApp({
    path: "/category/11",
    ...WIDE,
    touch: true,
    settings: { showStatus: "unread", markReadBy: "manually" },
  })
  const count = page.locator(".list-hero .list-hero-count")
  await expect(count).toContainText(/^\d+ unread/)
  await expect(count).not.toContainText("articles")
})

test("AUDIT-SET-L3: an editorial list uses one overflow icon on every row", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { page } = await openApp({
    path: "/all",
    ...WIDE,
    touch: true,
    settings: { articleListLayout: "editorial", markReadBy: "manually", showStatus: "all" },
  })
  await expect(page.locator(".card-quick-actions").first()).toBeAttached()
  const icons = await page
    .locator(".card-quick-actions svg")
    .evaluateAll((svgs) => [...new Set(svgs.map((svg) => svg.getAttribute("class")))])
  expect(icons.length).toBe(1)
  expect(icons[0]).not.toContain("more-vertical")
})

test("AUDIT-SET-L4: a disabled rail button keeps the size and round shape of its neighbours", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { page } = await openApp({
    path: null,
    ...WIDE,
    touch: true,
    settings: {
      articleListLayout: "column",
      listTools: EVERY_LIST_TOOL,
      markReadBy: "manually",
      showStatus: "all",
    },
  })
  await page.route("**/v1/entries?*", (route) => route.fulfill({ status: 500, json: {} }))
  await page.goto("/all")
  const trigger = page.locator('.list-control-rail button[aria-label="Select"]')
  await expect(trigger).toBeDisabled()
  const neighbour = page
    .locator(".list-control-rail button.list-rail-button:not(:disabled)")
    .first()
  const measure = (locator) =>
    locator.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const style = getComputedStyle(node)
      return {
        width: box.width,
        height: box.height,
        round:
          style.borderRadius === "50%" || Number.parseFloat(style.borderRadius) >= box.width / 2,
        opacity: Number(style.opacity),
      }
    })
  const disabled = await measure(trigger)
  const enabled = await measure(neighbour)
  expect(disabled.width).toBeCloseTo(enabled.width, 0)
  expect(disabled.height).toBeCloseTo(enabled.height, 0)
  expect(disabled.round).toBe(true)
  expect(disabled.opacity).toBeLessThan(1)
})
