import { cards, horizontalOverflow } from "./support/app.js"
import { box, inBand, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { dispatchDrag, scrollStandsStill } from "./support/touch.js"

/*
 * AUDIT-LISTS — the defects of the blind audit of 2026-12-29 in Home's header and in the lists: text
 * at 200%, a search that the list does not name, the search dialog across the crease, Mark all as
 * read lit with nothing to mark, and a failed refresh that hides how old the page is.
 */

const MINUTE = 60_000
const CREASE = [467, 483]
const AIR = { width: 420, height: 912, insets: { bottom: 34 } }
const DUO_CLOSED = { width: 466, height: 678, insets: { right: 84 } }
const DUO_OPEN = {
  width: 951,
  height: 669,
  insets: { bottom: 34, right: 84 },
  userAgent: IPHONE_UA,
}
const FOLD_CLOSED = { width: 475, height: 751, insets: {} }
const FOLD_OPEN = { width: 933, height: 704, insets: {} }
const NARROW = { width: 320, height: 700, insets: {} }
const PHONES = { air: AIR, "duo-closed": DUO_CLOSED, "fold-closed": FOLD_CLOSED }
const OPEN = { "duo-open": DUO_OPEN, "fold-open": FOLD_OPEN }

const refresh = (page) => page.getByTestId("home-refresh")
const searchField = (page, language = "en-US") =>
  page.getByRole("textbox", {
    name:
      language === "pt-BR"
        ? "Buscar títulos e textos das notícias"
        : "Search story titles and text",
  })

const open = async (openApp, { insets, ...device }, { settings, ...options } = {}) => {
  const app = await openApp({
    path: "/all",
    touch: true,
    settings: { markReadBy: "manually", ...settings },
    ...device,
    ...options,
  })
  const cdp = await app.context.newCDPSession(app.page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  return app
}

const openHome = async ({ mock, openApp }, device, { language = "en-US" } = {}) => {
  await mock.dataset("morning")
  const app = await open(openApp, device, { path: null, settings: { language } })
  await app.page.clock.install()
  await app.page.goto("/")
  await expect(refresh(app.page)).toContainText(language === "pt-BR" ? "agora mesmo" : "just now")
  return app
}

const enlarge = async (page) => {
  await page.addStyleTag({ content: "html { font-size: 200% !important }" })
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

/** The words the refresh button shows. */
const shownText = (page) =>
  refresh(page)
    .locator(".home-refresh-text")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.checkVisibility())
        .map((node) => node.textContent)
        .join("|"),
    )

/** What is wrong with the drawn words and controls of a header: covered, cut or off its room. */
const headerFaults = (page, selector, room) =>
  page.locator(selector).evaluate((header, right) => {
    const pieces = []
    const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const { currentNode: node } = walker
      const owner = node.parentElement
      // The forms of the age that wait to be measured are laid out, but not drawn.
      const isDrawn = owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      if (!node.data.trim() || !isDrawn || owner.closest(".a11y-visually-hidden")) {
        continue
      }
      const { overflow, position } = getComputedStyle(owner)
      if (position === "absolute" && overflow !== "visible") {
        continue
      }
      // A word that has given way whole leaves a box without width.
      if (overflow !== "visible" && owner.clientWidth === 0) {
        continue
      }
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) {
        pieces.push({ box: line, name: node.data.trim(), owner })
      }
    }
    for (const control of header.querySelectorAll("button, a, label.arco-radio-button")) {
      if (control.checkVisibility()) {
        const name = control.getAttribute("aria-label") ?? control.textContent
        pieces.push({ box: control.getBoundingClientRect(), name: `[${name}]`, owner: control })
      }
    }
    const faults = []
    for (const [index, first] of pieces.entries()) {
      if (first.box.left < -0.5 || first.box.right > right + 0.5) {
        faults.push(`off: ${first.name}`)
      }
      for (const second of pieces.slice(index + 1)) {
        if (first.owner.contains(second.owner) || second.owner.contains(first.owner)) {
          continue
        }
        const width =
          Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left)
        const height =
          Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top)
        // The refresh button's 44px reach a little over the date: a touch, not a cover.
        if (width > 1 && height > 6) {
          faults.push(`over: ${first.name} / ${second.name}`)
        }
      }
    }
    for (const node of header.querySelectorAll("*")) {
      const { overflowX, textOverflow } = getComputedStyle(node)
      const isCut = overflowX !== "visible" && node.scrollWidth > node.clientWidth + 1
      if (textOverflow === "ellipsis" && isCut && node.checkVisibility()) {
        faults.push(`cut: ${node.textContent}`)
      }
    }
    return faults
  }, room)

