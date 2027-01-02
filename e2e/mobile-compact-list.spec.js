import { cards } from "./support/app.js"
import { fakeBridgeCalls, installFakeBridge } from "./support/fake-bridge.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { dispatchPull } from "./support/touch.js"

/*
 * MOBILE-LIST — compact article list and list header.
 * Phones (COMPACT window class: width < 600 and height >= 480) get one compact row, a header with
 * Unread | All, search, a menu, "Mark all as read" (also in the menu) and Undo, and
 * pull-to-refresh. Nothing floats over the stories but the bottom bar.
 */

const PHONE = { width: 390, height: 844 }
const FOLD_CLOSED = { width: 475, height: 751 }
const AIR = { width: 420, height: 912 }
// The closed iPhone Duo gives a strip at the right to the system.
const DUO_CLOSED = { width: 466, height: 678, inset: 84 }
const FOLD_OPEN = { width: 884, height: 1104 }

const openPhone = (openApp, { viewport = PHONE, path = "/all", settings = {} } = {}) =>
  openApp({ path, ...viewport, touch: true, settings: { showStatus: "all", ...settings } })

const optionsMenuButton = (page) => page.getByRole("button", { name: "More list options" })
const markAllButton = (page) =>
  page.locator(".search-and-sort-bar-compact").getByRole("button", { name: "Mark all as read" })
const markAllItem = (page) => page.getByRole("menuitem", { name: "Mark all as read", exact: true })

const openOptionsMenu = async (page) => {
  await optionsMenuButton(page).click()
  await expect(page.getByRole("menuitem", { name: "Refresh" })).toBeVisible()
}

const isStarred = async (mock, entryId) => {
  const { starred } = await mock.state()
  return starred.includes(entryId)
}

const isRead = async (mock, entryId) => {
  const ids = await mock.readIds()
  return ids.includes(entryId)
}

const readCount = async (mock) => {
  const ids = await mock.readIds()
  return ids.length
}

const listScrollArea = (page) =>
  page.locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
const swipeRows = (page) => page.locator(".article-entry-card-shell.entry-swipe-enabled")
const entryIdOf = async (row) =>
  Number(await row.locator("a.article-entry").getAttribute("data-entry-id"))
const rowById = (page, entryId) =>
  page.locator(`.article-entry-card-shell:has(a.article-entry[data-entry-id="${entryId}"])`)

// Drives a real touch drag through CDP so Chromium produces touch pointer events. With
// `release: false` the finger stays down and the returned function lifts it.
const dispatchDrag = async (page, { from, to, steps = 10, release = true }) => {
  const client = await page.context().newCDPSession(page)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: from.x, y: from.y }],
  })
  for (let step = 1; step <= steps; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          id: 1,
          x: from.x + ((to.x - from.x) * step) / steps,
          y: from.y + ((to.y - from.y) * step) / steps,
        },
      ],
    })
    await page.waitForTimeout(16)
  }
  const end = async () => {
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await client.detach()
  }
  if (release) {
    await end()
  }
  return end
}

// Row swipes start away from the screen edges (the back gesture and rail keep 24px each side).
const swipeRowLeft = async (page, row, fraction, options = {}) => {
  const box = await row.boundingBox()
  const from = { x: box.x + box.width - 32, y: box.y + box.height / 2 }
  return dispatchDrag(page, {
    from,
    to: { x: from.x - box.width * fraction, y: from.y },
    ...options,
  })
}

const swipeRowRight = async (page, row, fraction, options = {}) => {
  const box = await row.boundingBox()
  const from = { x: Math.max(box.x, 0) + 40, y: box.y + box.height / 2 }
  return dispatchDrag(page, {
    from,
    to: { x: from.x + box.width * fraction, y: from.y },
    ...options,
  })
}

