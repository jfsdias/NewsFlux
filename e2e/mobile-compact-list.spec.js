import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * MOBILE-LIST — compact article list, list header and the single floating Mark all control.
 * Phones (COMPACT window class: width < 600 and height >= 480) get one compact row, a header with
 * Unread | All, search and a menu, pull-to-refresh, and one tonal "Mark all as read" pill.
 */

const PHONE = { width: 390, height: 844 }
const FOLD_CLOSED = { width: 416, height: 657 }
const FOLD_OPEN = { width: 884, height: 1104 }

const openPhone = (openApp, { viewport = PHONE, path = "/all", settings = {} } = {}) =>
  openApp({ path, ...viewport, touch: true, settings: { showStatus: "all", ...settings } })

const optionsMenuButton = (page) => page.getByRole("button", { name: "More list options" })
const markAllPill = (page) => page.getByRole("button", { name: "Mark all as read", exact: true })

const openOptionsMenu = async (page) => {
  await optionsMenuButton(page).click()
  await expect(page.getByRole("menuitem", { name: "Refresh" })).toBeVisible()
}

const readCount = async (mock) => {
  const ids = await mock.readIds()
  return ids.length
}

const dispatchPull = async (page, { fromY, toY }) => {
  const client = await page.context().newCDPSession(page)
  const x = 200
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x, y: fromY }],
  })
  const steps = 8
  for (let step = 1; step <= steps; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x, y: fromY + ((toY - fromY) * step) / steps }],
    })
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await client.detach()
}

for (const scheme of ["light", "dark"]) {
  test(`MOBILE-LIST-1-${scheme}: the compact row geometry fits at least five rows with right thumbnails`, async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp, { settings: { themeMode: scheme } })
    await expect(cards(page).first()).toBeVisible()

    /* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside page.evaluate */
    const metrics = await page.evaluate(() => {
      const rectOf = (element) => {
        const { bottom, height, left, right, top, width } = element.getBoundingClientRect()
        return { bottom, height, left, right, top, width }
      }
      const rows = [...document.querySelectorAll(".article-entry-card-shell")]
      const nav = document.querySelector(".compact-nav-bar").getBoundingClientRect()
      const fullyVisible = rows.filter((row) => {
        const { bottom, top } = row.getBoundingClientRect()
        return top >= 0 && bottom <= nav.top
      })
      const withThumb = rows.filter((row) => row.querySelector(".card-compact-thumb"))
      const first = rows[0]
      const title = first.querySelector(".card-title")
      const unread = rows.find((row) => row.classList.contains("unread"))
      const unreadTitle = unread.querySelector(".card-title")
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        fullyVisible: fullyVisible.length,
        thumbs: withThumb.slice(0, 5).map((row) => {
          const thumb = rectOf(row.querySelector(".card-compact-thumb"))
          const copy = rectOf(row.querySelector(".card-title"))
          const image = getComputedStyle(row.querySelector(".card-thumbnail img"))
          return { ...thumb, copyRight: copy.right, objectFit: image.objectFit }
        }),
        title: {
          fontSize: getComputedStyle(title).fontSize,
          lineHeight: getComputedStyle(title).lineHeight,
          fontWeight: getComputedStyle(unreadTitle).fontWeight,
        },
        unreadDot: getComputedStyle(unreadTitle, "::before").display,
        meta: getComputedStyle(first.querySelector(".card-compact-meta")).color,
        tertiary: getComputedStyle(document.body).getPropertyValue("--nf-text-tertiary").trim(),
        muted: getComputedStyle(document.body).getPropertyValue("--nf-text-muted").trim(),
        more: rectOf(first.querySelector(".card-quick-actions")),
        moreLabel: first.querySelector(".card-quick-actions").getAttribute("aria-label"),
        linkTag: first.querySelector(":scope > a.article-entry")?.tagName,
      }
    })

    /* eslint-enable unicorn/consistent-function-scoping */
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth)
    expect(metrics.fullyVisible).toBeGreaterThanOrEqual(5)
    expect(metrics.thumbs.length).toBeGreaterThan(0)
    for (const thumb of metrics.thumbs) {
      expect(thumb.width).toBe(76)
      expect(thumb.height).toBe(76)
      expect(thumb.right).toBe(metrics.innerWidth - 16)
      expect(thumb.copyRight).toBeLessThanOrEqual(thumb.left)
      expect(thumb.objectFit).toBe("cover")
    }
    expect(metrics.title.fontSize).toBe("17px")
    expect(metrics.title.lineHeight).toBe("22px")
    expect(metrics.title.fontWeight).toBe("600")
    expect(metrics.unreadDot).toBe("inline-block")
    expect(metrics.tertiary).toBe(scheme === "light" ? "#636e7a" : "#87919b")
    expect(metrics.meta).not.toBe(metrics.muted)
    expect(metrics.more.width).toBeGreaterThanOrEqual(44)
    expect(metrics.more.height).toBeGreaterThanOrEqual(44)
    expect(metrics.moreLabel).toMatch(/^More actions for /)
    expect(metrics.linkTag).toBe("A")

    // A read row uses the secondary colour, weight 500 and no dot.
    await page.locator(".article-entry-card-shell .card-quick-actions").first().click()
    await page.getByRole("menuitem", { name: /Mark as read/i }).click()
    const readRow = page.locator(".article-entry-card-shell.read").first()
    await expect(readRow).toBeVisible()
    const readStyle = await readRow.evaluate((row) => {
      const title = row.querySelector(".card-title")
      return {
        weight: getComputedStyle(title).fontWeight,
        color: getComputedStyle(title).color,
        dot: getComputedStyle(title, "::before").display,
        secondary: getComputedStyle(document.body).getPropertyValue("--nf-text-secondary").trim(),
      }
    })
    expect(readStyle.weight).toBe("500")
    expect(readStyle.dot).toBe("none")
    expect(readStyle.color).not.toBe("")
  })
}

