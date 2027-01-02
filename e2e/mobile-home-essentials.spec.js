import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * HOME-ESS — Home with Essentials (PR E of the mobile redesign, spec R5).
 * Header (date label, the "Home" h1, search, account), Essentials (all 5 at every width,
 * individual article links, the info sheet, the "Show Essentials" switch), the 16:9 highlight card and the
 * compact row strips (2 columns on the open Fold, odd last item spans).
 */

const PHONE = { width: 390, height: 844, touch: true }
const FOLD_OPEN = { width: 884, height: 1104, touch: false }
const SETTINGS = { markReadBy: "manually" }

const openHome = (openApp, { viewport = PHONE, scheme = "light", settings = {} } = {}) =>
  openApp({ path: "/", ...viewport, settings: { ...SETTINGS, themeMode: scheme, ...settings } })

const essentials = (page) => page.getByRole("region", { name: "Essentials", exact: true })
const items = (page) => page.locator("li.home-essentials-item")

const hasHorizontalOverflow = (page) =>
  page.evaluate(() => {
    const root = document.documentElement
    return root.scrollWidth > root.clientWidth + 1
  })

const box = async (locator) => {
  const rect = await locator.boundingBox()
  expect(rect).not.toBeNull()
  return rect
}

const latestSizes = (page) =>
  page.locator(".home-recent .home-row").evaluateAll((rows) =>
    rows.map((row) => ({
      id: row.querySelector("a.article-entry").dataset.entryId,
      size: row.querySelector(".editorial-item")?.dataset.editorialModule ?? "compact",
    })),
  )

// Home lifts saved stories, and their sources, among stories published close together, but only when
// the saved-stories request answers before the list. When it fails, two loads always agree.
const reloadWithoutSaved = async (page) => {
  await page.route(/\/v1\/entries\?(?:.*&)?starred=true/, (route) => route.abort())
  await page.reload()
}