for (const scheme of ["light", "dark"]) {
  test(`MOBILE-LIST-1-${scheme}: the compact row geometry fits at least five rows with right thumbnails`, async ({
    openApp,
  }) => {
    const { page } = await openPhone(openApp, {
      settings: { themeMode: scheme, articleListLayout: "column" },
    })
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
      const withThumb = rows.filter((row) => row.querySelector(".row-card-thumb"))
      const first = rows[0]
      const title = first.querySelector(".row-card-title")
      const unread = rows.find((row) => row.classList.contains("unread"))
      const unreadTitle = unread.querySelector(".row-card-title")
      const unreadHeadline = unread.querySelector(".list-card-headline")
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        fullyVisible: fullyVisible.length,
        thumbs: withThumb.slice(0, 5).map((row) => {
          const thumb = rectOf(row.querySelector(".row-card-thumb"))
          const copy = rectOf(row.querySelector(".row-card-title"))
          const image = getComputedStyle(row.querySelector(".row-card-thumb img"))
          const card = rectOf(row)
          return {
            ...thumb,
            copyRight: copy.right,
            cardRight: card.right,
            objectFit: image.objectFit,
          }
        }),
        title: {
          fontSize: getComputedStyle(title).fontSize,
          lineHeight: getComputedStyle(title).lineHeight,
          fontWeight: getComputedStyle(unreadTitle).fontWeight,
        },
        unreadDot: getComputedStyle(unreadHeadline, "::before").display,
        meta: getComputedStyle(first.querySelector(".row-card-meta")).color,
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
    // Rounded row cards (docs/design/list-views.md): an 88px trailing thumbnail inside the card's
    // 14px padding. (Before the list views redesign: 76px, flush with a 16px page margin.)
    for (const thumb of metrics.thumbs) {
      expect(thumb.width).toBe(88)
      expect(thumb.height).toBe(88)
      expect(Math.abs(thumb.right - (thumb.cardRight - 14))).toBeLessThanOrEqual(1.5)
      expect(thumb.copyRight).toBeLessThanOrEqual(thumb.left)
      expect(thumb.objectFit).toBe("cover")
    }
    expect(metrics.title.fontSize).toBe("17px")
    expect(metrics.title.lineHeight).toBe("22px")
    expect(metrics.title.fontWeight).toBe("700")
    expect(metrics.unreadDot).toBe("block")
    expect(metrics.tertiary).toBe(scheme === "light" ? "#5a6572" : "#aeaba6")
    expect(metrics.meta).not.toBe(metrics.muted)
    expect(metrics.more.width).toBeGreaterThanOrEqual(44)
    expect(metrics.more.height).toBeGreaterThanOrEqual(44)
    expect(metrics.moreLabel).toMatch(/^More actions for /)
    expect(metrics.linkTag).toBe("A")

    // A read row uses the secondary colour, weight 500 and no dot. The row's "⋯" shows on focus.
    await page.locator(".article-entry-card-shell > a.article-entry").first().focus()
    await page.locator(".article-entry-card-shell .card-quick-actions").first().click()
    await page.getByRole("menuitem", { name: /Mark as read/i }).click()
    const readRow = page.locator(".article-entry-card-shell.read").first()
    await expect(readRow).toBeVisible()
    const readStyle = await readRow.evaluate((row) => {
      const title = row.querySelector(".row-card-title")
      return {
        weight: getComputedStyle(title).fontWeight,
        color: getComputedStyle(title).color,
        dot: getComputedStyle(row.querySelector(".list-card-headline"), "::before").content,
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
  await expect(header.locator(".list-header-updated")).toHaveText(/just now$/, {
    useInnerText: true,
  })

  const filter = page.getByRole("radiogroup", { name: "Filter stories by status" })
  await expect(filter.getByRole("radio", { name: "Unread" })).toBeChecked()
  // Pills: the inactive ones are icon-only, so tap the pill itself (named for assistive tech).
  await filter.getByRole("radio", { name: "All" }).locator("xpath=ancestor::label[1]").click()
  await expect(filter.getByRole("radio", { name: "All" })).toBeChecked()
  await expect(header.locator(".list-header-meta").first()).toHaveText(/^\d+ stories$/)

  await expect(markAllButton(page)).toBeVisible()
  // The old header and footer controls are gone on phones.
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Select date" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Newest first|Oldest first/ })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Mark older stories as read" })).toHaveCount(0)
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
  const searchField = page.getByLabel("Search story titles and text")
  await expect(searchField).toBeFocused()
  await expect(page.getByRole("button", { name: "My views" })).toHaveAttribute(
    "aria-expanded",
    "false",
  )
  await searchField.press("Escape")
  await expect(searchField).toHaveCount(0)
  await expect(searchButton).toBeFocused()
})

test("MOBILE-LIST-3: the options menu holds list commands including Mark all", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)

  for (const name of [/^Refresh/, /^Select/, /^Date/, /^Sort/, /^Mark older/, /^History/]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible()
  }
  await expect(page.getByRole("menuitem").nth(1)).toHaveText("Mark all as read")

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
  // Every story in History is read already: nothing to mark.
  await openOptionsMenu(page)
  await expect(markAllItem(page)).toHaveCount(0)

  // With a phone behind it, the same menu offers "Listen to this list": the unread stories on
  // screen and loaded go to the player's queue, in the order of the list, at most 30. (The sort
  // toggled above is put back, so the list order is the server's newest first.)
  await installFakeBridge(context)
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem("settings", JSON.stringify({ ...settings, orderDirection: "desc" }))
  })
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)
  await page.getByRole("menuitem", { name: "Listen to this list" }).click()
  await expect(page.getByTestId("listen-bar")).toBeVisible()
  const calls = await fakeBridgeCalls(page)
  const queued = calls.filter(([method]) => method === "speechAdd").flatMap(([, ids]) => ids)
  const allAnswer = await mock.json("/v1/entries?limit=1000&order=published_at&direction=desc")
  const all = allAnswer.entries
  const unreadOrder = all.filter((entry) => entry.status === "unread").map((entry) => entry.id)
  expect(queued.length).toBeGreaterThan(0)
  expect(queued.length).toBeLessThanOrEqual(30)
  expect(unreadOrder.slice(0, queued.length)).toEqual(queued)

  // On an open fold the same menu hangs from the list's rail, with its own choice of items.
  await page.setViewportSize({ width: 951, height: 669 })
  await page.locator(".list-options-trigger:visible").click()
  await expect(page.getByRole("menuitem", { name: "Listen to this list" })).toBeVisible()
})