/** The digits as painted, whether the word is beside them, below them or hidden. */
const shownCount = (page) =>
  page.locator(".list-header-count-number").evaluate((node) => ({
    fontSize: Number.parseFloat(getComputedStyle(node).fontSize),
    text: node.textContent.replaceAll(/[,.]/gu, ""),
    width: node.getBoundingClientRect().width,
  }))
const roomOf = ({ insets, width }) => width - (insets.right ?? 0)

/* ---------- B1: text at 200% ---------- */

for (const [name, device] of Object.entries(PHONES)) {
  for (const language of ["en-US", "pt-BR"]) {
    test(`AUDIT-LISTS-1-${name}-${language}: at 200% the time of Home, its date and its controls keep apart`, async ({
      mock,
      openApp,
    }) => {
      const { page, errors } = await openHome({ mock, openApp }, device, { language })
      await enlarge(page)
      for (const minutes of [0, 44]) {
        await page.clock.fastForward(minutes * MINUTE)
        await expect
          .poll(() => headerFaults(page, ".home-header", roomOf(device)), `${minutes} min`)
          .toEqual([])
        // The time is still in words, and in a line that a finger finds.
        expect(await shownText(page)).toMatch(minutes === 0 ? /now|agora/u : /44/u)
        const target = await box(refresh(page))
        expect(target.height).toBeGreaterThanOrEqual(44)
      }
      // The date reads in one line: it does not fold itself beside the icons.
      const lines = await page.locator(".home-header-date").evaluate((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
      })
      expect(lines).toBe(1)
      expect(await horizontalOverflow(page)).toBe(false)
      expect(errors).toEqual([])
    })
  }
}

for (const [name, device] of Object.entries({ ...PHONES, narrow: NARROW })) {
  for (const language of ["en-US", "pt-BR"]) {
    test(`AUDIT-LISTS-2-${name}-${language}: at 200% the second row of a list gives up words whole, never digits`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("morning")
      let count = 0
      const { context, page } = await open(openApp, device, {
        path: null,
        settings: { language, showStatus: "unread" },
      })
      const answer = async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        await route.fulfill({ json: { ...body, total: count }, response })
      }
      await context.route(/\/v1\/(?:feeds\/\d+\/)?entries\?/u, answer)
      await context.route(/\/v1\/feeds\/counters/u, async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const unreads = Object.fromEntries(Object.keys(body.unreads).map((id) => [id, 0]))
        const [first] = Object.keys(body.unreads)
        await route.fulfill({
          json: { ...body, unreads: { ...unreads, [first]: count } },
          response,
        })
      })
      const { feeds } = { feeds: await mock.json("/v1/feeds") }
      for (const path of ["/all", `/feed/${feeds[0].id}`]) {
        for (count of [22, 9999]) {
          await page.goto(path)
          await expect(cards(page).first()).toBeVisible()
          await enlarge(page)
          await expect
            .poll(
              () => headerFaults(page, ".list-header-row-secondary", roomOf(device)),
              `${path} ${count}`,
            )
            .toEqual([])
          const shown = await shownCount(page)
          expect(shown.text, `${path} ${count}`).toMatch(new RegExp(String.raw`\b${count}\b`, "u"))
          // No smaller than on a phone with its usual text, and with the room its digits take.
          expect(shown.fontSize).toBeGreaterThanOrEqual(13)
          expect(shown.width).toBeGreaterThanOrEqual(shown.fontSize * 0.5 * String(count).length)
          await expect(page.locator(".list-header-row-secondary .list-status-pills")).toBeVisible()
        }
      }
    })
  }
}

/* ---------- the header with an Undo on offer ---------- */

