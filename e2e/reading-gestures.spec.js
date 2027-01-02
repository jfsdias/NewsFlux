import { mkdirSync, writeFileSync } from "node:fs"

import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * READ-GESTURE — reading and gestures on touch screens (synthetic account, invented stories).
 * List rows swipe both ways: left marks the story read, right saves it for later (the star, the
 * app's "Later"); Settings › Reading swaps the sides. A release past the distance, or a quick
 * flick, commits with Undo; anything else springs back. Vertical scrolling, the screen edges and
 * mouse drags are never row swipes. A one-time quick tour, reopened from Settings, and the
 * half-folded Duo posture's swap of the buttons and the stories are covered too.
 */

const PHONE = { width: 466, height: 932 }
const DUO_INNER = { width: 951, height: 669 }
const SHOTS = "test-results/gestures"

const openPhone = (openApp, { settings = {}, ...rest } = {}) =>
  openApp({
    path: "/all",
    ...PHONE,
    touch: true,
    settings: { showStatus: "all", themeMode: "dark", ...settings },
    ...rest,
  })

const swipeRows = (page) => page.locator(".article-entry-card-shell.entry-swipe-enabled")
const entryIdOf = async (row) =>
  Number(await row.locator("a.article-entry").getAttribute("data-entry-id"))
const rowById = (page, entryId) =>
  page.locator(`.article-entry-card-shell:has(a.article-entry[data-entry-id="${entryId}"])`)
const listScrollArea = (page) =>
  page.locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
const tour = (page) => page.getByTestId("app-tour")

const isStarred = async (mock, entryId) => {
  const { starred } = await mock.state()
  return starred.includes(entryId)
}
const mutationCount = async (mock) => {
  const mutations = await mock.mutations()
  return mutations.length
}
const isRead = async (mock, entryId) => {
  const ids = await mock.readIds()
  return ids.includes(entryId)
}

// A real touch drag through CDP, so Chromium produces touch pointer events. `stepMs` is the pause
// between moves (a small one makes a flick); with `release: false` the finger stays down and the
// returned function lifts it.
const touchDrag = async (page, { from, to, steps = 10, stepMs = 16, release = true }) => {
  const client = await page.context().newCDPSession(page)
  // A flick (no wait between its moves) carries its own times, 10ms apart: on a busy machine each
  // move takes two frames to deliver, and the app would measure a slow drag.
  const startedAt = Date.now() / 1000
  const timeOf = (step) => (stepMs > 0 ? {} : { timestamp: startedAt + step * 0.01 })
  await client.send("Input.dispatchTouchEvent", {
    ...timeOf(0),
    type: "touchStart",
    touchPoints: [{ id: 1, x: from.x, y: from.y }],
  })
  for (let step = 1; step <= steps; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      ...timeOf(step),
      type: "touchMove",
      touchPoints: [
        {
          id: 1,
          x: from.x + ((to.x - from.x) * step) / steps,
          y: from.y + ((to.y - from.y) * step) / steps,
        },
      ],
    })
    if (stepMs > 0) {
      await page.waitForTimeout(stepMs)
    }
  }
  const end = async () => {
    await client.send("Input.dispatchTouchEvent", {
      ...timeOf(steps + 1),
      type: "touchEnd",
      touchPoints: [],
    })
    await client.detach()
  }
  if (release) {
    await end()
  }
  return end
}

// Swipes a row by `distance` px (negative: left), starting well inside the row and away from the
// 24px screen-edge zones.
const swipeRow = async (page, row, distance, options = {}) => {
  const box = await row.boundingBox()
  const x = distance < 0 ? box.x + box.width - 48 : box.x + 48
  const y = box.y + box.height / 2
  return touchDrag(page, { from: { x, y }, to: { x: x + distance, y }, ...options })
}

const firstUnreadRow = async (page) => {
  const row = swipeRows(page)
    .filter({ has: page.locator("a.article-entry.unread") })
    .first()
  await expect(row).toBeVisible()
  return rowById(page, await entryIdOf(row))
}