test("MOBILE-LIST-4: the Mark all menu item marks on the first tap and offers Undo, and is off when empty", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp, { settings: { showStatus: "unread" } })
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)
  const pill = markAllItem(page)
  await pill.click()
  await expect(page.getByText("Mark all as read?", { exact: true })).toHaveCount(0)
  await expect.poll(() => readCount(mock)).toBeGreaterThan(100)
  await expect(
    page.getByRole("button", { name: "Undo", exact: true, disabled: false }),
  ).toBeVisible()

  // The unread list is now empty: calm empty state, and nothing left to mark.
  await expect(page.getByText("No unread stories")).toBeVisible()
  await expect(page.getByRole("button", { name: "Show all" })).toBeVisible()
  await openOptionsMenu(page)
  await expect(pill).toHaveAttribute("aria-disabled", "true")
  await page.keyboard.press("Escape")
  await expect(pill).toBeHidden()

  await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
  await expect.poll(() => readCount(mock)).toBe(0)
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)
  await expect(pill).toBeVisible()
  await expect(pill).not.toHaveAttribute("aria-disabled", "true")
})

const boxOf = (locator) => locator.boundingBox()

for (const [id, device, { inset = 0, ...viewport }] of [
  ["MOBILE-LIST-23", "iPhone Air", AIR],
  ["MOBILE-LIST-24", "closed iPhone Duo", DUO_CLOSED],
  ["MOBILE-LIST-25", "closed Fold", FOLD_CLOSED],
]) {
  test(`${id}: Mark all as read and Undo sit side by side in the header and stay put (${device})`, async ({
    openApp,
    mock,
  }) => {
    const { page } = await openPhone(openApp, { viewport, path: "/feed/1" })
    if (inset > 0) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { right: inset } })
    }
    await expect(cards(page).first()).toBeVisible()
    const header = page.locator(".search-and-sort-bar-compact")
    const markAll = markAllButton(page)
    const undo = header.getByRole("button", { name: "Undo", exact: true })
    await expect(markAll).toBeEnabled()
    await expect(undo).toBeDisabled()

    const before = { markAll: await boxOf(markAll), undo: await boxOf(undo) }
    // One column with Search, the other with More.
    const search = await boxOf(header.getByRole("button", { name: "Search", exact: true }))
    const more = await boxOf(optionsMenuButton(page))
    expect(Math.abs(before.markAll.x - search.x)).toBeLessThan(1)
    expect(Math.abs(before.undo.x - more.x)).toBeLessThan(1)
    for (const box of Object.values(before)) {
      expect([box.width, box.height]).toEqual([44, 44])
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - inset)
    }

    // Two quick taps on the same spot mark the list and leave the offer alone.
    const spot = [before.markAll.x + 22, before.markAll.y + 22]
    await page.touchscreen.tap(...spot)
    await page.touchscreen.tap(...spot)
    await expect(undo).toBeEnabled()
    await expect.poll(() => readCount(mock)).toBe(18)
    await page.waitForTimeout(300)
    expect(await readCount(mock)).toBe(18)
    expect(await boxOf(markAll)).toEqual(before.markAll)
    expect(await boxOf(undo)).toEqual(before.undo)

    await undo.tap()
    await expect.poll(() => readCount(mock)).toBe(0)
    await expect(undo).toBeDisabled()

    // Nothing to mark: an empty list keeps the button, dim. History never has it.
    await header.getByRole("radio", { name: "Unread" }).locator("xpath=ancestor::label[1]").click()
    await expect(cards(page).first()).toBeVisible()
    await markAll.tap()
    await expect(page.getByText("No unread stories")).toBeVisible()
    await expect(markAll).toBeDisabled()
    expect(await boxOf(markAll)).toEqual(before.markAll)
    await openOptionsMenu(page)
    await page.getByRole("menuitem", { name: /^History/ }).click()
    await expect(page).toHaveURL(/\/history$/)
    await expect(header.getByRole("button", { name: "Undo", exact: true })).toBeVisible()
    await expect(markAll).toHaveCount(0)
  })
}

// The server's own answer with something changed in it.
const answerWith = (change) => async (route) => {
  const response = await route.fetch()
  await route.fulfill({ response, json: change(await response.json()) })
}

