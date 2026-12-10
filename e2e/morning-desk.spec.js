import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * MORNING-DESK — Morning Edition desk (laptop) mode (docs/design/morning-edition.md, stage 2). The
 * top half shows the story, the bottom half is a control deck of the same four actions, bigger.
 * A real horizontal fold lays out on its segments (emulated here through Chromium's device-metrics
 * display feature); without one, a remembered "Desk mode" toggle splits landscape windows ≥ 600.
 * Same invented overnight queue as MORNING (501 … 506, oldest first).
 */

const INNER_LANDSCAPE = { width: 951, height: 669 }
const OUTER_LANDSCAPE = { width: 678, height: 466 }
const ACTIONS = ["Skip", "Later", "Open", "Summarize"]
const HINTS = ["swipe ←", "swipe →", "tap", "hold"]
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
    path: "/morning",
    ...viewport,
    touch: true,
    settings: { markReadBy: "manually", ...settings },
  })
}

const story = (page) => page.getByTestId("morning-story")
const deck = (page) => page.getByTestId("morning-deck")
const deskToggle = (page) => page.getByRole("button", { name: "Desk mode" })
const actions = (page) => page.getByRole("group", { name: "Story actions" })
const action = (page, name) => actions(page).getByRole("button", { name, exact: true })
const starredIds = async (mock) => {
  const state = await mock.state()
  return state.starred
}
const expectStory = async (page, id) => {
  await expect(story(page)).toHaveAttribute("data-entry-id", String(id))
}

const deskGeometry = (page) =>
  page.evaluate(() => {
    const deckNode = document.querySelector('[data-testid="morning-deck"]')
    const buttons = [...deckNode.querySelectorAll('[role="group"] button')].map((button) => ({
      name: button.querySelector(".morning-deck-label")?.textContent.trim(),
      hint: button.querySelector(".morning-deck-hint")?.textContent.trim(),
      iconSize: button.querySelector("svg")?.getBoundingClientRect().height ?? 0,
      ...button.getBoundingClientRect().toJSON(),
    }))
    const railPoint = document.elementFromPoint(40, innerHeight / 2)
    return {
      viewport: { width: innerWidth, height: innerHeight },
      card: document
        .querySelector('[data-testid="morning-story"]')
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
    test(`MORNING-DESK-1-${width}-${theme}: the toggle splits the screen into the story and a deck of four big actions`, async ({
      mock,
      openApp,
    }) => {
      const { page, errors } = await openMorning(openApp, mock, viewport, { themeMode: theme })
      await expectStory(page, 501)
      await expect(deck(page)).toHaveCount(0)
      await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "false")

      await deskToggle(page).click()
      await expect(deck(page)).toBeVisible()
      await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")
      await expectStory(page, 501)
      // Open is the primary action: it takes focus when the deck appears.
      await expect(action(page, "Open")).toBeFocused()
      await expect(deck(page).getByTestId("morning-progress")).toHaveText("1 of 6")
      await expect(deck(page)).toContainText("All")
      await expect(deck(page)).toContainText("Summary · NewsFlux")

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
      const open = geometry.buttons.find(({ name }) => name === "Open")
      for (const other of geometry.buttons.filter(({ name }) => name !== "Open")) {
        expect(open.width, `Open is wider than ${other.name}`).toBeGreaterThan(other.width + 8)
      }
      // About 45 / 55: the story above, the deck below, the card wholly in the top half.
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
      await action(page, "Skip").click()
      await expectStory(page, 502)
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
      await expectStory(page, 501)

      if (SCREENSHOTS) {
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(document.getAnimations().map((animation) => animation.finished))
        })
        await page.screenshot({ path: `test-results/morning-edition/desk-${width}-${theme}.png` })
      }
      expect(errors).toEqual([])
    })
  }
}

test("MORNING-DESK-2: deck decisions, keys and undo act exactly as the action bar does", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()

  await action(page, "Skip").click()
  await expectStory(page, 502)
  const toast = page.getByTestId("morning-undo-toast")
  await expect(toast).toContainText("Skipped")
  // The toast floats just above the deck, never over the buttons.
  const [toastBox, deckBox] = await Promise.all([toast.boundingBox(), deck(page).boundingBox()])
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(deckBox.y)
  await toast.getByRole("button", { name: "Undo" }).click()
  await expectStory(page, 501)

  await action(page, "Later").click()
  await expectStory(page, 502)
  await expect.poll(() => starredIds(mock)).toContain(501)
  await expect(deck(page).getByTestId("morning-progress")).toHaveText("2 of 6")

  // The same accelerators: ← skips, Z undoes.
  await page.keyboard.press("ArrowLeft")
  await expectStory(page, 503)
  await page.keyboard.press("z")
  await expectStory(page, 502)

  // Keyboard focus shows a ring on deck buttons.
  await action(page, "Later").focus()
  await page.keyboard.press("Tab")
  await expect(action(page, "Open")).toBeFocused()
  const ring = await action(page, "Open").evaluate((node) => {
    const style = getComputedStyle(node)
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) }
  })
  expect(ring.style).not.toBe("none")
  expect(ring.width).toBeGreaterThanOrEqual(2)

  // Open goes to the reader; the deck yields to it.
  await page.keyboard.press("o")
  await expect(page).toHaveURL(/\/morning\/entry\/502$/)
  await expect(page.locator(".article-title, .article-header h1").first()).toContainText(
    "A bakery that opens at four",
  )
  await expect(deck(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test("MORNING-DESK-3: desk mode is remembered across reloads, on and off", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()

  await page.reload()
  await expectStory(page, 501)
  await expect(deck(page)).toBeVisible()
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")

  await deskToggle(page).click()
  await expect(deck(page)).toHaveCount(0)
  await expect(deskToggle(page)).toBeFocused()
  await page.reload()
  await expectStory(page, 501)
  await expect(actions(page)).toBeVisible()
  await expect(deck(page)).toHaveCount(0)
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "false")
})

test("MORNING-DESK-4: portrait has no desk mode; rotating leaves it and coming back restores it", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  await deskToggle(page).click()
  await expect(deck(page)).toBeVisible()

  for (const portrait of [
    { width: 669, height: 951 },
    { width: 466, height: 678 },
  ]) {
    await page.setViewportSize(portrait)
    await expect(deck(page)).toHaveCount(0)
    await expect(deskToggle(page)).toHaveCount(0)
    await expectStory(page, 501)
    await expect(action(page, "Skip")).toBeVisible()
  }

  await page.setViewportSize(OUTER_LANDSCAPE)
  await expect(deck(page)).toBeVisible()
  await expect(deskToggle(page)).toHaveAttribute("aria-pressed", "true")
  await expectStory(page, 501)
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
    settings: { markReadBy: "manually" },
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
  await page.goto("/morning")
  await expectStory(page, 501)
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

  // The undo toast lands in the top segment, clear of the hinge.
  await action(page, "Skip").click()
  await expectStory(page, 502)
  const toastBox = await page.getByTestId("morning-undo-toast").boundingBox()
  expect(toastBox.y).toBeGreaterThanOrEqual(0)
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(326)
  expect(errors).toEqual([])
})
