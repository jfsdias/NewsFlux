import { writeFileSync } from "node:fs"
import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * MORNING-DESK — Catch up desk (laptop) mode (docs/design/morning-edition.md). The top half shows
 * the magazine page as one band, the bottom half is a deck of big page keys: Previous page, Next
 * page (the primary; it marks the page read like a turn), Undo and Summarize (the lead). A real
 * horizontal fold lays out on its segments (emulated through Chromium's device-metrics display
 * feature); without one, a remembered "Desk mode" toggle splits landscape windows ≥ 600.
 * Same invented account as MAGAZINE (22 unread in three folders).
 */

const INNER_LANDSCAPE = { width: 951, height: 669 }
const OUTER_LANDSCAPE = { width: 678, height: 466 }
const ACTIONS = ["Previous page", "Next page", "Undo", "Summarize"]
const HINTS = ["K", "J", "Z", "S"]
// Deck buttons: the spec's 200×150 on the inner screen. On the outer screen (678×466, 256px for
// the deck) four 200px buttons cannot fit; 140×120 keeps each one over three thumb widths wide and
// well above the 44px touch minimum, with the toast row and progress line still visible.
const DECK_MINIMUM = {
  951: { width: 200, height: 150 },
  678: { width: 140, height: 120 },
}
const SCREENSHOTS = process.env.MORNING_SCREENSHOTS === "1"

const openMorning = async (openApp, mock, viewport, settings = {}) => {
  await mock.dataset("morning")
  return openApp({
    path: "/catch-up",
    ...viewport,
    touch: true,
    settings: { markReadBy: "manually", ...settings },
  })
}

const magazinePage = (page) => page.getByTestId("magazine-page").first()
const lead = (page) => page.getByTestId("magazine-lead").first()
const deck = (page) => page.getByTestId("morning-deck")
const deskToggle = (page) => page.getByRole("button", { name: "Desk mode" })
const actions = (page) => page.getByRole("group", { name: "Page actions" })
const action = (page, name) => actions(page).getByRole("button", { name, exact: true })
const mutationsOf = async (mock, status) => {
  const mutations = await mock.mutations()
  return mutations.filter((mutation) => mutation.status === status)
}
const readMutations = (mock) => mutationsOf(mock, "read")
const unreadMutations = (mock) => mutationsOf(mock, "unread")
const countOf = async (mock, status) => {
  const mutations = await mutationsOf(mock, status)
  return mutations.length
}
// The ids of the first PUT with that status, sorted.
const idsOf = async (mock, status) => {
  const [first] = await mutationsOf(mock, status)
  return first.entryIds.toSorted((a, b) => a - b)
}
const expectPage = async (page, pattern) => {
  await expect(magazinePage(page)).toHaveAttribute("aria-label", pattern)
}
const expectLead = async (page, id) => {
  await expect(lead(page)).toHaveAttribute("data-entry-id", String(id))
}

const deskGeometry = (page) =>
  page.evaluate(() => {
    const deckNode = document.querySelector('[data-testid="morning-deck"]')
    const group = deckNode.querySelector('[role="group"][aria-label="Page actions"]')
    const buttons = [...group.querySelectorAll("button")].map((button) => ({
      name: button.querySelector(".morning-deck-label")?.textContent.trim(),
      hint: button.querySelector(".morning-deck-hint")?.textContent.trim(),
      iconSize: button.querySelector("svg")?.getBoundingClientRect().height ?? 0,
      ...button.getBoundingClientRect().toJSON(),
    }))
    const railPoint = document.elementFromPoint(40, innerHeight / 2)
    return {
      viewport: { width: innerWidth, height: innerHeight },
      card: document
        .querySelector('[data-testid="magazine-page"]')
        .getBoundingClientRect()
        .toJSON(),
      top: document.querySelector(".morning-desk-top").getBoundingClientRect().toJSON(),
      deck: deckNode.getBoundingClientRect().toJSON(),
      buttons,
      railCovered: Boolean(railPoint?.closest(".morning-edition")),
    }
  })