test("MOBILE-LIST-26: beside the two buttons the count and its time give up words, never digits", async ({
  openApp,
}) => {
  test.setTimeout(120_000)
  const states = []
  const wholeLabel = {
    "en-US": { unread: (count) => `${count} unread`, all: (count) => `${count} stories` },
    "pt-BR": { unread: (count) => `${count} não lidas`, all: (count) => `${count} notícias` },
  }
  for (const language of ["en-US", "pt-BR"]) {
    for (const showStatus of ["unread", "all"]) {
      const { context, page } = await openApp({
        path: null,
        ...AIR,
        touch: true,
        settings: { language, showStatus, articleListLayout: "column" },
      })
      let count = 0
      await context.route(
        /\/v1\/feeds\/counters/,
        answerWith((body) => ({ ...body, unreads: { ...body.unreads, 1: count } })),
      )
      await context.route(
        /\/v1\/feeds\/1\/entries\?/,
        answerWith((body) => ({ ...body, total: count })),
      )
      // The clock is the page's own, so the longest usual time ("44 min ago") is on the screen.
      await page.clock.install()
      for (count of [18, 9999, 123_456]) {
        await page.setViewportSize(AIR)
        await page.goto("/feed/1")
        await expect(cards(page).first()).toBeVisible()
        await page.clock.fastForward("44:00")
        await expect(page.locator(".list-header-updated")).toContainText("44")
        await expect(page.locator(".list-header-count")).toHaveText(
          wholeLabel[language][showStatus](count > 9999 ? "123k" : count.toLocaleString(language)),
        )
        for (const width of [
          320, 335, 340, 356, 360, 371, 375, 382, 390, 402, 420, 422, 440, 475, 560,
        ]) {
          await page.setViewportSize({ width, height: 800 })
          await expect
            .poll(() =>
              page.locator(".list-header-collapsible-inner").evaluate((node) => node.clientWidth),
            )
            .toBe(width)
          // The count settles with the frame that draws the new width, not before it.
          await page.evaluate(
            () =>
              new Promise((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              }),
          )
          const state = await page.evaluate(() => {
            const row = document.querySelector(".list-header-row-secondary")
            const number = row.querySelector(".list-header-count")
            const time = row.querySelector(".list-header-updated")
            const status = row.querySelector(".list-header-status").getBoundingClientRect()
            const boxes = [...row.querySelectorAll("label, button")]
              .map((element) => element.getBoundingClientRect())
              .filter(({ width }) => width > 0)
            return {
              cut: [number, time]
                .filter((element) => getComputedStyle(element).visibility === "visible")
                .filter(
                  (element) =>
                    element.scrollWidth > element.clientWidth ||
                    element.getBoundingClientRect().width > status.width + 0.5,
                )
                .map((element) => element.textContent),
              number: number.textContent.replaceAll(/\s+/gu, " ").trim(),
              word: getComputedStyle(number.querySelector(".list-header-count-word")).opacity,
              layout: row.querySelector(".list-header-status").dataset.countLayout,
              times: [...time.children]
                .filter((element) => element.checkVisibility({ visibilityProperty: true }))
                .map((element) => element.textContent),
              overflow: row.scrollWidth - row.clientWidth,
              overlaps: boxes.filter(
                ({ left, right }) => left < status.right && status.left < right,
              ).length,
              markAll: row.querySelector(".list-header-mark-all").checkVisibility(),
            }
          })
          states.push({ language, showStatus, count, width, ...state })
        }
        // With the number alone on the screen, the label is still read out whole.
        await page.setViewportSize({ width: 382, height: 800 })
        expect(await page.locator(".list-header-status").ariaSnapshot()).toContain(
          wholeLabel[language][showStatus](count > 9999 ? "123k" : count.toLocaleString(language)),
        )
      }
      await context.close()
    }
  }
  for (const state of states) {
    const where = JSON.stringify(state)
    expect(state.cut, where).toEqual([])
    expect(state.overflow, where).toBeLessThanOrEqual(0)
    expect(state.overlaps, where).toBe(0)
    expect(state.times.length, where).toBeLessThanOrEqual(1)
    // The word is on the screen, and the age goes before the count takes its two lines.
    expect(state.word, where).toBe("1")
    expect(state.times.length > 0 ? ["inline"] : ["inline", "stacked"], where).toContain(
      state.layout,
    )
    expect(state.number, where).toContain(
      state.count > 9999 ? "123k" : state.count.toLocaleString(state.language),
    )
    // Where the row has no room for the button, the menu still marks all.
    const hasRoom = state.width >= (state.language === "pt-BR" ? 371 : 356)
    expect(state.markAll, where).toBe(hasRoom)
  }
  // The wider the row, the more words: all three forms are met on the way.
  const forms = new Set(
    states.filter(({ language }) => language === "en-US").flatMap(({ times }) => times),
  )
  expect(forms).toEqual(new Set(["44 min", "44 min ago", "Updated 44 min ago"]))
  // The closed Fold has room for the usual count in words.
  const fold = states.find(({ count, width }) => count === 18 && width === FOLD_CLOSED.width)
  expect(fold.number).toBe("18 unread")
})

test("MOBILE-LIST-27: Mark all waits while an Undo runs, and for a moment after the jump to the next source", async ({
  openApp,
  mock,
}) => {
  const { context, page } = await openPhone(openApp, {
    viewport: AIR,
    path: "/feed/1",
    settings: { showStatus: "unread", markAllReadJumpToNext: true },
  })
  await expect(cards(page).first()).toBeVisible()
  const markAll = markAllButton(page)
  const { x, y } = await markAll.boundingBox()
  await markAll.tap()
  await expect(page).toHaveURL(/\/feed\/(?!1$)\d+$/)
  await expect(cards(page).first()).toBeVisible()
  // The second tap was meant for the list that is gone.
  await page.touchscreen.tap(x + 22, y + 22)
  await expect(markAll).toBeEnabled()
  await page.waitForTimeout(300)
  expect(await readCount(mock)).toBe(18)

  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await context.route(/\/v1\/entries$/, async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole("button", { name: "Undo", exact: true }).tap()
  await expect(markAll).toBeDisabled()

  // A write left running by the session that ended holds nothing in the next one.
  await page.getByTestId("compact-nav-sources").tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Logout" }).tap()
  await page.getByRole("dialog", { name: "Confirm logout" }).getByRole("button").last().tap()
  await expect(page).toHaveURL(/\/login$/u)
  await page.locator("input").nth(0).fill(mock.url)
  await page.locator("input").nth(1).fill("another-session")
  await page.getByRole("button", { name: "Login", exact: true }).first().tap()
  await expect(page).not.toHaveURL(/\/login$/u)
  await page.getByTestId("compact-nav-today").tap()
  await expect(cards(page).first()).toBeVisible()
  await expect(markAll).toBeEnabled()

  release()
  await expect.poll(() => readCount(mock)).toBe(0)
  await expect(markAll).toBeEnabled()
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

test("MOBILE-LIST-6: on a short Fold closed screen Mark all is a labelled menu item", async ({
  openApp,
}) => {
  const { page } = await openPhone(openApp, { viewport: FOLD_CLOSED })
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)
  const pill = markAllItem(page)
  await expect(pill).toBeVisible()
  const box = await pill.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)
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
    page.getByText("Could not refresh. Showing the stories already loaded."),
  ).toBeVisible()
  await expect(cards(page).first()).toBeVisible()
  await mock.fault("entries", "ok")
  await page.getByRole("button", { name: "Retry" }).click()
  await expect(page.getByText("Could not refresh.")).toBeHidden()
})