const firstUnstarredRow = async (page, mock) => {
  const { starred } = await mock.state()
  const ids = await page
    .locator(".article-entry-card-shell.entry-swipe-enabled a.article-entry")
    .evaluateAll((links) => links.map((link) => Number(link.dataset.entryId)))
  const id = ids.find((entryId) => !starred.includes(entryId))
  return rowById(page, id)
}

// Fonts in, then a moment for the entrance transitions (the tour's drawings loop forever, so
// waiting for every animation to finish would never return).
const settle = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
}

// The fixture seeds the settings on every page load; once a scenario has chosen a value in
// Settings (and checked it was stored), later loads keep that choice on top of the seed.
const keepSetting = (context, values) =>
  context.addInitScript((overrides) => {
    const stored = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem("settings", JSON.stringify({ ...stored, ...overrides }))
  }, values)

const shot = async (page, name) => {
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ animations: "disabled", path: `${SHOTS}/${name}.png` })
}

const openReadingSettings = async (page) => {
  await page.goto("/settings")
  await page.locator('[data-settings-tab-key="reading"]').click()
  const section = page.locator("section.setting-section").filter({
    has: page.getByRole("heading", { name: "Gestures and folding" }),
  })
  await section.scrollIntoViewIfNeeded()
  return section
}

test.describe("row swipes", () => {
  test("READ-GESTURE-1: a swipe left marks the story read, with the label under the row and Undo", async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openPhone(openApp)
    const row = await firstUnreadRow(page)
    const entryId = await entryIdOf(row)

    const release = await swipeRow(page, row, -180, { release: false })
    await expect(row).toHaveAttribute("data-swipe-action", "status")
    const indicator = row.locator(".entry-swipe-indicator")
    await expect(indicator).toContainText("Mark as read")
    await expect(indicator).toHaveAttribute("data-side", "right")
    await expect(indicator).toHaveClass(/entry-swipe-indicator-armed/)
    // Whatever its shape, the moving story is opaque: the action's colour never shows behind text.
    const backgrounds = await swipeRows(page).evaluateAll((shells) =>
      shells.map((shell) => {
        shell.classList.add("entry-swiping")
        // A magazine card is painted by its content, a photo's colour as an image over it.
        const story = shell.classList.contains("feedmag-card")
          ? shell.querySelector(".grid-card-content")
          : shell.querySelector(":scope > .article-entry, :scope > .article-entry-card-content")
        const { backgroundColor, backgroundImage } = getComputedStyle(story)
        const isPhoto = story.closest(".feedmag-photo") && backgroundImage !== "none"
        return `${story.className}: ${isPhoto ? "painted" : backgroundColor}`
      }),
    )
    expect(backgrounds.length).toBeGreaterThan(0)
    expect(backgrounds.filter((value) => /: rgba\(/.test(value))).toEqual([])
    await shot(page, "row-swipe-left-466-dark")
    await release()

    await expect.poll(() => isRead(mock, entryId)).toBe(true)
    await expect(page).toHaveURL(/\/all$/)
    await expect(page.getByText("Marked as read", { exact: true })).toBeVisible()
    await expect(indicator).toHaveCount(0)
    // The row is back in place once the finger lifts.
    await expect(row).not.toHaveAttribute("style", /--entry-swipe-offset/)

    await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
    await expect.poll(() => isRead(mock, entryId)).toBe(false)
    expect(errors).toEqual([])
  })

  test("READ-GESTURE-2: a swipe right saves the story for later (the star), with Undo", async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openPhone(openApp)
    await expect(swipeRows(page).first()).toBeVisible()
    const row = await firstUnstarredRow(page, mock)
    const entryId = await entryIdOf(row)
    const readBefore = await isRead(mock, entryId)

    const release = await swipeRow(page, row, 180, { release: false })
    await expect(row).toHaveAttribute("data-swipe-action", "star")
    const indicator = row.locator(".entry-swipe-indicator")
    await expect(indicator).toContainText("Save")
    await expect(indicator).toHaveAttribute("data-side", "left")
    await expect(row.locator(".entry-swipe-indicator-star")).toBeVisible()
    await shot(page, "row-swipe-right-466-dark")
    await release()

    await expect.poll(() => isStarred(mock, entryId)).toBe(true)
    expect(await isRead(mock, entryId)).toBe(readBefore)
    await expect(page.locator(".nf-undo-status").getByText("Saved", { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/all$/)
    await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).click()
    await expect.poll(() => isStarred(mock, entryId)).toBe(false)

    // Gestures are only shortcuts: the row's ⋯ menu still has both actions.
    await row.locator("a.article-entry").focus()
    await page.keyboard.press("Shift+F10")
    await expect(page.getByRole("menuitem", { name: /^Mark as (read|unread)$/ })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "Save" })).toBeVisible()
    await page.keyboard.press("Escape")
    expect(errors).toEqual([])
  })

  test("READ-GESTURE-3: the Reading settings swap the sides: left saves for later, right marks read", async ({
    mock,
    openApp,
  }) => {
    const { context, page, errors } = await openPhone(openApp)
    await expect(swipeRows(page).first()).toBeVisible()
    const section = await openReadingSettings(page)
    const group = section.getByRole("radiogroup", { name: "Swipe a story left to" })
    await expect(group.getByRole("radio", { name: "Mark read or unread" })).toBeChecked()
    await group.getByText("Save", { exact: true }).click()
    await expect(group.getByRole("radio", { name: "Save" })).toBeChecked()
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem("settings")).swipeLeftAction),
    ).toBe("later")

    await keepSetting(context, { swipeLeftAction: "later" })
    await page.goto("/all")
    await expect(swipeRows(page).first()).toBeVisible()
    const starRow = await firstUnstarredRow(page, mock)
    const starId = await entryIdOf(starRow)
    const releaseLeft = await swipeRow(page, starRow, -180, { release: false })
    await expect(starRow).toHaveAttribute("data-swipe-action", "star")
    await expect(starRow.locator(".entry-swipe-indicator")).toContainText("Save")
    await releaseLeft()
    await expect.poll(() => isStarred(mock, starId)).toBe(true)

    const readRow = await firstUnreadRow(page)
    const readId = await entryIdOf(readRow)
    const releaseRight = await swipeRow(page, readRow, 180, { release: false })
    await expect(readRow).toHaveAttribute("data-swipe-action", "status")
    await expect(readRow.locator(".entry-swipe-indicator")).toContainText("Mark as read")
    await releaseRight()
    await expect.poll(() => isRead(mock, readId)).toBe(true)

    // The same row is read now: the armed swipe names what it would do to THIS story — unread.
    const releaseAgain = await swipeRow(page, readRow, 180, { release: false })
    await expect(readRow).toHaveAttribute("data-swipe-action", "status")
    await expect(readRow.locator(".entry-swipe-indicator")).toContainText("Mark as unread")
    await releaseAgain()
    await expect(page.getByText("Marked as unread", { exact: true })).toBeVisible()
    await expect.poll(() => isRead(mock, readId)).toBe(false)
    expect(errors).toEqual([])
  })

  test("READ-GESTURE-4: a short slow drag springs back; a quick flick over the same span commits", async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openPhone(openApp)
    const row = await firstUnreadRow(page)
    const entryId = await entryIdOf(row)
    const mutationsBefore = await mutationCount(mock)

    // 56px slowly: past the flick minimum but under the commit distance, so nothing happens.
    const release = await swipeRow(page, row, -56, { release: false, steps: 8, stepMs: 40 })
    await expect(row).toHaveAttribute("data-swipe-action", "none")
    await expect(row.locator(".entry-swipe-indicator")).not.toHaveClass(
      /entry-swipe-indicator-armed/,
    )
    await release()
    await expect(row).not.toHaveAttribute("data-swipe-action")
    await expect(row.locator(".entry-swipe-indicator")).toHaveCount(0)
    await page.waitForTimeout(300)
    expect(await mutationCount(mock)).toBe(mutationsBefore)
    await expect(page).toHaveURL(/\/all$/)

    // The same span as a flick commits.
    await swipeRow(page, row, -56, { steps: 3, stepMs: 0 })
    await expect.poll(() => isRead(mock, entryId)).toBe(true)
    await expect(page).toHaveURL(/\/all$/)
    expect(errors).toEqual([])
  })

  test("READ-GESTURE-5: vertical scrolling, the screen edges and mouse drags are never row swipes", async ({
    mock,
    openApp,
  }) => {
    await mock.inject(10)
    const { page, errors } = await openPhone(openApp)
    const row = swipeRows(page).nth(1)
    await expect(row).toBeVisible()
    const mutationsBefore = await mutationCount(mock)

    // A drag that starts in either 24px edge zone belongs to the system (back gesture, rail).
    // The list is virtualised: wait for the row on screen below the header, and take it.
    const rowOnScreen = () =>
      page.evaluate(() =>
        document
          .elementFromPoint(innerWidth / 2, 250)
          ?.closest(".article-entry-card-shell.entry-swipe-enabled")
          ?.getBoundingClientRect()
          .toJSON(),
      )
    await expect.poll(rowOnScreen).toBeTruthy()
    const edgeBox = await rowOnScreen()
    const y = edgeBox.y + edgeBox.height / 2
    // Both starts land on the row itself (its card spans 12px to width - 12px), inside the zone.
    for (const x of [18, PHONE.width - 18]) {
      expect(
        await page.evaluate(
          (point) =>
            Boolean(
              document
                .elementFromPoint(point.x, point.y)
                ?.closest(".article-entry-card-shell.entry-swipe-enabled"),
            ),
          { x, y },
        ),
      ).toBe(true)
    }
    const releaseLeftEdge = await touchDrag(page, {
      from: { x: 18, y },
      to: { x: 218, y },
      release: false,
    })
    // Give a would-be swipe a few frames to show before checking that none did.
    await page.waitForTimeout(150)
    await expect(page.locator("[data-swipe-action]")).toHaveCount(0)
    await releaseLeftEdge()
    const releaseRightEdge = await touchDrag(page, {
      from: { x: PHONE.width - 18, y },
      to: { x: PHONE.width - 218, y },
      release: false,
    })
    // Give a would-be swipe a few frames to show before checking that none did.
    await page.waitForTimeout(150)
    await expect(page.locator("[data-swipe-action]")).toHaveCount(0)
    await releaseRightEdge()

    // A mostly vertical drag over a row scrolls the list.
    const scrollArea = listScrollArea(page)
    const before = await scrollArea.evaluate((element) => element.scrollTop)
    const box = await row.boundingBox()
    await touchDrag(page, {
      from: { x: box.x + box.width / 2, y: box.y + box.height },
      to: { x: box.x + box.width / 2 - 30, y: box.y - 200 },
    })
    await expect
      .poll(() => scrollArea.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(before)
    await expect(page.locator("[data-swipe-action]")).toHaveCount(0)

    // A mouse drag across a row does nothing (the ⋯ menu is the pointer path).
    await page.mouse.move(edgeBox.x + edgeBox.width - 60, y)
    await page.mouse.down()
    await page.mouse.move(edgeBox.x + 60, y, { steps: 10 })
    await page.waitForTimeout(150)
    await expect(page.locator("[data-swipe-action]")).toHaveCount(0)
    await page.mouse.up()

    await page.waitForTimeout(300)
    expect(await mutationCount(mock)).toBe(mutationsBefore)
    expect(errors).toEqual([])
  })
})

