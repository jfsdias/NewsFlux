/**
 * UNDO-STAY — the Undo of a bulk "Mark all as read" keeps one place in the list's controls: dim
 * with nothing to undo, usable after the mark, still usable long after the first 8 seconds and in
 * another list, and nothing in the chrome moves (DESIGN.md §5.3).
 */

import { cards } from "./support/app.js"
import { expectSplit, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

const COPY = {
  "en-US": {
    undo: "Undo",
    read: /^\d+ read in Alfa Tech$/,
    unreadAgain: /^\d+ unread again in Alfa Tech$/,
    undone: /^Undone: /,
    more: "More list options",
    markAll: "Mark all as read",
    markAllRail: "Mark all as read",
  },
  "pt-BR": {
    undo: "Desfazer",
    read: /^\d+ lidas? em Alfa Tech$/,
    unreadAgain: /^\d+ (?:voltou a não lida|voltaram a não lidas) em Alfa Tech$/,
    undone: /^Desfeito: /,
    more: "Mais opções da lista",
    markAll: "Marcar todas como lidas",
    markAllRail: "Marcar todas como lidas",
  },
}

// A list's counter line, while a bulk mark or its Undo speaks in the count's place.
const SAID = ".list-said, .list-header-said"

const undoControl = (page, language = "en-US") =>
  page.getByRole("button", { name: COPY[language].undo, exact: true })

const expectDim = async (page, language) => {
  await expect(undoControl(page, language)).toHaveAttribute("aria-disabled", "true")
}

const expectUsable = async (page, language) => {
  await expect(undoControl(page, language)).toHaveAttribute("aria-disabled", "false")
}

const boxesOf = (page, selector) =>
  page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect()
      return { height: box.height, width: box.width, x: box.x, y: box.y }
    }),
  )

const intersects = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// Waits for the chrome to stop changing: late chunks (the date button) swap in after the list.
const settledBoxes = async (page, selector) => {
  let previous = ""
  let boxes = []
  await expect(async () => {
    boxes = await boxesOf(page, selector)
    const current = JSON.stringify(boxes)
    const isSettled = current === previous && boxes.every(({ height }) => height > 0)
    previous = current
    expect(isSettled).toBe(true)
  }).toPass()
  return boxes
}

// A new list without a reload, which would end the session's offer.
const moveTo = async (page, path) => {
  await page.evaluate((target) => {
    history.pushState(null, "", target)
    dispatchEvent(new PopStateEvent("popstate"))
  }, path)
  await expect(cards(page).first()).toBeVisible()
}

const openFeed = async (openApp, { width, height, language = "en-US", settings, userAgent }) => {
  const { page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    userAgent,
    settings: {
      language,
      articleListLayout: "column",
      showStatus: "all",
      ...settings,
    },
  })
  await page.clock.install()
  await page.goto("/feed/1")
  await expect(cards(page).first()).toBeVisible()
  return page
}

const RAIL_BUTTONS = ".list-control-rail button"

// Beside a story on the open Duo the rail's buttons stand at the end of the bar of the filters.
const DOCK_BUTTONS = ".list-dock-tools button"

const markAllFromRail = async (page, buttons = RAIL_BUTTONS) => {
  await page
    .locator(buttons)
    .and(page.getByRole("button", { name: COPY["en-US"].markAll }))
    .click()
}

const expectRestored = async (page, mock, language = "en-US") => {
  await undoControl(page, language).click()
  await expect.poll(() => mock.readIds()).toEqual([])
  // Said on the line, and by that one message alone.
  await expect(page.locator(SAID)).toHaveText(COPY[language].unreadAgain)
  await expect(page.getByText(COPY[language].undone)).toHaveCount(0)
  await expectDim(page, language)
}