test("MOBILE-LIST-8: the open Fold keeps the footer controls and has no phone pill", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/all",
    ...FOLD_OPEN,
    touch: true,
    settings: { listTools: EVERY_LIST_TOOL },
  })
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".search-and-sort-bar-compact")).toHaveCount(0)
  await expect(page.locator(".mark-all-read-floating--compact")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeVisible()
  await expect(page.getByRole("radiogroup", { name: "Filter stories by status" })).toBeVisible()
})

test("MOBILE-LIST-9: a short swipe toggles read with an indicator and Undo, without opening the story", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp, { viewport: FOLD_CLOSED })
  const firstUnread = swipeRows(page)
    .filter({ has: page.locator("a.article-entry.unread") })
    .first()
  await expect(firstUnread).toBeVisible()
  const entryId = await entryIdOf(firstUnread)
  const row = rowById(page, entryId)

  const release = await swipeRowLeft(page, row, 0.3, { release: false })
  await expect(row).toHaveAttribute("data-swipe-action", "status")
  await expect(row.locator(".entry-swipe-indicator")).toContainText("Mark as read")
  await release()

  await expect.poll(() => mock.readIds()).toContain(entryId)
  await expect(page).toHaveURL(/\/all$/)
  await expect(page.getByText("Marked as read", { exact: true })).toBeVisible()
  await expect(row.locator(".entry-swipe-indicator")).toHaveCount(0)

  await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
  await expect.poll(() => mock.readIds()).not.toContain(entryId)

  // A drag that stops short of the threshold changes nothing and opens nothing.
  await swipeRowLeft(page, row, 0.08)
  await page.waitForTimeout(300)
  expect(await mock.readIds()).not.toContain(entryId)
  await expect(page).toHaveURL(/\/all$/)
})

test("MOBILE-LIST-10: a swipe right saves the story for later (the star) instead of read, with Undo", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp, { viewport: FOLD_CLOSED })
  await expect(swipeRows(page).first()).toBeVisible()
  const entryId = await entryIdOf(swipeRows(page).first())
  const row = rowById(page, entryId)
  const wasStarred = await isStarred(mock, entryId)
  const readBefore = await isRead(mock, entryId)

  const release = await swipeRowRight(page, row, 0.5, { release: false })
  await expect(row).toHaveAttribute("data-swipe-action", "star")
  await expect(row.locator(".entry-swipe-indicator-star")).toBeVisible()
  await release()

  await expect.poll(() => isStarred(mock, entryId)).toBe(!wasStarred)
  expect(await isRead(mock, entryId)).toBe(readBefore)
  await expect(page).toHaveURL(/\/all$/)
  await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
  await expect.poll(() => isStarred(mock, entryId)).toBe(wasStarred)
})