test.describe("quick tour", () => {
  test.use({ appTour: true })

  test("READ-GESTURE-6: the tour shows once per device, steps through, and Settings reopens it", async ({
    openApp,
  }) => {
    const { page, errors } = await openPhone(openApp)
    await expect(cards(page).first()).toBeVisible()
    const dialog = page.getByRole("dialog", { name: "Swipe a story" })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute("aria-modal", "false")
    await expect(dialog).toContainText("Step 1 of 3")
    await expect(dialog).toContainText("left to mark it read or unread, or right to save it")
    await expect(dialog.getByRole("button", { name: "Next" })).toBeFocused()
    await settle(page)
    await shot(page, "tour-step-1-466-dark")

    // The list behind stays usable: the card has no backdrop.
    const listPoint = await cards(page).first().boundingBox()
    expect(
      await page.evaluate(
        ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("a.article-entry")),
        { x: listPoint.x + listPoint.width / 2, y: listPoint.y + listPoint.height / 2 },
      ),
    ).toBe(true)

    await dialog.getByRole("button", { name: "Next" }).click()
    await expect(page.getByRole("dialog", { name: "Hold for a summary" })).toContainText(
      "Step 2 of 3",
    )
    await page.getByRole("button", { name: "Back" }).click()
    await expect(page.getByRole("dialog", { name: "Swipe a story" })).toBeVisible()
    await page.getByRole("button", { name: "Next" }).click()
    await page.getByRole("button", { name: "Next" }).click()
    const last = page.getByRole("dialog", { name: "Make it yours" })
    await expect(last).toContainText("Step 3 of 3")
    await last.getByRole("button", { name: "Done" }).click()
    await expect(tour(page)).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem("app-tour-seen"))).toBe("1")

    // Once per device: a reload does not bring it back.
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    await page.waitForTimeout(400)
    await expect(tour(page)).toHaveCount(0)

    // Settings › Reading opens it again: Settings closes and the tour shows over the page, with
    // focus on it; Escape closes it and focus goes back to the page, not the void.
    const showAgain = async () => {
      const section = await openReadingSettings(page)
      await section.getByRole("button", { name: "Show the tour again" }).click()
      await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0)
      await expect(tour(page)).toBeVisible()
      await expect(tour(page).getByRole("button", { name: "Next" })).toBeFocused()
    }
    await showAgain()
    await expect(tour(page)).toContainText("Step 1 of 3")
    await page.keyboard.press("Escape")
    await expect(tour(page)).toHaveCount(0)
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true)

    // A tap outside closes it too.
    await showAgain()
    const outside = await cards(page).first().boundingBox()
    await page.touchscreen.tap(PHONE.width / 2, outside.y - 40)
    await expect(tour(page)).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("READ-GESTURE-7: the tour never blocks reading and never opens by itself with a mouse", async ({
    openApp,
  }) => {
    const { page, errors } = await openPhone(openApp, { settings: { swipeLeftAction: "later" } })
    await expect(tour(page)).toBeVisible()
    // The swipe step follows the swapped sides.
    await expect(tour(page)).toContainText("left to save it, or right to mark it read or unread")
    // Tapping a story opens it at once; the tour gives way and counts as seen.
    await cards(page).first().tap()
    await expect(page).toHaveURL(/\/entry\/\d+$/)
    await expect(tour(page)).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem("app-tour-seen"))).toBe("1")

    const desktop = await openApp({ path: "/all", width: 1280, height: 900 })
    await expect(cards(desktop.page).first()).toBeVisible()
    await desktop.page.waitForTimeout(400)
    await expect(tour(desktop.page)).toHaveCount(0)
    expect(errors).toEqual([])
    expect(desktop.errors).toEqual([])
  })
})