for (const [width, viewport] of [
  [951, INNER_LANDSCAPE],
  [678, OUTER_LANDSCAPE],
]) {
  for (const theme of ["light", "dark"]) {
    test(`MORNING-DESK-1-${width}-${theme}: the toggle splits the screen into the page and a deck of four big page keys`, async ({
      mock,
      openApp,
    }) => {
      const { page, errors } = await openMorning(openApp, mock, viewport, { themeMode: theme })
      await expectLead(page, 501)
      await expect(deck(page)).toHaveCount(0)
      await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "false")

      await deskToggle(page).click()
      await expect(deck(page)).toBeVisible()
      await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")
      await expectLead(page, 501)
      await expect(magazinePage(page)).toHaveAttribute("data-kind", "band")
      // Next page is the primary key: it takes focus when the deck appears.
      await expect(action(page, "Next page")).toBeFocused()
      // Nothing behind page 1, nothing to undo yet: those keys stay in place, disabled.
      await expect(action(page, "Previous page")).toBeDisabled()
      await expect(action(page, "Undo")).toBeDisabled()
      await expect(deck(page).getByTestId("magazine-indicator")).toHaveText(/^Cities · 1 \/ \d+$/)
      await expect(deck(page)).not.toContainText("Summary · NewsFlux")

      const geometry = await deskGeometry(page)
      const minimum = DECK_MINIMUM[width]
      expect(geometry.buttons.map(({ name }) => name)).toEqual(ACTIONS)
      expect(geometry.buttons.map(({ hint }) => hint)).toEqual(HINTS)
      for (const button of geometry.buttons) {
        expect(button.width, button.name).toBeGreaterThanOrEqual(minimum.width)
        expect(button.height, button.name).toBeGreaterThanOrEqual(minimum.height)
        expect(button.left, button.name).toBeGreaterThanOrEqual(0)
        expect(button.top, button.name).toBeGreaterThanOrEqual(0)
        expect(button.right, button.name).toBeLessThanOrEqual(geometry.viewport.width)
        expect(button.bottom, button.name).toBeLessThanOrEqual(geometry.viewport.height)
        expect(button.iconSize, button.name).toBeGreaterThanOrEqual(31)
        // Every action sits in the deck, under the story.
        expect(button.top, button.name).toBeGreaterThanOrEqual(geometry.deck.top)
      }
      const primary = geometry.buttons.find(({ name }) => name === "Next page")
      for (const other of geometry.buttons.filter(({ name }) => name !== "Next page")) {
        expect(primary.width, `Next page is wider than ${other.name}`).toBeGreaterThan(
          other.width + 8,
        )
      }
      // About 45 / 55: the page above, the deck below, the page wholly in the top half.
      expect(geometry.deck.top / geometry.viewport.height).toBeGreaterThanOrEqual(0.4)
      expect(geometry.deck.top / geometry.viewport.height).toBeLessThanOrEqual(0.5)
      expect(geometry.deck.bottom).toBeLessThanOrEqual(geometry.viewport.height + 0.5)
      expect(geometry.card.top).toBeGreaterThanOrEqual(0)
      expect(geometry.card.bottom).toBeLessThanOrEqual(geometry.deck.top)
      // Desk mode is the whole window: the rail is behind it.
      expect(geometry.railCovered).toBe(true)
      // No dead band: the buttons start right under the deck's top edge.
      const buttonsTop = Math.min(...geometry.buttons.map(({ top }) => top))
      expect(buttonsTop - geometry.deck.top).toBeLessThanOrEqual(48)
      for (const button of geometry.buttons) {
        expect(button.height, `${button.name} is a button, not a slab`).toBeLessThanOrEqual(220)
      }

      // The undo toast floats: showing it never moves a button.
      const { buttons: before } = await deskGeometry(page)
      await action(page, "Next page").click()
      await expectPage(page, /^Page 2 of \d+, Cities$/)
      const toast = page.getByTestId("morning-undo-toast")
      await expect(toast).toBeVisible()
      const after = await deskGeometry(page)
      for (const [index, button] of after.buttons.entries()) {
        for (const side of ["top", "left", "width", "height"]) {
          expect(
            Math.abs(button[side] - before[index][side]),
            `${button.name} ${side}`,
          ).toBeLessThanOrEqual(0.5)
        }
      }
      const toastBox = await toast.boundingBox()
      expect(toastBox.y).toBeGreaterThanOrEqual(0)
      expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(after.deck.top)
      await toast.getByRole("button", { name: "Undo" }).click()
      await expectPage(page, /^Page 1 of \d+, Cities$/)
      await expectLead(page, 501)

      if (SCREENSHOTS) {
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(document.getAnimations().map((animation) => animation.finished))
        })
        await page.screenshot({ path: `test-results/magazine/magazine-desk-${width}-${theme}.png` })
      }
      expect(errors).toEqual([])
    })
  }
}