test("MOBILE-LIST-11: a vertical drag on a row scrolls the list and never swipes it", async ({
  openApp,
  mock,
}) => {
  await mock.inject(10)
  const { page } = await openPhone(openApp, { viewport: FOLD_CLOSED })
  const row = swipeRows(page).nth(1)
  await expect(row).toBeVisible()
  const readBefore = await readCount(mock)
  const scrollArea = listScrollArea(page)
  const before = await scrollArea.evaluate((element) => element.scrollTop)
  const box = await row.boundingBox()
  await dispatchDrag(page, {
    from: { x: box.x + box.width - 60, y: box.y + box.height },
    to: { x: box.x + box.width - 80, y: box.y - 160 },
  })
  await expect
    .poll(() => scrollArea.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(before)
  await expect(page.locator("[data-swipe-action]")).toHaveCount(0)
  expect(await readCount(mock)).toBe(readBefore)
  await expect(page).toHaveURL(/\/all$/)
})

test("MOBILE-LIST-12: the compact header folds its second row while scrolling down and returns going up", async ({
  openApp,
  mock,
}) => {
  await mock.inject(20)
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  const header = page.locator(".search-and-sort-bar-compact")
  const headerHeight = async () => {
    const box = await header.boundingBox()
    return box.height
  }
  const expanded = await headerHeight()

  const scrollArea = listScrollArea(page)
  for (const top of [100, 300, 500]) {
    await scrollArea.evaluate((element, value) => {
      element.scrollTop = value
    }, top)
    await page.waitForTimeout(80)
  }
  await expect(header).toHaveClass(/list-header-collapsed/)
  await expect.poll(headerHeight).toBeLessThan(expanded - 8)

  for (const top of [450, 400]) {
    await scrollArea.evaluate((element, value) => {
      element.scrollTop = value
    }, top)
    await page.waitForTimeout(80)
  }
  await expect(header).not.toHaveClass(/list-header-collapsed/)
  await expect.poll(headerHeight).toBeCloseTo(expanded, 0)
})

// The glass header lies over the list, which keeps the header's open height free above its first
// story. That room must stay the same while the second row folds and unfolds: any change moves
// every story on the screen away from the finger that is scrolling.
test("MOBILE-LIST-18: stories stay under the finger while the header folds and unfolds", async ({
  openApp,
  mock,
}) => {
  await mock.inject(40)
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  const header = page.locator(".search-and-sort-bar-compact")
  const scrollArea = listScrollArea(page)
  const list = scrollArea.locator('[role="list"]')
  // Where the list starts, whatever the scroll position; one sample per painted frame.
  const watch = () =>
    scrollArea.evaluate((element) => {
      const rows = element.querySelector('[role="list"]')
      const starts = []
      globalThis.listStarts = starts
      const sample = () => {
        starts.push(Math.round(rows.getBoundingClientRect().top + element.scrollTop))
        if (globalThis.listStarts === starts) {
          requestAnimationFrame(() => setTimeout(sample))
        }
      }
      sample()
    })
  const drift = () =>
    page.evaluate(() => {
      const starts = globalThis.listStarts
      globalThis.listStarts = null
      return { frames: starts.length, moved: Math.max(...starts) - Math.min(...starts) }
    })
  const headerHeight = async () => {
    const box = await header.boundingBox()
    return box.height
  }
  const scrollThrough = async (tops) => {
    for (const top of tops) {
      await scrollArea.evaluate((element, value) => {
        element.scrollTop = value
      }, top)
      await page.waitForTimeout(60)
    }
  }
  await expect(list).toBeVisible()
  const expanded = await headerHeight()

  await watch()
  await scrollThrough([100, 300, 500, 700])
  await expect(header).toHaveClass(/list-header-collapsed/)
  await expect.poll(headerHeight).toBeLessThan(expanded - 8)
  const folding = await drift()
  expect(folding.frames).toBeGreaterThan(5)
  expect(folding.moved).toBe(0)

  await watch()
  await scrollThrough([650, 600])
  await expect(header).not.toHaveClass(/list-header-collapsed/)
  await expect.poll(headerHeight).toBeCloseTo(expanded, 0)
  const unfolding = await drift()
  expect(unfolding.frames).toBeGreaterThan(5)
  expect(unfolding.moved).toBe(0)
})

// The browser scrolls ahead of the script: a flick that outruns the mounted rows shows empty space.
test("MOBILE-LIST-19: a screen of stories is ready past each edge of the list", async ({
  openApp,
  mock,
}) => {
  await mock.inject(60)
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  const scrollArea = listScrollArea(page)
  await scrollArea.evaluate((element) => {
    element.scrollTop = 4000
  })
  // How far the mounted stories reach past the top and the bottom of the screen, the lesser one.
  const ready = () =>
    scrollArea.evaluate((element) => {
      const root = element.getBoundingClientRect()
      const rows = [...element.querySelectorAll('[role="listitem"]')]
        .map((row) => row.getBoundingClientRect())
        .filter((box) => box.height > 0)
      return Math.min(
        root.top - Math.min(...rows.map((box) => box.top)),
        Math.max(...rows.map((box) => box.bottom)) - root.bottom,
      )
    })
  await expect.poll(ready).toBeGreaterThan(600)
})

test("MOBILE-LIST-13: no overlay covers a story at the top or mid-list", async ({ openApp }) => {
  for (const [width, height] of [
    [420, 912],
    [466, 678],
    [475, 751],
    [704, 933],
  ]) {
    const { page } = await openPhone(openApp, { viewport: { width, height } })
    await expect(cards(page).first()).toBeVisible()
    if (width >= 600) {
      await expect(page.locator(".list-control-rail .mark-all-read-action")).toBeVisible()
      continue
    }
    await expect(page.locator(".article-list-end-spacer,.mark-all-read-action")).toHaveCount(0)
    for (const top of [0, 500]) {
      await listScrollArea(page)
        .first()
        .evaluate((el, y) => {
          el.scrollTop = y
        }, top)
      await expect
        .poll(() =>
          listScrollArea(page)
            .first()
            .evaluate((el) => el.scrollTop),
        )
        .toBe(top)
      const hits = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".article-entry-card-shell")]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.bottom > 0 && r.top < innerHeight)
        const overlaps = []
        for (const el of document.querySelectorAll("button,[role=button],a[href]")) {
          if (
            el.closest(
              ".list-header-overlay,.compact-nav-bar,.article-entry-card-shell,.skip-link",
            ) ||
            !el.checkVisibility()
          ) {
            continue
          }
          const b = el.getBoundingClientRect()
          if (!b.width || !b.height) {
            continue
          }
          for (let node = el; node; node = node.parentElement) {
            if (["fixed", "absolute"].includes(getComputedStyle(node).position)) {
              if (
                boxes.some(
                  (r) =>
                    r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top,
                )
              ) {
                overlaps.push(el.outerHTML.slice(0, 100))
              }
              break
            }
          }
        }
        return { count: boxes.length, overlaps }
      })
      expect(hits.count).toBeGreaterThan(0)
      expect(hits.overlaps).toEqual([])
    }
    await listScrollArea(page)
      .first()
      .evaluate((el) => {
        el.scrollTop = 0
      })
    await openOptionsMenu(page)
    await expect(markAllItem(page)).toBeVisible()
  }
})