test("MOBILE-LIST-2: the header shows title, unread count, Unread | All, search and one menu", async ({
  openApp,
}) => {
  const { page } = await openPhone(openApp, { settings: { showStatus: "unread" } })
  await expect(cards(page).first()).toBeVisible()
  const header = page.locator(".search-and-sort-bar-compact")
  await expect(header.locator(".list-header-name")).toHaveText("All")
  await expect(header.locator(".list-header-meta").first()).toHaveText(/^\d+ unread$/)
  await expect(header.getByText(/^Updated /)).toBeVisible()

  const filter = page.getByRole("radiogroup", { name: "Filter articles by status" })
  await expect(filter.getByRole("radio", { name: "Unread" })).toBeChecked()
  await filter.getByText("All", { exact: true }).click()
  await expect(filter.getByRole("radio", { name: "All" })).toBeChecked()
  await expect(header.locator(".list-header-meta").first()).toHaveText(/^\d+ stories$/)

  // The old header and footer controls are gone on phones.
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Select date" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Newest first|Oldest first/ })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Mark older articles as read" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0)

  const targets = await header.evaluate((element) =>
    [...element.querySelectorAll("button, input[type=radio] + *, label")]
      .filter((target) => target.getBoundingClientRect().width > 0)
      .map((target) => {
        const { height, width } = target.getBoundingClientRect()
        return { height, width }
      }),
  )
  for (const target of targets) {
    expect(target.height).toBeGreaterThanOrEqual(44)
  }

  // Search opens in place at the top of the list (no dialog) with saved views collapsed below.
  const searchButton = page.getByRole("button", { name: "Search", exact: true })
  await searchButton.click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  const searchField = page.getByLabel("Search article titles and content")
  await expect(searchField).toBeFocused()
  await expect(page.getByRole("button", { name: "Saved views" })).toHaveAttribute(
    "aria-expanded",
    "false",
  )
  await searchField.press("Escape")
  await expect(searchField).toHaveCount(0)
  await expect(searchButton).toBeFocused()
})

test("MOBILE-LIST-3: the options menu holds list commands and never Mark all", async ({
  openApp,
}) => {
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)

  for (const name of [/^Refresh/, /^Select/, /^Date/, /^Sort/, /^Mark older/, /^History/]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible()
  }
  await expect(page.getByRole("menuitem", { name: /Mark all/i })).toHaveCount(0)

  const firstTitle = await cards(page).first().getAttribute("data-entry-id")
  await page.getByRole("menuitem", { name: /^Sort/ }).click()
  await expect(cards(page).first()).not.toHaveAttribute("data-entry-id", firstTitle)

  await openOptionsMenu(page)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: /^Refresh/ })).toBeHidden()

  await openOptionsMenu(page)
  await page.getByRole("menuitem", { name: /^Select/ }).click()
  await expect(page.getByText(/\d+ selected/)).toBeVisible()
  await page.getByRole("button", { name: "Cancel" }).click()

  await openOptionsMenu(page)
  await page.getByRole("menuitem", { name: /^History/ }).click()
  await expect(page).toHaveURL(/\/history$/)
})