test("UNDO-STAY-1: the rail's Undo is always there and keeps the last Mark all for later", async ({
  openApp,
  mock,
}) => {
  for (const viewport of [
    // The open iPhone Duo, with its synthetic fold: a story opens beside the list.
    { width: 951, height: 669, userAgent: IPHONE_UA },
    { width: 933, height: 704 },
  ]) {
    const page = await openFeed(openApp, viewport)
    await expectDim(page)
    const before = await settledBoxes(page, RAIL_BUTTONS)
    const readBefore = await mock.readIds()
    await markAllFromRail(page)
    await expectUsable(page)
    await expect.poll(() => mock.readIds()).not.toEqual([])
    await expect(page.locator(SAID)).toHaveText(COPY["en-US"].read)
    const readAfter = await mock.readIds()
    const marked = new Set(readAfter.filter((id) => !readBefore.includes(id)))
    expect(await boxesOf(page, RAIL_BUTTONS)).toEqual(before)

    await page.clock.fastForward(8500)
    await expectUsable(page)
    // At rest the line counts again; the offer is still announced where it was.
    await expect(page.locator(SAID)).toHaveCount(0)
    await expect(page.locator(".nf-undo-status:not(:empty)")).toContainText("marked as read")
    expect(await boxesOf(page, RAIL_BUTTONS)).toEqual(before)

    // Under Mark all, and never on the open Duo's crease (x 467 to 483).
    const [undoBox] = await boxesOf(page, ".list-control-rail .nf-undo-slot")
    const [markAllBox] = await boxesOf(page, ".list-control-rail .mark-all-read-action")
    expect(undoBox.y).toBeGreaterThanOrEqual(markAllBox.y + markAllBox.height)
    expect(undoBox.x + undoBox.width <= 467 || undoBox.x >= 483).toBe(true)

    // Another list, History, then Undo from there.
    await moveTo(page, "/history")
    await expectUsable(page)
    await moveTo(page, "/feed/2")
    await expectUsable(page)

    // On the Duo a story open beside the list takes Undo to the bar of the filters, and it works there.
    if (viewport.userAgent) {
      await cards(page).first().click()
      await expectSplit(page)
      await expectUsable(page)
    }
    await undoControl(page).click()
    await expect
      .poll(async () => {
        const read = await mock.readIds()
        return read.filter((id) => marked.has(id))
      })
      .toEqual([])
    await expect(page.locator(SAID)).toHaveText(COPY["en-US"].unreadAgain)
    await expect(page.getByText(COPY["en-US"].undone)).toHaveCount(0)
    await expectDim(page)
  }

  // An empty pick of List buttons still has it.
  const page = await openFeed(openApp, {
    width: 951,
    height: 669,
    settings: { listTools: [] },
  })
  await expectDim(page)
})