// Latest is sized by the prominence score: same stories, same order as the Column layout, one
// readable lead, and every size kept after opening the lead, going back and marking it read.
const checkLatest = async ({ page, openApp, viewport, scheme }) => {
  await reloadWithoutSaved(page)
  const lead = page.locator(".home-recent .editorial-item-lead").first()
  await expect(lead).toBeVisible()
  const clipped = await lead
    .locator(".grid-card-title")
    .evaluate((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
  expect(clipped).toBe(false)

  const before = await latestSizes(page)
  const column = await openHome(openApp, {
    viewport,
    scheme,
    settings: { articleListLayout: "column" },
  })
  await reloadWithoutSaved(column.page)
  await expect
    .poll(() => latestSizes(column.page))
    .toEqual(before.map(({ id }) => ({ id, size: "compact" })))
  expect(column.errors).toEqual([])

  const link = lead.locator("a.article-entry")
  const id = await link.getAttribute("data-entry-id")
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/entry/${id}$`))
  await page.goBack()
  await expect.poll(() => latestSizes(page)).toEqual(before)
  // Back in the same instant the story opens: no reader stays over the list.
  await link.evaluate(
    (card) =>
      new Promise((resolve) => {
        const push = history.pushState
        history.pushState = (...args) => {
          history.pushState = push
          Reflect.apply(push, history, args)
          history.back()
        }
        globalThis.addEventListener("popstate", resolve, { once: true })
        card.click()
      }),
  )
  await expect(page.locator(".article-container")).toHaveCount(0)
  await lead.locator(".card-quick-actions").click()
  await page.getByRole("menuitem", { name: "Mark as read" }).click()
  await expect(lead.locator(`a.read[data-entry-id="${id}"]`)).toBeVisible()
  expect(await latestSizes(page)).toEqual(before)
}

for (const viewport of [
  { name: "390", ...PHONE, expectedItems: 5 },
  { name: "884", ...FOLD_OPEN, expectedItems: 5 },
]) {
  for (const scheme of ["light", "dark"]) {
    test(`HOME-ESS-1-${viewport.name}-${scheme}: header, Essentials, highlight card and strips follow the design`, async ({
      openApp,
    }) => {
      const { page, errors } = await openHome(openApp, { viewport, scheme })
      const isPhone = viewport.width < 600
      await expect(essentials(page)).toBeVisible()

      // Header: the date label above the page's only h1, search and the account button, all 44px
      // targets.
      await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible()
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1)
      await expect(page.locator(".home-header-date")).toHaveText(
        /^[A-Z][a-z]+, \d{1,2} [A-Z][a-z]+$/,
      )
      for (const name of ["Search", "Account and settings"]) {
        const rect = await box(page.getByRole("button", { name }))
        expect(rect.width).toBeGreaterThanOrEqual(44)
        expect(rect.height).toBeGreaterThanOrEqual(44)
      }

      // Essentials: every headline at every width, with no "+2 more" disclosure.
      await expect(items(page)).toHaveCount(viewport.expectedItems)
      await expect(page.getByRole("button", { name: /(Show|Hide) coverage$/ })).toHaveCount(0)
      await expect(essentials(page).locator(".home-section-sub")).toHaveText(
        /^5 stories from \d+ sources?$/,
      )

      // No internal scores or preference numbers anywhere in the section.
      const sectionText = await essentials(page).evaluate((element) => element.textContent)
      expect(sectionText).not.toMatch(/preference|score|loaded entries|\bunread\b/i)

      // Touch targets and the small-text colour rule.
      const targets = await page.evaluate(() => {
        const selectors = [
          ".home-header button",
          ".home-section-head button",
          ".home-section-head a",
          "a.home-essentials-title",
          ".home-essentials-sources:is(button)",
          ".home-essentials-expand",
        ]
        return selectors.flatMap((selector) =>
          [...document.querySelectorAll(selector)].map((element) => {
            const rect = element.getBoundingClientRect()
            return { selector, width: rect.width, height: rect.height }
          }),
        )
      })
      for (const target of targets) {
        expect(target.height, target.selector).toBeGreaterThanOrEqual(43.5)
        expect(target.width, target.selector).toBeGreaterThanOrEqual(43.5)
      }
      const colors = await page.evaluate(() => {
        // Small text must use a readable step of the text ladder (all at least 4.5:1).
        const ladder = []
        for (const token of ["--nf-text-primary", "--nf-text-secondary", "--nf-text-tertiary"]) {
          const probe = document.createElement("span")
          probe.style.color = `var(${token})`
          document.body.append(probe)
          ladder.push(getComputedStyle(probe).color)
          probe.remove()
        }
        const small = [
          ".home-header-date",
          ".home-section-sub",
          ".card-compact-meta",
          ".home-highlight-card .grid-card-meta",
        ].map((selector) => {
          const element = document.querySelector(selector)
          return element ? getComputedStyle(element).color : null
        })
        return { ladder, small }
      })
      for (const color of colors.small) {
        expect(color).not.toBeNull()
        expect(colors.ladder).toContain(color)
      }

      // Highlight card: 16:9 cover, nothing over the image, content-height card.
      const card = page.locator(".home-highlight-card").first()
      await expect(card).toBeVisible()
      const media = await box(card.locator(".grid-card-media"))
      const title = await box(card.locator(".grid-card-title"))
      expect(Math.abs(media.width / media.height - 16 / 9)).toBeLessThan(0.03)
      if (isPhone) {
        expect(title.y).toBeGreaterThanOrEqual(media.y + media.height - 1)
        expect(media.width).toBeGreaterThan(viewport.width - 40)
      } else {
        // Horizontal card: the image is on the left, the text on the right, side by side.
        expect(title.x).toBeGreaterThanOrEqual(media.x + media.width - 1)
        expect(media.x).toBeLessThan(title.x)
      }
      const cover = await card.locator(".grid-card-cover").evaluate((image) => ({
        fit: getComputedStyle(image).objectFit,
        height: getComputedStyle(image.closest(".home-highlight-card")).height,
        inlineHeight: image.closest(".home-highlight-card").style.height,
      }))
      expect(cover.inlineHeight).toBe("")
      expect(["cover", "contain"]).toContain(cover.fit)

      // Strips: the compact row, 2 columns on the open Fold with the odd last item spanning.
      const strips = await page.evaluate(() =>
        [...document.querySelectorAll(".home-rows")].map((list) => {
          const rows = [...list.children]
          const listRect = list.getBoundingClientRect()
          const last = rows.at(-1).getBoundingClientRect()
          return {
            count: rows.length,
            columns: getComputedStyle(list).gridTemplateColumns.split(" ").length,
            lastWidth: last.width,
            listWidth: listRect.width,
            fixedHeights: rows.some((row) => row.style.height !== ""),
            hasLead: !!list.querySelector(".editorial-item-lead"),
            compactRows: rows.every(
              (row) =>
                row.querySelector(".card-content-compact") ||
                (row.closest(".home-recent") &&
                  !!row.querySelector(".editorial-item-lead,.editorial-item-medium")),
            ),
          }
        }),
      )
      expect(strips.length).toBeGreaterThan(1)
      for (const strip of strips) {
        expect(strip.compactRows).toBe(true)
        expect(strip.fixedHeights).toBe(false)
        if (isPhone) {
          expect(Math.abs(strip.lastWidth - strip.listWidth)).toBeLessThan(1)
        } else {
          expect(strip.columns).toBe(2)
          // A lead shifts the columns: the last story keeps to one, alone in its row or not.
          if (strip.count % 2 === 1 && !strip.hasLead) {
            expect(Math.abs(strip.lastWidth - strip.listWidth)).toBeLessThan(1)
          } else {
            expect(strip.lastWidth).toBeLessThan(strip.listWidth * 0.6)
          }
        }
      }

      expect(await hasHorizontalOverflow(page)).toBe(false)
      if (isPhone && scheme === "dark") {
        // Home runs to the bottom edge of the window under the glass bar, leaves no empty band when
        // the bar shrinks to the pill, and keeps the last card's buttons above the bar at the end.
        const scroller = page.locator(".home-editorial-scroll.adaptive-scroll-area-native")
        const sBox = await box(scroller)
        expect(Math.round(sBox.y + sBox.height)).toBe(viewport.height)
        await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2)
        for (let step = 0; step < 3; step += 1) {
          await page.mouse.wheel(0, 120)
          await page.waitForTimeout(60)
        }
        const navBar = page.locator('[data-testid="compact-nav-bar"]')
        await expect(navBar).toHaveAttribute("data-pill", "true")
        await expect
          .poll(async () => {
            await scroller.evaluate((node) => {
              node.scrollTop = node.scrollHeight
            })
            await page.waitForTimeout(100)
            return scroller.evaluate((node) => ({
              atEnd: Math.abs(node.scrollTop + node.clientHeight - node.scrollHeight),
              loading: Boolean(node.querySelector(".load-more-container")),
            }))
          })
          .toMatchObject({ atEnd: 0, loading: false })
        await page.mouse.wheel(0, 120)
        await expect(navBar).toHaveAttribute("data-pill", "true")
        const endMetrics = await page.evaluate(() => {
          const scrollerEl = document.querySelector(".home-editorial-scroll")
          const navRect = document
            .querySelector('[data-testid="compact-nav-bar"]')
            .getBoundingClientRect()
          const controls = [
            ...document.querySelectorAll(
              ".home-editorial-content a, .home-editorial-content button",
            ),
          ]
          const lastControl = controls.at(-1)?.getBoundingClientRect()
          return {
            atEnd: Math.abs(
              scrollerEl.scrollTop + scrollerEl.clientHeight - scrollerEl.scrollHeight,
            ),
            lastBottom: lastControl?.bottom ?? 0,
            navTop: navRect.top,
            scrollerBottom: scrollerEl.getBoundingClientRect().bottom,
          }
        })
        expect(endMetrics.atEnd).toBeLessThanOrEqual(2)
        expect(Math.round(endMetrics.scrollerBottom)).toBe(viewport.height)
        expect(endMetrics.lastBottom).toBeLessThanOrEqual(endMetrics.navTop)
        await scroller.evaluate((node) => {
          node.scrollTop = 0
        })
      }
      if (scheme === "dark") {
        await checkLatest({ page, openApp, viewport, scheme })
      }
      expect(errors).toEqual([])
    })
  }
}

test("HOME-ESS-2: phones list every Essential as an individual article link", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openHome(openApp)
  await expect(items(page)).toHaveCount(5)
  await expect(items(page).locator("button.home-essentials-sources")).toHaveCount(0)
  for (const link of await page.locator("a.home-essentials-title").all()) {
    expect(await link.getAttribute("href")).toMatch(/\/entry\/\d+/)
  }
  expect(await hasHorizontalOverflow(page)).toBe(false)
  const firstLink = items(page).first().locator("a.home-essentials-title")
  await firstLink.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/entry\/\d+/)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

for (const scheme of ["light", "dark"]) {
  test(`HOME-ESS-3-${scheme}: the info button opens a plain-language sheet that closes with Escape`, async ({
    openApp,
  }) => {
    const { page } = await openHome(openApp, { scheme })
    const info = page.getByRole("button", { name: "How Essentials are chosen" })
    const infoBox = await box(info)
    expect(infoBox.height).toBeGreaterThanOrEqual(44)
    await info.click()
    const dialog = page.getByRole("dialog", { name: "How Essentials are chosen" })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("last 24 hours")
    await expect(dialog).toContainText("without AI")
    await expect(dialog).toContainText("Copies with the same link, or matching headlines")
    await expect(dialog).not.toContainText("share one headline")
    await expect(dialog).not.toContainText(/score|rank/i)
    // The sheet animates in: wait for it to settle at the bottom edge before measuring its bounds,
    // so a frame captured mid-animation (scaled) is never asserted.
    await expect
      .poll(async () => {
        const settled = await box(dialog)
        return Math.abs(settled.y + settled.height - 844)
      })
      .toBeLessThan(2)
    // The zoom-in animation settles the sides after the bottom edge; poll until it is fully inside.
    await expect
      .poll(async () => {
        const settled = await box(dialog)
        return settled.x >= 0 && settled.x + settled.width <= 390 + 1
      })
      .toBe(true)
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(info).toBeFocused()
  })
}

test("HOME-ESS-4: 'Show Essentials' is on by default, remembered, and preferences show no numbers", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openHome(openApp)
  const requestsBefore = await mock.requests()
  await expect(essentials(page)).toBeVisible()
  const tools = page.getByRole("button", { name: "Home tools" })
  const toolsBox = await box(tools)
  expect(toolsBox.height).toBeGreaterThanOrEqual(44)
  await tools.click()
  const sheet = page.getByRole("dialog", { name: "Home tools" })
  await expect(sheet).toBeVisible()
  const switchControl = sheet.getByRole("switch", { name: "Show Essentials" })
  await expect(switchControl).toBeChecked()

  const sources = sheet.getByLabel("Source preference")
  await expect.poll(() => sources.locator("option").count()).toBeGreaterThan(1)
  await sources.selectOption({ index: 1 })
  const more = sheet.getByRole("button", { name: "More from this source" })
  await more.click()
  await expect(more).toHaveAttribute("aria-pressed", "true")
  await expect(sheet.getByText(/Preference: /)).toHaveCount(0)
  await sheet.getByRole("button", { name: "Undo last change" }).click()
  await expect(more).toHaveAttribute("aria-pressed", "false")

  await switchControl.click()
  await expect(switchControl).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(essentials(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "View loaded stories" })).toHaveCount(0)
  await expect(page.getByText("Essentials is hidden.")).toBeVisible()
  await page.reload()
  await expect(page.getByText("Essentials is hidden.")).toBeVisible()
  await expect(essentials(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Show Essentials" }).click()
  await expect(essentials(page)).toBeVisible()

  // Works without AI and never writes: only Miniflux reads happen.
  expect(await mock.mutations()).toEqual([])
  expect(Object.keys(await mock.requests()).length).toBeGreaterThanOrEqual(
    Object.keys(requestsBefore).length,
  )
  expect(errors).toEqual([])
})

test("HOME-ESS-5: the account button opens the menu and Settings › General offers Logout", async ({
  openApp,
}) => {
  const { page } = await openHome(openApp)
  const avatar = page.getByRole("button", { name: "Account and settings" })
  await avatar.click()
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  for (const label of ["Settings", "Miniflux settings", "Report an issue", "About", "Logout"]) {
    await expect(menu.getByRole("menuitem", { name: label, exact: true })).toBeVisible()
  }
  await menu.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  // Reopen via the menu, open General, verify Logout is the last row and searchable.
  await avatar.click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-settings-tab-key="general"]').click()
  const lastRowTitle = dialog.locator(".setting-row .setting-row-header h6").last()
  await expect(lastRowTitle).toHaveText("Logout")

  // Escape steps back from General to the settings index before searching or closing.
  const searchBox = dialog.getByRole("searchbox").first()
  if (!(await searchBox.isVisible())) {
    await page.keyboard.press("Escape")
  }
  const searchResult = dialog.locator(".settings-compact-search-row", { hasText: "Logout" }).first()
  for (const query of ["log out", "sign out", "sair"]) {
    await searchBox.fill(query)
    await expect(searchResult).toBeVisible()
  }
  await searchResult.click()
  const logoutButton = dialog.getByRole("button", { name: "Logout" })
  await expect(logoutButton).toBeVisible()
  await expect(logoutButton).toBeFocused()
  await logoutButton.click()
  const confirm = page.getByRole("dialog", { name: "Confirm logout" })
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toBeHidden()
  await logoutButton.click()
  await page
    .getByRole("dialog", { name: "Confirm logout" })
    .getByRole("button", { name: "Logout" })
    .click()
  await expect(page).toHaveURL(/\/login$/)
})

test("HOME-ESS-6: loading, error and empty states for Essentials", async ({ openApp, mock }) => {
  // Loading: a status with the Essentials skeleton while the first request is pending.
  await mock.fault("entries", "slow")
  const { page } = await openHome(openApp)
  await expect(page.locator(".home-state-loading")).toBeVisible()
  await expect(page.getByText("Loading Essentials")).toHaveCount(1)
  await mock.fault("entries", "ok")
  await expect(essentials(page)).toBeVisible()
  await expect(page.locator(".home-state-loading")).toHaveCount(0)

  // Error: never disguised as an empty list; Retry recovers.
  const failing = await openHome(openApp)
  await mock.fault("entries", "500")
  await failing.page.reload()
  await expect(failing.page.getByRole("alert")).toBeVisible()
  await expect(essentials(failing.page)).toHaveCount(0)
  await mock.fault("entries", "ok")
  await failing.page.getByRole("button", { name: "Retry" }).click()
  await expect(essentials(failing.page)).toBeVisible()

  // Empty: nothing from the last 24 hours gives an explicit message, not a blank card.
  const quiet = await openApp({
    path: "/",
    ...PHONE,
    settings: { ...SETTINGS, themeMode: "light" },
  })
  await quiet.page.route("**/v1/entries?*", async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const entry of body.entries ?? []) {
      entry.published_at = "2020-01-01T00:00:00Z"
    }
    await route.fulfill({ response, json: body })
  })
  await quiet.page.reload()
  await expect(quiet.page.getByText("No stories from the last 24 hours yet.")).toBeVisible()
  await expect(items(quiet.page)).toHaveCount(0)
  await quiet.page.getByRole("button", { name: "View loaded stories" }).click()
  const loaded = quiet.page.getByRole("dialog", { name: "Loaded stories" })
  await expect(loaded.locator(".home-essentials-loaded-list a").first()).toBeVisible()
  await quiet.page.keyboard.press("Escape")

  // Everything read: the message is legible in the dark theme (it was black on black).
  const account = await mock.json("/v1/entries?limit=500")
  await fetch(`${mock.url}/v1/entries`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entry_ids: account.entries.map(({ id }) => id), status: "read" }),
  })
  const done = await openApp({ path: "/", ...PHONE, settings: { ...SETTINGS, themeMode: "dark" } })
  const message = done.page.locator(".home-state-zero-unread")
  await expect(message).toContainText("No unread stories")
  const channels = await message.locator("p").evaluateAll((lines) =>
    lines.map((line) =>
      getComputedStyle(line)
        .color.match(/[\d.]+/gu)
        .slice(0, 3)
        .map(Number),
    ),
  )
  expect(channels).toHaveLength(2)
  for (const rgb of channels) {
    expect(Math.min(...rgb)).toBeGreaterThan(120)
  }
})

test("HOME-ESS-7: long headlines are shown whole on the Home, on phones and on the open Fold", async ({
  openApp,
  mock,
}) => {
  const headline =
    "Supremo Tribunal Federal retoma julgamento sobre a responsabilidade das plataformas digitais por conteúdos publicados"
  for (const feed of [1, 2, 3, 4]) {
    await mock.inject(1, { title: headline, feed })
  }
  for (const viewport of [PHONE, FOLD_OPEN]) {
    const { page, errors } = await openHome(openApp, { viewport })
    await expect(essentials(page)).toBeVisible()
    // Home shows the story once (in Essentials, with "+3 sources"), so check every place it is.
    const titles = page.locator(
      ".home-editorial :is(.article-entry-title, a.home-essentials-title)",
      { hasText: headline },
    )
    await expect(titles.first()).toBeVisible()
    expect(await titles.count()).toBeGreaterThanOrEqual(1)
    // A clamped title is taller inside than its box; a whole one fits.
    const clipped = await titles.evaluateAll((elements) =>
      elements
        .filter((element) => element.scrollHeight > element.clientHeight + 1)
        .map((element) => element.className),
    )
    expect(clipped).toEqual([])
    expect(await hasHorizontalOverflow(page)).toBe(false)
    expect(errors).toEqual([])
  }
})

for (const viewport of [PHONE, FOLD_OPEN]) {
  test(`NF-0402-LOADED-${viewport.width}: loaded articles are accessible without truncation or extra requests`, async ({
    openApp,
    mock,
  }) => {
    // The panorama band is off here: this scenario counts every request the loaded-articles
    // dialog may cause, and the band loads its own data by design.
    const { page, errors } = await openHome(openApp, {
      viewport,
      settings: { homePanorama: false },
    })
    await page.route("**/v1/feeds", async (route) => {
      const response = await route.fetch()
      const feeds = await response.json()
      for (const id of [900, 902, 903, 904, 905]) {
        feeds.push({
          ...feeds[0],
          id,
          title: id === 902 ? "Catalog source 3" : " ".repeat(3),
          site_url: "",
          feed_url: "",
          icon: { icon_id: 0 },
        })
      }
      await route.fulfill({ response, json: feeds })
    })
    await page.route("**/v1/entries?*", async (route) => {
      // Only the Home list is reshaped; the read entries Essentials also asks for pass through.
      if (new URL(route.request().url()).searchParams.get("status") === "read") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const body = await response.json()
      const template = body.entries[0]
      body.entries = Array.from({ length: 260 }, (_, index) => ({
        ...template,
        id: 80_000 + index,
        title: index < 2 ? "Same title" : `Loaded article ${index}`,
        url: "https://example.test/shared",
        hash: "same-hash",
        feed_id: (index % 7) + 900,
        feed: {
          ...template.feed,
          id: (index % 7) + (index % 7 === 5 ? 901 : 900),
          title: index % 7 === 3 || index % 7 === 4 ? " ".repeat(3) : `Source ${(index % 7) + 1}`,
          site_url: index % 7 === 3 ? "https://fallback.example.test/feed" : "javascript:alert(1)",
          feed_url: "",
          icon: { icon_id: index < 50 ? 0 : 10_000 + index },
        },
        published_at:
          index === 258
            ? "2020-01-01T00:00:00Z"
            : index === 259
              ? "invalid"
              : new Date().toISOString(),
      }))
      body.total = body.entries.length
      await route.fulfill({ response, json: body })
    })
    await page.reload()
    const trigger = page.getByRole("button", { name: "View loaded stories" })
    await expect(trigger).toBeVisible()
    await page.waitForLoadState("networkidle")
    const requestsBefore = await mock.requests()
    const newRequests = []
    page.on("request", (request) => newRequests.push(request.url()))
    await trigger.focus()
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("dialog", { name: "Loaded stories" })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("Stories not yet loaded are not shown")
    const links = dialog.locator(".home-essentials-loaded-list a")
    await expect(links).toHaveCount(260)
    // Reach the first link from the opening focus using only keyboard navigation.
    await expect
      .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
      .toBe(true)
    for (
      let attempt = 0;
      attempt < 261 && !(await links.first().evaluate((node) => node === document.activeElement));
      attempt++
    ) {
      await page.keyboard.press("Tab")
    }
    await expect(links.first()).toBeFocused()
    for (let index = 1; index < 260; index++) {
      await page.keyboard.press("Tab")
      await expect(links.nth(index)).toBeFocused()
    }
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(links.first()).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused()
    await expect(links.first()).toHaveAccessibleName("Same title Source 1")
    await expect(links.nth(0)).toContainText("Same title")
    await expect(links.nth(1)).toContainText("Same title")
    await expect(links.nth(258)).toContainText("Loaded article 258")
    await expect(links.nth(259)).toContainText("Loaded article 259")
    const expectedSources = [
      "Source 1",
      "Source 2",
      "Catalog source 3",
      "fallback.example.test",
      "904",
      "905",
      "Source 7",
    ]
    for (const [index, name] of expectedSources.entries()) {
      await expect(links.nth(index).locator(".home-essentials-loaded-source")).toHaveText(name)
    }
    expect(await links.nth(0).getAttribute("href")).not.toEqual(
      await links.nth(1).getAttribute("href"),
    )
    expect(await hasHorizontalOverflow(page)).toBe(false)
    expect(await mock.requests()).toEqual(requestsBefore)
    expect(newRequests).toEqual([])
    expect(await mock.mutations()).toEqual([])
    await links.last().focus()
    await expect(links.last()).toBeFocused()
    expect(
      await links.last().evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        const container = element.closest(".arco-modal-content").getBoundingClientRect()
        return bounds.bottom <= container.bottom + 1 && bounds.top >= container.top - 1
      }),
    ).toBe(true)
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(links).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(dialog).toBeVisible()
    await links.last().focus()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await page.getByRole("button", { name: "Home tools" }).focus()
    await trigger.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    expect(newRequests).toEqual([])
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])

    await page.route("**/v1/feeds", async (route) => {
      const response = await route.fetch()
      const feeds = await response.json()
      for (const feed of feeds) {
        feed.title = ""
        feed.site_url = ""
        feed.feed_url = ""
        feed.icon = { icon_id: 0 }
      }
      await route.fulfill({ response, json: feeds })
    })
    await page.route("**/v1/entries?*", async (route) => {
      // Only the Home list is reshaped; the read entries Essentials also asks for pass through.
      if (new URL(route.request().url()).searchParams.get("status") === "read") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const body = await response.json()
      const entry = body.entries[0]
      body.entries = [
        {
          ...entry,
          title: "Fallback article",
          feed: {
            ...entry.feed,
            id: entry.feed_id,
            title: "Matching source",
            icon: { icon_id: 0 },
          },
          published_at: new Date().toISOString(),
        },
      ]
      body.total = 1
      await route.fulfill({ response, json: body })
    })
    await page.reload()
    const chip = items(page).first().locator(".home-essentials-chip")
    await expect(chip).toBeVisible()
    await expect(chip.locator(".home-essentials-chip-name")).toHaveText("Matching source")
    await expect(chip).toMatchAriaSnapshot(`- text: Matching source`)
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])

    // Selecting a loaded article must dismiss the sheet and leave the reader usable.
    const journey = await openHome(openApp, { viewport: { ...viewport, touch: true } })
    const journeyTrigger = journey.page.getByRole("button", { name: "View loaded stories" })
    await journeyTrigger.tap()
    const journeyDialog = journey.page.getByRole("dialog", { name: "Loaded stories" })
    const article = journeyDialog.locator(".home-essentials-loaded-list a").first()
    await expect(article).toBeVisible()
    await article.click({ modifiers: ["Control"] })
    await expect(journeyDialog).toBeVisible()
    await expect(journey.page).toHaveURL(/\/$/)
    await article.tap()
    await expect(journeyDialog).toBeHidden()
    const reader = journey.page.locator(".article-content")
    await expect(reader).toBeVisible()
    await expect(reader).toBeFocused()
    await journey.page.getByRole("button", { name: "Back to list" }).first().tap()
    await expect(journeyTrigger).toBeVisible()
    await journeyTrigger.tap()
    await expect(journeyDialog).toBeVisible()
    await journeyDialog.getByRole("button", { name: "Close" }).tap()
    await expect(journeyTrigger).toBeFocused()
    expect(await mock.mutations()).toEqual([])
    expect(journey.errors).toEqual([])

    const external = await openHome(openApp, {
      viewport: { ...viewport, touch: true },
      settings: { openSourceOnCardClick: true },
    })
    await external.page.getByRole("button", { name: "View loaded stories" }).tap()
    const externalDialog = external.page.getByRole("dialog", { name: "Loaded stories" })
    const externalLink = externalDialog.locator(".home-essentials-loaded-list a").first()
    await expect(externalLink).toHaveAttribute("target", "_blank")
    await external.context.route("https://**", (route) => route.abort())
    await externalLink.dispatchEvent("click", { button: 0 })
    await expect(externalDialog).toBeVisible()
    await expect(external.page).toHaveURL(/\/$/)
  })
}