test("MOBILE-LIST-4: the floating Mark all pill confirms, marks and offers Undo, and hides when empty", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp, { settings: { showStatus: "unread" } })
  await expect(cards(page).first()).toBeVisible()
  const pill = markAllPill(page)
  await expect(pill).toBeVisible()
  await expect(pill).toContainText("Mark all")
  const box = await pill.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(48)
  expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width - 16 + 1)
  const nav = await page.locator(".compact-nav-bar").boundingBox()
  expect(box.y + box.height).toBeLessThan(nav.y)

  await pill.click()
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Mark All as Read", exact: true }).click()
  await expect.poll(() => readCount(mock)).toBeGreaterThan(100)
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible()

  // The unread list is now empty: calm empty state, no pill.
  await expect(page.getByText("No unread stories")).toBeVisible()
  await expect(page.getByRole("button", { name: "Show all" })).toBeVisible()
  await expect(pill).toBeHidden()

  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect.poll(() => readCount(mock)).toBe(0)
  await expect(cards(page).first()).toBeVisible()
  await expect(pill).toBeVisible()
})

test("MOBILE-LIST-5: pull-to-refresh and the menu command both refresh the list", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  const entryRequests = async () => {
    const requests = await mock.requests()
    return requests.filter((request) => request.startsWith("GET /v1/entries?")).length
  }

  const before = await entryRequests()
  await dispatchPull(page, { fromY: 220, toY: 520 })
  await expect.poll(entryRequests).toBeGreaterThan(before)

  await page.waitForTimeout(800)
  const afterPull = await entryRequests()
  await dispatchPull(page, { fromY: 220, toY: 240 })
  await page.waitForTimeout(500)
  expect(await entryRequests()).toBe(afterPull)

  await openOptionsMenu(page)
  await page.getByRole("menuitem", { name: /^Refresh/ }).click()
  await expect.poll(entryRequests).toBeGreaterThan(afterPull)
})

test("MOBILE-LIST-6: on a short Fold closed screen the pill is icon only", async ({ openApp }) => {
  const { page } = await openPhone(openApp, { viewport: FOLD_CLOSED })
  await expect(cards(page).first()).toBeVisible()
  const pill = markAllPill(page)
  await expect(pill).toBeVisible()
  const box = await pill.boundingBox()
  expect(box.width).toBe(52)
  expect(box.height).toBe(52)
  const label = await pill.locator(".mark-all-read-label").boundingBox()
  expect(label.width).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    FOLD_CLOSED.width,
  )
})

test("MOBILE-LIST-7: loading shows row skeletons and a failed refresh keeps the list with Retry", async ({
  openApp,
  mock,
}) => {
  await mock.fault("entries", "slow")
  const { page } = await openPhone(openApp)
  await expect(page.locator(".compact-loading-row").first()).toBeVisible()
  await mock.fault("entries", "ok")
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".compact-loading-row")).toHaveCount(0)

  await mock.fault("entries", "500")
  await openOptionsMenu(page)
  await page.getByRole("menuitem", { name: /^Refresh/ }).click()
  await expect(
    page.getByText("Could not refresh. Showing the articles already loaded."),
  ).toBeVisible()
  await expect(cards(page).first()).toBeVisible()
  await mock.fault("entries", "ok")
  await page.getByRole("button", { name: "Retry" }).click()
  await expect(page.getByText("Could not refresh.")).toBeHidden()
})

test("MOBILE-LIST-8: the open Fold keeps the footer controls and has no phone pill", async ({
  openApp,
}) => {
  const { page } = await openApp({ path: "/all", ...FOLD_OPEN, touch: true })
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".search-and-sort-bar-compact")).toHaveCount(0)
  await expect(page.locator(".mark-all-read-floating--compact")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeVisible()
  await expect(page.getByRole("radiogroup", { name: "Filter articles by status" })).toBeVisible()
})