test("MOBILE-LIST-14: menu confirmation marks the list and Undo restores it", async ({
  openApp,
  mock,
}) => {
  const { page } = await openPhone(openApp, {
    path: "/feed/1",
    settings: {
      skipMarkAllReadConfirmation: false,
      markAllReadJumpToNext: true,
      showStatus: "unread",
    },
  })
  await expect(cards(page).first()).toBeVisible()
  await openOptionsMenu(page)
  await expect(page.getByText("Restore position")).toHaveCount(0)
  await markAllItem(page).click()
  const dialog = page.getByRole("dialog", { name: "Mark all as read?" })
  await expect(dialog).toBeVisible()
  for (const name of ["Cancel", "Mark all as read"]) {
    // The dialog grows as it opens: measure it at rest.
    const button = dialog.getByRole("button", { name, exact: true })
    await expect
      .poll(() => button.evaluate((element) => element.getBoundingClientRect().height))
      .toBeGreaterThanOrEqual(44)
  }
  await dialog.getByRole("button", { name: "Mark all as read", exact: true }).click()
  await expect.poll(() => readCount(mock)).toBeGreaterThan(0)
  await expect(page).toHaveURL(/\/feed\/(?!1$)\d+$/)
  await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
  await expect.poll(() => readCount(mock)).toBe(0)
})

test("MOBILE-LIST-15: the open Duo gets 44pt targets 8pt apart in the footer and the list header, with a fine pointer too", async ({
  openApp,
}) => {
  // 951x669 is the MEDIUM window class: touch sizing follows the class, not only the pointer.
  const { page } = await openApp({ path: "/all", width: 951, height: 669 })
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".app")).toHaveAttribute("data-touch-ui", "true")

  const controls = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        // The list's controls live in the floating rail on the open Duo (docs/design/list-views.md).
        ".list-control-rail button, .list-status-pills label.arco-radio-button, .search-and-sort-bar button, .list-title-button",
      ),
    ]
      .map((element) => {
        const { bottom, height, left, right, top, width } = element.getBoundingClientRect()
        return {
          name: element.getAttribute("aria-label") || element.textContent.trim(),
          segment: element.matches("label.arco-radio-button"),
          bottom,
          height,
          left,
          right,
          top,
          width,
        }
      })
      .filter(({ height, width }) => width > 0 && height > 0),
  )
  expect(controls.length).toBeGreaterThan(4)
  for (const control of controls) {
    expect(control.width, `${control.name} width`).toBeGreaterThanOrEqual(43.5)
    expect(control.height, `${control.name} height`).toBeGreaterThanOrEqual(43.5)
  }
  // Separate controls sit at least 8pt apart (segments of one Unread | All control abut by design).
  for (const [index, first] of controls.entries()) {
    for (const second of controls.slice(index + 1)) {
      if (first.segment && second.segment) {
        continue
      }
      const gapX = Math.max(second.left - first.right, first.left - second.right)
      const gapY = Math.max(second.top - first.bottom, first.top - second.bottom)
      expect(Math.max(gapX, gapY), `${first.name} / ${second.name} gap`).toBeGreaterThanOrEqual(7.5)
    }
  }
})

test("MOBILE-LIST-16: on the open Duo with a coarse pointer the article context menu items are 44pt tall", async ({
  openApp,
}) => {
  // Arco menus are portalled to <body>: their touch sizing follows the pointer, not the 768px width.
  const { page } = await openPhone(openApp, { viewport: { width: 951, height: 669 } })
  await expect(cards(page).first()).toBeVisible()
  await cards(page).first().click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: /Mark as (read|unread)/i })).toBeVisible()

  // offsetHeight: layout size, unaffected by the menu's opening scale animation.
  const heights = await page.evaluate(() =>
    [...document.querySelectorAll(".mobile-action-menu .arco-dropdown-menu-item")]
      .map((element) => element.offsetHeight)
      .filter((height) => height > 0),
  )
  expect(heights.length).toBeGreaterThan(3)
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(43.5)
  }
})

test("MOBILE-LIST-17: with an article open on a phone, the glass list header never paints over the reader", async ({
  openApp,
}) => {
  const { page } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".list-header-overlay")).toBeVisible()
  await cards(page).first().click()
  await expect(page).toHaveURL(/\/entry\/\d+/)
  await expect(page.locator(".article-container").first()).toBeVisible()

  // Probe the band where the list header sits: every point must belong to the reader, not the list.
  const hits = await page.evaluate(() =>
    [40, 80, 110].flatMap((y) =>
      [40, 195, 350].map((x) =>
        Boolean(document.elementFromPoint(x, y)?.closest(".list-header-overlay")),
      ),
    ),
  )
  expect(hits).not.toContain(true)
})