for (const [name, device] of Object.entries({ "duo-closed": DUO_CLOSED, narrow: NARROW })) {
  test(`AUDIT-LISTS-10-${name}: at 200%, with Discover and an Undo in the header, name, time and controls keep apart`, async ({
    mock,
    openApp,
  }) => {
    for (const language of ["en-US", "pt-BR"]) {
      await mock.reset()
      const { page } = await openHome({ mock, openApp }, device, { language })
      const row = page.locator(".entry-swipe-enabled").first()
      await row.scrollIntoViewIfNeeded()
      const { bottom, top } = await box(row)
      const y = (top + bottom) / 2
      await dispatchDrag(page, { from: { x: 60, y }, stepMs: 16, to: { x: 270, y } })
      const header = page.locator(".home-header")
      const undo = header.getByRole("button", { name: /^(?:Undo|Desfazer)/ })
      await expect(undo).toBeVisible()
      await expect(header.getByTestId("home-header-discover")).toBeVisible()
      const title = page.getByRole("heading", { level: 1 })

      await enlarge(page)
      // While the offer lasts: once it is gone, so is what lay under it.
      await expect
        .poll(() => headerFaults(page, ".home-header", roomOf(device)), {
          message: language,
          timeout: 2500,
        })
        .toEqual([])
      await expect(undo).toBeVisible()
      // The page's name gives its room to the Undo, and is still read out; the time stays.
      expect(await title.evaluate((node) => node.clientWidth)).toBe(0)
      await expect(title).toHaveAccessibleName(language === "pt-BR" ? "Início" : "Home")
      await expect(refresh(page)).toBeVisible()

      await mock.fault("entries", "500")
      await refresh(page).tap()
      await expect.poll(() => shownText(page)).toMatch(/failed|falhou/iu)
      await expect
        .poll(() => headerFaults(page, ".home-header", roomOf(device)), `${language}, failed`)
        .toEqual([])
      expect(await horizontalOverflow(page)).toBe(false)
    }
  })
}

/* ---------- B2: the list says what was searched ---------- */

const words = (page) => page.locator(".active-search-filter").getByRole("button").first()
const clear = (page) => page.getByRole("button", { name: /^(?:Clear search|Limpar busca): / })

const searchFor = async (page, query) => {
  await page
    .getByRole("button", { name: /^(?:Search|Busca)/ })
    .first()
    .tap()
  await searchField(page).fill(query)
  await searchField(page).press("Enter")
}