test("UNDO-STAY-2: on phones the Undo closes the pill row and nothing in it moves", async ({
  openApp,
  mock,
}) => {
  const devices = [
    { width: 420, height: 912 },
    { width: 466, height: 678 },
    { width: 475, height: 751 },
    { width: 360, height: 740 },
    { width: 360, height: 740, language: "pt-BR" },
    { width: 320, height: 640 },
    { width: 320, height: 640, language: "pt-BR" },
    // The widest pill of each language leaves the count the least room.
    { width: 420, height: 912, showStatus: "unread" },
    { width: 420, height: 912, language: "pt-BR", showStatus: "unread" },
    { width: 360, height: 740, showStatus: "unread" },
    { width: 360, height: 740, language: "pt-BR", showStatus: "unread" },
    { width: 320, height: 640, language: "pt-BR", showStatus: "unread" },
  ]
  let bareCounts = 0
  for (const { language = "en-US", showStatus = "all", ...viewport } of devices) {
    const page = await openFeed(openApp, { ...viewport, language, settings: { showStatus } })
    const row = ".list-header-row-secondary"
    // The status pills and Mark all as read, where it has room.
    const pills = `${row} label, ${row} button:not(.nf-undo-slot):visible`
    const where = JSON.stringify({ ...viewport, language, showStatus })
    await expectDim(page, language)

    // The longest "Updated …" text the row meets.
    await page.clock.fastForward("44:00")
    await expect(page.locator(".list-header-updated")).toContainText("44")
    const rowBefore = await settledBoxes(page, row)
    const pillsBefore = await settledBoxes(page, pills)
    const [undoBefore] = await settledBoxes(page, `${row} .nf-undo-slot`)
    const expectOneLine = async () => {
      expect(await boxesOf(page, row), where).toEqual(rowBefore)
      expect(await boxesOf(page, pills), where).toEqual(pillsBefore)
      const [undoBox] = await boxesOf(page, `${row} .nf-undo-slot`)
      expect(undoBox, where).toEqual(undoBefore)
      expect(undoBox.height, where).toBeGreaterThanOrEqual(44)
      expect(undoBox.x + undoBox.width, where).toBeLessThanOrEqual(viewport.width)
      for (const box of pillsBefore) {
        expect(intersects(undoBox, box), where).toBe(false)
        expect(
          Math.abs(box.y + box.height / 2 - undoBox.y - undoBox.height / 2),
          where,
        ).toBeLessThan(2)
      }
      for (const text of await boxesOf(page, `${row} .list-header-meta:visible`)) {
        for (const box of [...pillsBefore, undoBox]) {
          expect(intersects(text, box), where).toBe(false)
        }
      }
    }
    await expectOneLine()
    const cut = await page
      .locator(`${row} .list-header-meta`)
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.scrollWidth > element.clientWidth)
          .map((element) => element.textContent),
      )
    expect(cut, where).toEqual([])
    // Where the room is for the number alone, the number is there.
    const [bare] = await page.locator(`${row} .list-header-count`).evaluateAll((elements) =>
      elements
        .filter((element) => element.closest(".list-header-status").clientWidth < 80)
        .map((element) => {
          const digits = element.querySelector(".list-header-count-number")
          return {
            number: element.dataset.count,
            shown: digits.checkVisibility({ visibilityProperty: true }) ? digits.textContent : "",
            width: digits.getBoundingClientRect().width,
          }
        }),
    )
    if (bare) {
      expect(bare.shown, where).toBe(bare.number)
      expect(bare.width, where).toBeGreaterThan(0)
      bareCounts += 1
    }

    await page.getByRole("button", { name: COPY[language].more }).click()
    await page.getByRole("menuitem", { name: COPY[language].markAll }).click()
    await expectUsable(page, language)
    await expect.poll(() => mock.readIds()).not.toEqual([])
    // The line speaks in the count's own 44px: whole words, and neither button nor row moves.
    const said = page.locator(`${row} .list-header-said`)
    await expect(said).toHaveText(COPY[language].read)
    expect(await boxesOf(page, row), where).toEqual(rowBefore)
    expect(await boxesOf(page, `${row} .nf-undo-slot`), where).toEqual([undoBefore])
    const words = await said.evaluate((element) => {
      const column = element.parentElement.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      return {
        height: box.height,
        spill: Math.max(column.left - box.left, box.right - column.right),
      }
    })
    expect(words.height, where).toBeLessThanOrEqual(44)
    expect(words.spill, where).toBeLessThan(1)

    await page.clock.fastForward(8500)
    await expect(said).toHaveCount(0)
    await expectUsable(page, language)
    await expectOneLine()
    if (showStatus === "unread") {
      await expectRestored(page, mock, language)
      continue
    }

    // At rest the header folds on scroll again.
    const scroller = page.locator(".entry-list").first()
    await scroller.evaluate((element) => element.scrollTo({ top: 420 }))
    await expect(page.locator(".list-header-collapsed")).toHaveCount(1)
    // Folded, it cannot scroll inside: that would move the Undo from under the finger as it unfolds.
    const shift = await page.locator(".list-header-collapsible-inner").evaluate((element) => {
      element.scrollTop = 26
      return element.scrollTop
    })
    expect(shift, where).toBe(0)
    await scroller.evaluate((element) => element.scrollTo({ top: 0 }))
    await expect(page.locator(".list-header-collapsed")).toHaveCount(0)

    await moveTo(page, "/category/1")
    await expectUsable(page, language)
    await moveTo(page, "/feed/1")
    await expectUsable(page, language)
    await expectRestored(page, mock, language)
  }
  expect(bareCounts).toBeGreaterThan(0)
})