test("MORNING-DESK-2: the deck turns, marks, undoes and summarizes exactly as the page does", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectLead(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()
  // Inner screen, band page: the lead and three secondaries. Science Desk's long headlines take
  // pages of their own (a page holds only whole cards), so there are eight pages.
  await expectPage(page, "Page 1 of 8, Cities")

  await action(page, "Next page").click()
  await expectPage(page, "Page 2 of 8, Cities")
  await expect.poll(() => countOf(mock, "read")).toBe(1)
  expect(await idsOf(mock, "read")).toEqual([501, 504, 508, 511])
  const toast = page.getByTestId("morning-undo-toast")
  await expect(toast).toContainText("4 marked read")
  // The toast sits just above the keys, never over them.
  const [toastBox, groupBox] = await Promise.all([toast.boundingBox(), actions(page).boundingBox()])
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(groupBox.y)
  await expect(action(page, "Undo")).toBeEnabled()
  await action(page, "Undo").click()
  await expectPage(page, "Page 1 of 8, Cities")
  await expect.poll(() => countOf(mock, "unread")).toBe(1)
  expect(await idsOf(mock, "unread")).toEqual([501, 504, 508, 511])
  await expect(action(page, "Undo")).toBeDisabled()

  // The same keys: →/J turns (and marks), ←/K goes back (and marks nothing), Z undoes the turn.
  await page.keyboard.press("ArrowRight")
  await expectPage(page, "Page 2 of 8, Cities")
  await page.keyboard.press("k")
  await expectPage(page, "Page 1 of 8, Cities")
  await page.keyboard.press("z")
  await expectPage(page, "Page 1 of 8, Cities")
  await expect.poll(() => countOf(mock, "unread")).toBe(2)
  // A back turn never marks: two forward turns, two read PUTs.
  await page.waitForTimeout(300)
  expect(await readMutations(mock)).toHaveLength(2)

  // Keyboard focus shows a ring on deck keys (the disabled Undo is skipped).
  await action(page, "Next page").focus()
  await page.keyboard.press("Tab")
  await expect(action(page, "Summarize")).toBeFocused()
  const ring = await action(page, "Summarize").evaluate((node) => {
    const style = getComputedStyle(node)
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) }
  })
  expect(ring.style).not.toBe("none")
  expect(ring.width).toBeGreaterThanOrEqual(2)

  // Summarize opens the lead's summary.
  await action(page, "Summarize").click()
  const sheet = page.getByRole("dialog", { name: "Summary" })
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText("Canal boats carry the early shift")
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()

  // A story opens in the reader; the deck yields to it.
  await lead(page).getByRole("link").click()
  await expect(page).toHaveURL(/\/catch-up\/entry\/501$/)
  await expect(page.locator(".article-title, .article-header h1").first()).toContainText(
    "Canal boats carry the early shift",
  )
  await expect(deck(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test("MORNING-DESK-3: desk mode is remembered across reloads, on and off", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectLead(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()

  await page.reload()
  await expectLead(page, 501)
  await expect(deck(page)).toBeVisible()
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")

  await deskToggle(page).click()
  await expect(deck(page)).toHaveCount(0)
  await expect(deskToggle(page)).toBeFocused()
  await page.reload()
  await expectLead(page, 501)
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeVisible()
  await expect(deck(page)).toHaveCount(0)
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "false")
})

test("MORNING-DESK-4: portrait has no desk mode; rotating leaves it and coming back restores it", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectLead(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()

  for (const portrait of [
    { width: 669, height: 951 },
    { width: 466, height: 678 },
  ]) {
    await page.setViewportSize(portrait)
    await expect(deck(page)).toHaveCount(0)
    await expect(deskToggle(page)).toHaveCount(0)
    await expectLead(page, 501)
    await expect(magazinePage(page)).toHaveAttribute("data-kind", "portrait")
    await expect(page.getByRole("button", { name: "Next page", exact: true })).toBeVisible()
  }

  await page.setViewportSize(OUTER_LANDSCAPE)
  await expect(deck(page)).toBeVisible()
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")
  await expectLead(page, 501)
  expect(errors).toEqual([])
})

test("MORNING-DESK-5: on a real horizontal fold the story and deck sit on the two segments, nothing in the hinge", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "",
    ...INNER_LANDSCAPE,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark" },
  })
  // Surface Duo laptop posture: 951×326 above a 16px hinge, 951×327 below.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 951,
    height: 669,
    deviceScaleFactor: 2,
    mobile: true,
    displayFeature: { orientation: "horizontal", offset: 326, maskLength: 16 },
  })
  await page.goto("/catch-up")
  await expectLead(page, 501)
  expect(await page.evaluate(() => globalThis.viewport.segments.length)).toBe(2)

  // No toggle needed (or offered): the fold decides.
  await expect(deck(page)).toBeVisible()
  await expect(deskToggle(page)).toHaveCount(0)
  await expect(page.locator(".morning-edition")).toHaveAttribute("data-desk", "fold")

  const geometry = await deskGeometry(page)
  expect(geometry.card.bottom).toBeLessThanOrEqual(326)
  expect(geometry.top.bottom).toBeLessThanOrEqual(326.5)
  expect(geometry.deck.top).toBeGreaterThanOrEqual(341.5)
  for (const button of geometry.buttons) {
    expect(button.top, button.name).toBeGreaterThanOrEqual(342)
    expect(button.bottom, button.name).toBeLessThanOrEqual(669)
    expect(button.width, button.name).toBeGreaterThanOrEqual(200)
    expect(button.height, button.name).toBeGreaterThanOrEqual(150)
  }
  // Nothing interactive in the hinge band.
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

  // No dead band under the hinge either.
  const buttonsTop = Math.min(...geometry.buttons.map(({ top }) => top))
  expect(buttonsTop - geometry.deck.top).toBeLessThanOrEqual(48)

  if (SCREENSHOTS) {
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(document.getAnimations().map((animation) => animation.finished))
    })
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
    writeFileSync("test-results/magazine/magazine-desk-fold-dark.png", Buffer.from(data, "base64"))
  }

  // The undo toast lands in the top segment, clear of the hinge.
  await action(page, "Next page").click()
  await expectPage(page, /^Page 2 of \d+, Cities$/)
  const toastBox = await page.getByTestId("morning-undo-toast").boundingBox()
  expect(toastBox.y).toBeGreaterThanOrEqual(0)
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(326)
  expect(errors).toEqual([])
})