for (const [name, device] of Object.entries({ ...PHONES, ...OPEN })) {
  test(`AUDIT-LISTS-3-${name}: a search is named in the list; its words open it and the cross ends it`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page, errors } = await open(openApp, device)
    await expect(cards(page).first()).toBeVisible()
    await expect(page.locator(".active-search-filter")).toHaveCount(0)
    const all = await cards(page).count()

    await searchFor(page, "city")
    await expect(words(page)).toHaveText("city")
    await expect(words(page)).toHaveAccessibleName("Search: city")
    await expect(clear(page)).toHaveAccessibleName("Clear search: city")
    await expect.poll(() => cards(page).count()).toBeLessThan(all)
    const found = await cards(page).count()
    for (const target of [words(page), clear(page)]) {
      const { height, width } = await box(target)
      expect(height).toBeGreaterThanOrEqual(44)
      expect(width).toBeGreaterThanOrEqual(44)
    }
    // In the row of the status pills, on the open screens; right under them on a phone.
    const pills = await box(page.locator(".list-status-pills"))
    const chip = await box(page.locator(".active-search-filter"))
    if (name in OPEN) {
      expect(Math.abs(chip.top - pills.top)).toBeLessThanOrEqual(1)
    } else {
      expect(chip.top).toBeGreaterThanOrEqual(pills.bottom)
      expect(chip.top - pills.bottom).toBeLessThanOrEqual(16)
    }

    await words(page).tap()
    await expect(searchField(page)).toBeFocused()
    await expect(searchField(page)).toHaveValue("city")
    await page.getByRole("button", { name: "Cancel", exact: true }).tap()
    await expect(words(page)).toHaveText("city")

    // One letter is a whole target too, and the two never lie over each other.
    await words(page).tap()
    await searchField(page).fill("i")
    await searchField(page).press("Enter")
    await expect(words(page)).toHaveText("i")
    const letter = await box(words(page))
    const cross = await box(clear(page))
    expect(letter.width).toBeGreaterThanOrEqual(44)
    expect(cross.width).toBeGreaterThanOrEqual(44)
    expect(letter.right).toBeLessThanOrEqual(cross.left)

    await clear(page).tap()
    await expect(page.locator(".active-search-filter")).toHaveCount(0)
    await expect.poll(() => cards(page).count()).toBeGreaterThan(found)
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  })

  test(`AUDIT-LISTS-4-${name}: a long search keeps to its place, beside a date, and is whole for a screen reader`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page } = await open(openApp, device, {
      settings: { listTools: EVERY_LIST_TOOL },
    })
    const query = "city OR harbour OR lantern OR orbit OR moths OR kettles OR couriers OR timetable"
    await expect(cards(page).first()).toBeVisible()
    if (name in OPEN) {
      await page.getByRole("button", { name: "Select date" }).tap()
    } else {
      await page.getByRole("button", { name: "More list options" }).tap()
      await page.getByRole("menuitem", { name: /^Date/ }).tap()
    }
    await page.getByRole("button", { name: "Last 7 days" }).tap()
    await searchFor(page, query)
    await expect(words(page)).toHaveAccessibleName(`Search: ${query}`)
    const date = page.getByRole("button", { name: /^Remove date filter: / })
    await expect(date).toBeVisible()

    const chip = await box(page.locator(".active-search-filter"))
    const day = await box(date)
    expect(chip.left).toBeGreaterThanOrEqual(0)
    expect(chip.right).toBeLessThanOrEqual(roomOf(device))
    const isApart =
      chip.right <= day.left ||
      day.right <= chip.left ||
      chip.bottom <= day.top ||
      day.bottom <= chip.top
    expect(isApart).toBe(true)
    // The cross is never pushed out by the words.
    const cross = await box(clear(page))
    expect(cross.right).toBeLessThanOrEqual(chip.right)
    expect(cross.width).toBeGreaterThanOrEqual(44)
    if (name === "duo-open") {
      expect(await inBand(page, ".list-pill-bar", CREASE)).toEqual([])
    }
    expect(await horizontalOverflow(page)).toBe(false)
  })
}

test("AUDIT-LISTS-5: the chip folds away with the date's on a phone, and an open view does not repeat its words", async ({
  mock,
  openApp,
}) => {
  const { page } = await open(openApp, AIR)
  await expect(cards(page).first()).toBeVisible()
  await searchFor(page, "Notícia")
  await expect(words(page)).toBeVisible()
  await expect(cards(page).first()).toBeVisible()
  await dispatchDrag(page, { from: { x: 200, y: 700 }, stepMs: 16, to: { x: 200, y: 300 } })
  await expect(words(page)).toBeHidden()
  await dispatchDrag(page, { from: { x: 200, y: 300 }, stepMs: 16, to: { x: 200, y: 700 } })
  await expect(words(page)).toBeVisible()

  await scrollStandsStill(page)
  await words(page).tap()
  await page.getByRole("button", { name: "My views", exact: true }).tap()
  await page.getByLabel("View name").fill("News")
  await page.getByRole("button", { name: "Save this view" }).tap()
  await page.getByRole("button", { name: "Open News" }).tap()
  const view = page.locator(".active-smart-view")
  await expect(view).toContainText("“Notícia”")
  await expect(page.locator(".active-search-filter")).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
})

/* ---------- B3: the search dialog ---------- */