// The last one is a desktop window made wider with the list on screen: the list is drawn again in
// another scroller.
for (const [id, viewport, openedAt] of [
  ["MOBILE-LIST-20", PHONE],
  ["MOBILE-LIST-21", { width: 951, height: 669 }],
  ["MOBILE-LIST-22", { width: 1000, height: 800 }, { width: 600, height: 800 }],
]) {
  test(`${id}: the next page is asked for before the end of the list shows (${viewport.width}px)`, async ({
    openApp,
    mock,
  }) => {
    // 150 stories in pages of 50.
    await fetch(`${mock.url}/__e2e/triage-lowvocab`)
    const { page } = await openApp({
      path: "/feed/91",
      ...(openedAt ?? viewport),
      touch: !openedAt,
      settings: { showStatus: "all", pageSize: 50 },
    })
    await expect(cards(page).first()).toBeVisible()
    if (openedAt) {
      await page.setViewportSize(viewport)
      await expect(cards(page).first()).toBeVisible()
    }
    const nextPages = async () => {
      const requests = await mock.requests()
      return requests.filter((request) => request.includes("before_entry_id")).length
    }
    // Opening the list costs one page only.
    await page.waitForTimeout(800)
    expect(await nextPages()).toBe(0)

    // Hold the next page: what is asked while it is away was asked before the end showed.
    let release
    const held = new Promise((resolve) => {
      release = resolve
    })
    const holdCursorPage = async (route) => {
      await held
      await route.continue()
    }
    await page.context().route(/before_entry_id=/, holdCursorPage)
    const scroller = listScrollArea(page).first()
    const asked = page.waitForRequest(/before_entry_id=/, { timeout: 8000 })
    // Stop one screen and a half above the end. Rows get their real height as they come on screen,
    // which moves the end: approach it until it stays.
    const distance = () =>
      scroller.evaluate((node) => {
        const end = node.querySelector(".load-more-container").getBoundingClientRect().top
        const below = (end - node.getBoundingClientRect().bottom) / node.clientHeight
        if (Math.abs(below - 1.5) > 0.1) {
          node.scrollTop += (below - 1.5) * node.clientHeight
        }
        return below
      })
    await expect
      .poll(async () => {
        const below = await distance()
        return Math.abs(below - 1.5)
      })
      .toBeLessThan(0.1)
    await asked
    expect(await distance()).toBeGreaterThan(1)

    // It lands under the stories on screen, which stay where they are.
    const place = () =>
      scroller.evaluate(({ scrollHeight, scrollTop }) => ({ scrollHeight, scrollTop }))
    const before = await place()
    release()
    await expect
      .poll(async () => {
        const { scrollHeight } = await place()
        return scrollHeight
      })
      .toBeGreaterThan(before.scrollHeight + 1000)
    const after = await place()
    expect(after.scrollTop).toBe(before.scrollTop)

    if (id === "MOBILE-LIST-20") {
      await page.context().unroute(/before_entry_id=/, holdCursorPage)
      await scroller.evaluate((node) => (node.scrollTop = 0))
      await page.locator(".search-and-sort-bar-compact .list-title-button").click()
      await page.getByRole("button", { name: /^All folders/u }).click()
      await expect(page).toHaveURL(/\/all$/)
      await expect(cards(page).first()).toBeVisible()

      const slowPage = Promise.withResolvers()
      // All's next page has no published_after; Today's does. Only All's request is held.
      const isAllPage = (url) =>
        url.pathname.endsWith("/v1/entries") &&
        url.searchParams.has("before_entry_id") &&
        !url.searchParams.has("published_after")
      const holdAllPage = async (route) => {
        await slowPage.promise
        await route.continue()
      }
      await page.context().route(isAllPage, holdAllPage)

      try {
        const allAsked = page.waitForRequest((request) => isAllPage(new URL(request.url())))
        await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight))
        await allAsked

        // Today is a second list with its own next page: it must ask and load while All waits.
        await page.getByTestId("compact-nav-today").click()
        await expect(page).toHaveURL(/\/today$/u)
        await expect(cards(page).first()).toBeVisible()
        await expect(page.locator(".load-more-container")).toHaveAttribute("aria-busy", "false")

        const todayAsked = page.waitForResponse(
          (response) => {
            const url = new URL(response.url())
            return (
              url.pathname.endsWith("/v1/entries") &&
              url.searchParams.has("before_entry_id") &&
              response.ok()
            )
          },
          { timeout: 8000 },
        )
        const todayScroller = listScrollArea(page).first()
        const todayPlace = () =>
          todayScroller.evaluate(({ scrollHeight, scrollTop }) => ({ scrollHeight, scrollTop }))
        const todayBefore = await todayPlace()
        await todayScroller.evaluate((node) => (node.scrollTop = node.scrollHeight))
        await todayAsked
        await expect
          .poll(async () => {
            const { scrollHeight } = await todayPlace()
            return scrollHeight
          })
          .toBeGreaterThan(todayBefore.scrollHeight + 1000)
      } finally {
        slowPage.resolve()
      }
    }

    expect(await mock.mutations()).toEqual([])
  })
}