test("UNDO-STAY-3: in low windows every rail button, Undo included, fits without overlap", async ({
  openApp,
  mock,
}) => {
  for (const viewport of [
    { width: 912, height: 420 },
    { width: 678, height: 466 },
  ]) {
    const page = await openFeed(openApp, viewport)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 21 } })
    await expectDim(page)
    const before = await settledBoxes(page, RAIL_BUTTONS)
    const expectAllFit = async () => {
      const boxes = await boxesOf(page, RAIL_BUTTONS)
      expect(boxes).toEqual(before)
      for (const [index, box] of boxes.entries()) {
        const where = JSON.stringify({ viewport, box })
        expect(box.height, where).toBeGreaterThanOrEqual(44)
        expect(box.y, where).toBeGreaterThanOrEqual(0)
        expect(box.y + box.height, where).toBeLessThanOrEqual(viewport.height - 21)
        for (const other of boxes.slice(index + 1)) {
          expect(intersects(box, other), where).toBe(false)
        }
      }
    }
    await expectAllFit()
    await markAllFromRail(page)
    await expectUsable(page)
    await expectAllFit()
    await page.clock.fastForward(8500)
    await expectUsable(page)
    await expectAllFit()
    await moveTo(page, "/feed/2")
    await expectUsable(page)
    await moveTo(page, "/feed/1")
    await expectRestored(page, mock)
  }
})

test("UNDO-STAY-4: Undo also reaches the story open beside the list", async ({ openApp, mock }) => {
  const page = await openFeed(openApp, {
    width: 951,
    height: 669,
    userAgent: IPHONE_UA,
    settings: { markReadBy: "manually" },
  })
  await cards(page).first().click()
  await expectSplit(page)
  const reader = page.locator(".article-container")
  await expect(reader.getByRole("button", { name: "Mark as read", exact: true })).toBeVisible()

  await markAllFromRail(page, DOCK_BUTTONS)
  await expectUsable(page)
  await expect(reader.getByRole("button", { name: "Mark as unread", exact: true })).toBeVisible()

  await undoControl(page).click()
  await expect.poll(() => mock.readIds()).toEqual([])
  await expect(reader.getByRole("button", { name: "Mark as read", exact: true })).toBeVisible()
})

test("UNDO-STAY-5: selected stories keep their Undo when only the counts could not be refreshed", async ({
  openApp,
  mock,
}) => {
  // Select on the rail, as an owner who chose it has it.
  const page = await openFeed(openApp, {
    width: 933,
    height: 704,
    settings: { listTools: EVERY_LIST_TOOL },
  })
  await page.getByRole("button", { name: "Select", exact: true }).click()
  const checkboxes = page.locator("input[data-bulk-entry-checkbox]")
  await checkboxes.nth(0).check()
  await checkboxes.nth(1).check()
  await page.route(/\/v1\/feeds\/counters/, (route) => route.fulfill({ status: 500, body: "{}" }))
  await page.getByRole("button", { name: "Mark as read", exact: true }).click()
  await expect(page.getByText(/unread counts may be out of date/)).toBeVisible()
  await expect.poll(() => mock.readIds()).toHaveLength(2)
  await page.unroute(/\/v1\/feeds\/counters/)

  await page.clock.fastForward(8500)
  await expectUsable(page)
  await undoControl(page).click()
  await expect.poll(() => mock.readIds()).toEqual([])
})