for (const [name, device] of Object.entries(OPEN)) {
  test(`AUDIT-LISTS-6-${name}: the search opens on the list's page, with its field first and no manual`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page, errors } = await open(openApp, device)
    await expect(cards(page).first()).toBeVisible()
    const dialog = page.getByRole("dialog", { name: "Search" })
    const check = async () => {
      await expect(searchField(page)).toBeFocused()
      // The dialog grows into place.
      await expect
        .poll(async () => {
          const { width } = await box(dialog)
          return Math.round(width)
        })
        .toBe(name === "duo-open" ? 364 : 400)
      const { left, right } = await box(dialog)
      if (name === "duo-open") {
        // In the middle of the list's page: sixteen pixels from the rail and from the fold.
        const rail = await box(page.locator(".medium-navigation-rail"))
        expect(Math.abs(left - rail.right - 16)).toBeLessThanOrEqual(1)
        expect(right).toBeLessThanOrEqual(CREASE[0])
      } else {
        expect(Math.abs((left + right) / 2 - device.width / 2)).toBeLessThanOrEqual(1)
      }
      for (const action of ["Cancel", "Confirm"]) {
        const { height } = await box(dialog.getByRole("button", { name: action, exact: true }))
        expect(height).toBeGreaterThanOrEqual(44)
      }
    }
    await page.getByRole("button", { name: "Search", exact: true }).first().tap()
    await check()
    await expect(dialog).not.toContainText("My views")
    await expect(dialog).not.toContainText("Views belong to this server account")
    await expect(dialog).not.toContainText("No views yet")

    // Something to save: the views come under the field, which stays where the finger left it.
    const before = await box(searchField(page))
    await searchField(page).fill("city")
    await expect(dialog).toContainText("Views belong to this server account")
    await expect(dialog.getByRole("button", { name: "Save this view" })).toBeEnabled()
    const { left, top } = await box(searchField(page))
    expect([left, top]).toEqual([before.left, before.top])
    await dialog.getByRole("button", { name: "Save this view" }).tap()
    await expect(dialog).toContainText("saved")

    // A view exists: it is offered with an empty field too.
    await dialog.getByRole("button", { name: "Cancel", exact: true }).tap()
    await expect(dialog).toBeHidden()
    await page.getByRole("button", { name: "Search", exact: true }).first().tap()
    await check()
    await expect(dialog.getByRole("button", { name: /^Open / })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test("AUDIT-LISTS-7: beside an open story, and from Home, the search keeps to the left page too", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page } = await open(openApp, DUO_OPEN)
  const dialog = page.getByRole("dialog", { name: "Search" })
  const right = async () => {
    await expect(searchField(page)).toBeFocused()
    const edges = await box(dialog)
    return edges.right
  }
  await cards(page).first().tap()
  await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/u)
  await page.locator(".list-pill-bar").getByRole("button", { name: "More list options" }).tap()
  await page.getByRole("menuitem", { name: "Search", exact: true }).tap()
  expect(await right()).toBeLessThanOrEqual(CREASE[0])
  await page.goto("/")
  await page.getByRole("button", { name: "Search", exact: true }).first().tap()
  expect(await right()).toBeLessThanOrEqual(CREASE[0])
})

/* ---------- B5: Mark all as read with nothing to mark ---------- */

for (const [name, device] of Object.entries(OPEN)) {
  test(`AUDIT-LISTS-8-${name}: the rail's Mark all as read goes dim with nothing to mark, and stays in reach`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page, errors } = await open(openApp, device, {
      settings: { showStatus: "unread", skipMarkAllReadConfirmation: false },
    })
    const markAll = page.locator(".list-control-rail .mark-all-read-action")
    const undo = page.locator(".list-control-rail").getByRole("button", { name: "Undo" })
    const paint = () =>
      markAll.evaluate((node) => {
        const { backgroundColor, opacity } = getComputedStyle(node)
        return { backgroundColor, opacity: Number(opacity) }
      })
    await expect(cards(page).first()).toBeVisible()
    await expect(markAll).toBeEnabled()
    await markAll.evaluate((node) =>
      Promise.all(node.getAnimations().map((animation) => animation.finished)),
    )
    const lit = await paint()
    expect(lit.opacity).toBe(1)
    const place = await box(markAll)

    await markAll.tap()
    const question = page.locator(".mark-all-read-popconfirm")
    await question.getByRole("button", { name: "Mark all as read" }).tap()
    await expect(page.getByText("No unread stories")).toBeVisible()
    await expect(markAll).toHaveAttribute("aria-disabled", "true")
    await expect.poll(() => paint().then(({ opacity }) => opacity)).toBeLessThan(0.6)
    const dim = await paint()
    expect(dim.backgroundColor).not.toBe(lit.backgroundColor)
    expect(await box(markAll)).toEqual(place)

    // Still there for the keyboard and a screen reader, and a tap asks nothing.
    await markAll.focus()
    await expect(markAll).toBeFocused()
    await markAll.tap({ force: true })
    await page.waitForTimeout(300)
    await expect(question).toHaveCount(0)

    await undo.tap()
    await expect(cards(page).first()).toBeVisible()
    await expect(markAll).toBeEnabled()
    await expect.poll(paint).toEqual(lit)
    expect(errors).toEqual([])
  })
}