const deskGeometry = (page) =>
  page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON()
    const buttons = [
      ...document.querySelectorAll('[data-testid="morning-deck"] [role="group"] button'),
    ].map((button) => button.getBoundingClientRect().toJSON())
    return {
      buttons,
      deck: rect('[data-testid="morning-deck"]'),
      top: rect(".morning-desk-top"),
      card: rect('[data-testid="magazine-page"]'),
    }
  })

test("READ-GESTURE-8: the half-folded Duo can hold the buttons on the top half and the stories below", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { context, page, errors } = await openApp({
    path: "",
    ...DUO_INNER,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark" },
  })

  // The choice is made in Settings › Reading; the default keeps the buttons below.
  const section = await openReadingSettings(page)
  const group = section.getByRole("radiogroup", { name: "Half-folded screen" })
  await expect(group.getByRole("radio", { name: "Buttons below" })).toBeChecked()
  await settle(page)
  await section.screenshot({ path: `${SHOTS}/settings-gestures-951-dark.png` })
  await group.getByText("Buttons above", { exact: true }).click()
  await expect(group.getByRole("radio", { name: "Buttons above" })).toBeChecked()
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("settings")).deskControlsPosition),
  ).toBe("top")

  // Laptop posture: 951×326 above a 16px hinge, 951×327 below.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 951,
    height: 669,
    deviceScaleFactor: 2,
    mobile: true,
    displayFeature: { orientation: "horizontal", offset: 326, maskLength: 16 },
  })
  await keepSetting(context, { deskControlsPosition: "top" })
  await page.goto("/catch-up")
  const desk = page.locator(".morning-edition--desk")
  await expect(desk).toHaveAttribute("data-desk", "fold")
  await expect(desk).toHaveAttribute("data-controls", "top")
  await expect(page.getByTestId("magazine-lead").first()).toBeVisible()

  const geometry = await deskGeometry(page)
  expect(geometry.deck.top).toBeGreaterThanOrEqual(-0.5)
  expect(geometry.deck.bottom).toBeLessThanOrEqual(326.5)
  expect(geometry.top.top).toBeGreaterThanOrEqual(341.5)
  expect(geometry.card.top).toBeGreaterThanOrEqual(341.5)
  expect(geometry.card.bottom).toBeLessThanOrEqual(669.5)
  for (const button of geometry.buttons) {
    expect(button.top).toBeGreaterThanOrEqual(0)
    expect(button.bottom).toBeLessThanOrEqual(326.5)
    expect(button.height).toBeGreaterThanOrEqual(120)
  }
  const interactiveInHinge = await page.evaluate(() => {
    const found = []
    for (let y = 327; y < 342; y += 2) {
      for (let x = 2; x < innerWidth; x += 24) {
        const hit = document
          .elementFromPoint(x, y)
          ?.closest("a, button, input, select, textarea, [tabindex], [role='button']")
        if (hit) {
          found.push(`${x},${y}:${hit.tagName}`)
        }
      }
    }
    return found
  })
  expect(interactiveInHinge).toEqual([])
  await settle(page)
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
  mkdirSync(SHOTS, { recursive: true })
  writeFileSync(`${SHOTS}/duo-swap-fold-951x669-dark.png`, Buffer.from(data, "base64"))

  // The undo toast then lands below the hinge, over the stories, clear of the buttons.
  await page
    .getByRole("group", { name: "Page actions" })
    .getByRole("button", { name: "Next page", exact: true })
    .click()
  const toastBox = await page.getByTestId("morning-undo-toast").boundingBox()
  expect(toastBox.y).toBeGreaterThanOrEqual(341.5)
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(669)

  expect(errors).toEqual([])
})

test("READ-GESTURE-9: the Reading settings show the gesture rows, and scroll-off is still there", async ({
  openApp,
}) => {
  const { page, errors } = await openPhone(openApp)
  await expect(cards(page).first()).toBeVisible()
  const section = await openReadingSettings(page)
  await expect(section.locator(".setting-row")).toHaveCount(3)
  for (const name of ["Swipe a story left to", "Half-folded screen"]) {
    const group = section.getByRole("radiogroup", { name })
    await expect(group).toBeVisible()
    // Two pill segments that fit the row.
    await expect(group.getByRole("radio")).toHaveCount(2)
    const groupBox = await group.boundingBox()
    const sectionBox = await section.boundingBox()
    expect(groupBox.x + groupBox.width).toBeLessThanOrEqual(sectionBox.x + sectionBox.width + 0.5)
  }
  await expect(section.getByRole("button", { name: "Show the tour again" })).toBeVisible()
  await settle(page)
  await section.screenshot({ path: `${SHOTS}/settings-gestures-466-dark.png` })

  const panel = page.locator('[data-settings-panel-key="reading"]')
  await expect(panel.getByRole("switch", { name: /scrolled off screen/ })).toHaveCount(1)
  expect(errors).toEqual([])
})
