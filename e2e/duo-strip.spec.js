import { expect, test } from "./support/fixtures.js"

/*
 * DUO-STRIP — the open iPhone Duo held flat keeps its clock and battery in a strip at one side of
 * the screen (84px at the right, measured on iOS 27.3), which the page gets as a safe-area inset.
 * Every screen may paint under the strip, but puts no text and nothing to touch there.
 */

const DUO_OPEN = { width: 951, height: 669 }
const STRIP = 84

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

/** Texts and controls on screen that reach into the strip. */
const inStrip = (page, side) =>
  page.evaluate(
    ([strip, at]) => {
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
          (at === "right"
            ? right > innerWidth - strip + 1 && left < innerWidth
            : left < strip - 1 && right > 0)
        )
      }
      const found = []
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const isShown = (element) =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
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
      for (const element of document.querySelectorAll("button, input, select, [role='button']")) {
        if (isShown(element) && reaches(element.getBoundingClientRect(), element)) {
          found.push(`<${element.tagName} ${element.className}>`)
        }
      }
      return found
    },
    [STRIP, side],
  )

for (const [name, path, ready] of [
  ["home", "/", ".home-page, main h1"],
  ["feed", "/feed/21", ".feedmag-column + .feedmag-column a.article-entry"],
  ["today", "/today", ".entry-list a.article-entry"],
  ["sources", "/sources", "main h1"],
  ["discover", "/discover", "main h1"],
  ["catch-up", "/catch-up", ".mag-stage--right .mag-page"],
  ["settings", "/settings", ".settings-modal [role='tabpanel']"],
]) {
  test(`DUO-STRIP-${name}: nothing to read or touch under the clock's strip`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { context, page } = await openApp({
      path: null,
      ...DUO_OPEN,
      touch: true,
      settings: { markReadBy: "manually", themeMode: "dark" },
    })
    await withFold(context)
    const cdp = await context.newCDPSession(page)
    const setInsets = (insets) => cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
    await setInsets({ right: STRIP, bottom: 21 })
    await page.goto(path)
    await expect(page.locator(ready).first()).toBeVisible()
    await expect.poll(() => inStrip(page, "right")).toEqual([])
    // Turned the other way round, the strip is at the left.
    await setInsets({ left: STRIP, bottom: 21 })
    await expect.poll(() => inStrip(page, "left")).toEqual([])
  })
}