test("AUDIT-LISTS-11: the question of Mark all as read closes with the list it was asked for, and does not come back", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page } = await open(openApp, DUO_OPEN, {
    settings: {
      listTools: EVERY_LIST_TOOL,
      showStatus: "unread",
      skipMarkAllReadConfirmation: false,
    },
  })
  const markAll = page.locator(".list-control-rail .mark-all-read-action")
  const question = page.locator(".mark-all-read-popconfirm")
  await expect(cards(page).first()).toBeVisible()
  await markAll.tap()
  await expect(question).toBeVisible()
  await expect(markAll).toHaveAttribute("aria-expanded", "true")

  // The list is asked for again under the open question, as a reload by itself does.
  await page
    .locator(".list-control-rail")
    .getByRole("button", { name: /^Refresh/ })
    .evaluate((node) => node.click())
  await expect(question).toBeHidden()
  await expect(markAll).toBeEnabled()
  await expect(cards(page).first()).toBeVisible()
  await page.waitForTimeout(300)
  await expect(question).toBeHidden()
  await expect(markAll).toHaveAttribute("aria-expanded", "false")
  expect(await mock.mutations()).toEqual([])
})

/* ---------- B6: a refresh that fails keeps the age ---------- */

const FAILED = {
  "en-US": {
    air: "Failed · 5 min",
    "duo-closed": "Updated 5 min ago · Refresh failed",
    "duo-open": "Updated 5 min ago · Refresh failed",
    "fold-closed": "5 min ago · Failed",
    "fold-open": "Updated 5 min ago · Refresh failed",
    name: "Updated 5 min ago, Refresh failed, Retry",
  },
  "pt-BR": {
    air: "Falhou · 5 min",
    "duo-closed": "Atualizado: há 5 min · Atualização falhou",
    "duo-open": "Atualizado: há 5 min · Atualização falhou",
    "fold-closed": "há 5 min · Falhou",
    "fold-open": "Atualizado: há 5 min · Atualização falhou",
    name: "Atualizado: há 5 min, Atualização falhou, Tentar novamente",
  },
}

const expectOnLeftPage = async (page) => {
  const { right } = await box(refresh(page))
  expect(right).toBeLessThanOrEqual(CREASE[0])
  const day = await page.locator(".home-header-date").evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect().right
  })
  expect(day).toBeLessThanOrEqual(CREASE[0])
}

for (const [name, device] of Object.entries({ ...PHONES, ...OPEN })) {
  test(`AUDIT-LISTS-9-${name}: a refresh of Home that fails keeps the age of the page, at 200% too`, async ({
    mock,
    openApp,
  }) => {
    test.setTimeout(120_000)
    for (const language of ["en-US", "pt-BR"]) {
      await mock.reset()
      const { page } = await openHome({ mock, openApp }, device, { language })
      await page.clock.fastForward(5 * MINUTE)
      await mock.fault("entries", "500")
      await refresh(page).tap()
      await expect(refresh(page)).toHaveAccessibleName(FAILED[language].name)
      await expect.poll(() => shownText(page)).toBe(FAILED[language][name])
      expect(await headerFaults(page, ".home-header", roomOf(device))).toEqual([])
      if (name === "duo-open") {
        await expectOnLeftPage(page)
      }

      await enlarge(page)
      await expect
        .poll(() => headerFaults(page, ".home-header", roomOf(device)), language)
        .toEqual([])
      const shown = await shownText(page)
      expect(shown).toMatch(/5 min/u)
      expect(shown).toMatch(/failed|falhou/iu)
      if (name === "duo-open") {
        await expectOnLeftPage(page)
      }
      expect(await horizontalOverflow(page)).toBe(false)
    }
  })
}
