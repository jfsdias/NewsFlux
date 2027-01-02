import { expect, test } from "./support/fixtures.js"

/*
 * DUO-STRIP — the open iPhone Duo held flat keeps its clock and battery in a strip at one side of
 * the screen (84px at the right, measured on iOS 27.3), which the page gets as a safe-area inset.
 * Every screen may paint under the strip, but puts no text and nothing to touch there, and keeps
 * the crease clear. iOS keeps the strip at the right however the phone is turned; the left is
 * checked too, for a phone that does not.
 */

const DUO_OPEN = { width: 951, height: 669 }
const DUO_CLOSED = { width: 466, height: 678 }
const STRIP = 84
const CREASE = [467, 483]

const withFold = (context) =>
  context.addInitScript(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
    const segment = (x, width) => ({
      bottom: 669,
      height: 669,
      left: x,
      right: x + width,
      top: 0,
      width,
      x,
      y: 0,
    })
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [segment(0, 475), segment(475, 476)] },
    })
  })

/** Texts and controls on screen, inside `root`, that reach into the band of the window. */
const inBand = (page, [from, to], root) =>
  page.evaluate(
    ([start, end, selector]) => {
      // What a scrolling row or a card cuts off is not on the screen.
      const reaches = (rect, element) => {
        let { bottom, left, right, top } = rect
        for (let box = element; box && box !== document.body; box = box.parentElement) {
          if (getComputedStyle(box).overflowX !== "visible") {
            const clip = box.getBoundingClientRect()
            bottom = Math.min(bottom, clip.bottom)
            left = Math.max(left, clip.left)
            right = Math.min(right, clip.right)
            top = Math.max(top, clip.top)
          }
        }
        return (
          right > left &&
          bottom > Math.max(0, top) &&
          top < innerHeight &&
          left < end - 1 &&
          right > start + 1
        )
      }
      const found = []
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const isShown = (element) =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      for (const base of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement
          if (
            !node.data.trim() ||
            !isShown(parent) ||
            parent.closest(".a11y-visually-hidden, script, style")
          ) {
            continue
          }
          const range = document.createRange()
          range.selectNodeContents(node)
          if ([...range.getClientRects()].some((rect) => reaches(rect, parent))) {
            found.push(node.data.trim().slice(0, 40))
          }
        }
        for (const element of base.querySelectorAll(
          "a[href], button, input, select, [role='button']",
        )) {
          if (isShown(element) && reaches(element.getBoundingClientRect(), element)) {
            found.push(`<${element.tagName} ${element.className}>`)
          }
        }
      }
      return found
    },
    [from, to, root],
  )

/** The Duo with its strip, open unless said otherwise. */
const openWithStrip = async (
  { mock, openApp },
  { closed = false, dataset = "lists", path, ...options },
) => {
  await mock.dataset(dataset)
  const { context, page } = await openApp({
    path: null,
    ...(closed ? DUO_CLOSED : DUO_OPEN),
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark" },
    ...options,
  })
  if (!closed) {
    await withFold(context)
  }
  const cdp = await context.newCDPSession(page)
  const putStrip = (side) =>
    cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { [side]: STRIP, bottom: 34 } })
  await putStrip("right")
  await page.goto(path)
  return { page, path, putStrip }
}

const expectClear = async ({ page, path, putStrip }, { ready, root = "body" } = {}) => {
  const { width } = DUO_OPEN
  for (const [side, strip] of [
    ["right", [width - STRIP, width]],
    ["left", [0, STRIP]],
  ]) {
    await putStrip(side)
    if (ready) {
      await page.goto(path)
      await expect(page.locator(ready).first()).toBeVisible()
    }
    await expect.poll(() => inBand(page, strip, root), `under the strip at the ${side}`).toEqual([])
    await expect
      .poll(() => inBand(page, CREASE, root), `on the crease, strip at the ${side}`)
      .toEqual([])
  }
}

for (const [name, path, ready] of [
  ["home", "/", ".home-page, main h1"],
  ["feed", "/feed/21", ".feedmag-column + .feedmag-column a.article-entry"],
  ["today", "/today", ".entry-list a.article-entry"],
  ["sources", "/sources", "main h1"],
  ["discover", "/discover", "main h1"],
  ["catch-up", "/catch-up", ".mag-stage--right .mag-page"],
  ["settings", "/settings", ".settings-modal [data-settings-panel-key]"],
]) {
  test(`DUO-STRIP-${name}: nothing to read or touch under the clock's strip`, async ({
    mock,
    openApp,
  }) => {
    const app = await openWithStrip({ mock, openApp }, { path })
    await expectClear(app, { ready })
  })
}

const SHEET = ".arco-modal:visible"

test("DUO-STRIP-sheet-summary: the summary of a story of the left page keeps clear", async ({
  mock,
  openApp,
}) => {
  const app = await openWithStrip(
    { mock, openApp },
    { dataset: "morning", path: "/catch-up", provisionedApiKey: true },
  )
  for (const [index, side] of ["left", "right"].entries()) {
    await app.putStrip("right")
    const mag = app.page.getByTestId("magazine-page").nth(index)
    await mag
      .getByRole("button", { name: /summarize/i })
      .first()
      .tap()
    const sheet = app.page.locator(`.summary-sheet-wrap ${SHEET}`)
    await expect(sheet, side).toBeVisible()
    await expectClear(app, { root: ".summary-sheet-wrap" })
    await app.page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
  }
})

for (const [name, button] of [
  ["text", '[data-action="text"]'],
  ["more", 'button[aria-label="More actions"]'],
]) {
  test(`DUO-STRIP-sheet-${name}: the reader's sheet keeps clear`, async ({ mock, openApp }) => {
    const app = await openWithStrip({ mock, openApp }, { path: "/all" })
    await app.page.locator(".entry-list a.article-entry").first().tap()
    await app.page.getByTestId("reader-rail").locator(button).tap()
    await expect(app.page.locator(`.reader-sheet-wrap ${SHEET}`)).toBeVisible()
    await expectClear(app, { root: ".reader-sheet-wrap" })
  })
}

test("DUO-STRIP-message: a passing message keeps clear, open and closed", async ({
  mock,
  openApp,
}) => {
  for (const [state, width, start] of [
    ["closed", DUO_CLOSED.width, 0],
    // Open, a message belongs to the right page: across the two it would be cut by the crease.
    ["open", DUO_OPEN.width, CREASE[1]],
  ]) {
    const { page, putStrip } = await openWithStrip(
      { mock, openApp },
      { closed: state === "closed", path: "/settings", provisionedApiKey: true },
    )
    // No answer at all: the longest message there is, and it says so at once.
    await page.route("**/api/reading-signals/healthz", (route) => route.abort())
    await page.locator('[data-settings-tab-key="offline-data"]').tap()
    const toggle = page.getByRole("switch", { name: "Learn from my reading" })
    for (const side of ["right", "left"]) {
      await putStrip(side)
      await toggle.tap()
      const message = page.locator(".arco-message").filter({ hasText: "did not answer" })
      await expect(message).toBeVisible()
      const box = await message.boundingBox()
      const label = `${state}, strip at the ${side}`
      expect(box.x, label).toBeGreaterThanOrEqual(Math.max(start, side === "left" ? STRIP : 0))
      expect(box.x + box.width, label).toBeLessThanOrEqual(width - (side === "right" ? STRIP : 0))
      await expect(message).toHaveCount(0)
    }
  }
})

test.describe("first steps", () => {
  test.use({ appTour: true, readerCoach: true })

  test("DUO-STRIP-first-steps: the tour's card and the reader's first hint keep clear", async ({
    mock,
    openApp,
  }) => {
    const app = await openWithStrip({ mock, openApp }, { path: "/all" })
    await expect(app.page.locator(".app-tour")).toBeVisible()
    await expectClear(app, { root: ".app-tour" })
    await app.page.evaluate(() => localStorage.setItem("app-tour-seen", "1"))
    await app.page.reload()
    await app.page.locator(".entry-list a.article-entry").first().tap()
    await expect(app.page.locator(".reader-coach")).toBeVisible()
    await expectClear(app, { root: ".reader-coach-wrap" })
  })
})
