import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

/**
 * NF-R4: Reader chrome (top bar, "Aa" sheet, "more" menu, end-of-article navigation) at the phone
 * (390x844) and Fold-open (884x1104) viewports, in the light and dark themes. On the phone the
 * thumb bar reads Back, Previous, Next, Star, More and "Aa" is the first row of the More sheet.
 */
const VIEWPORTS = [
  { width: 390, height: 844, phone: true },
  { width: 884, height: 1104, phone: false },
]

const box = async (locator) => {
  const bounds = await locator.boundingBox()
  expect(bounds, "the control must be rendered").not.toBeNull()
  return bounds
}

const heightOf = async (locator) => {
  const { height } = await box(locator)
  return height
}

const scrollReader = (page, top) =>
  page.evaluate((value) => {
    const scroller =
      document.querySelector(".article-content .simplebar-content-wrapper") ??
      document.querySelector(".article-content .adaptive-scroll-area-native")
    scroller.scrollTop = typeof value === "number" ? value : scroller.scrollHeight
    return scroller.scrollTop
  }, top)

for (const { width, height, phone } of VIEWPORTS) {
  for (const theme of ["light", "dark"]) {
    test(`NF-R4-${width}-${theme}: reader top bar, Aa sheet, more menu and end-of-article navigation`, async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({
        path: "/all/entry/3",
        width,
        height,
        touch: true,
        settings: { themeMode: theme, markReadBy: "manually", immersiveReader: false },
      })
      await page.emulateMedia({ colorScheme: theme })
      const bar = page.locator(".action-buttons")
      const close = page.getByRole("button", { name: "Back to list" }).first()
      const star = page.getByRole("button", { name: /^(Star|Unstar)$/ })
      const aa = page.getByRole("button", { name: "Text and reading options" })
      const more = page.getByRole("button", { name: "More actions", exact: true })
      const moreSheet = page.getByRole("dialog", { name: "More", exact: true })
      await expect(close).toBeVisible()

      await test.step("top bar: back, star, Aa and more are present with 44px targets", async () => {
        const controls = phone ? [close, star, more] : [close, star, aa, more]
        for (const control of controls) {
          const bounds = await box(control)
          expect(bounds.width).toBeGreaterThanOrEqual(43.5)
          expect(bounds.height).toBeGreaterThanOrEqual(43.5)
        }
        const [closeBox, starBox, aaBox, moreBox] = await Promise.all(
          [close, star, phone ? more : aa, more].map((control) => box(control)),
        )
        if (phone) {
          // Compact: only Back stays in the top row (12px from the edge); Star and More live in the
          // bottom bar, and Aa is not a bar button any more.
          expect(closeBox.y).toBeLessThan(height / 4)
          expect(closeBox.x).toBeGreaterThanOrEqual(11.5)
          for (const control of [starBox, aaBox, moreBox]) {
            expect(control.y).toBeGreaterThan(height / 2)
          }
          await expect(aa).toHaveCount(0)
          const order = await page
            .getByTestId("reader-action-bar")
            .locator("button")
            .evaluateAll((buttons) => buttons.map((button) => button.dataset.action))
          expect(order).toEqual(["back", "previous", "next", "star", "more"])
        } else {
          expect(closeBox.x).toBeLessThan(starBox.x)
          expect(starBox.x).toBeLessThan(aaBox.x)
          expect(aaBox.x).toBeLessThan(moreBox.x)
        }
        // The stray sidebar icon is gone. prev/next are single controls: top bar on wide, bottom bar on compact.
        await expect(page.locator(".reader-sidebar-trigger")).toHaveCount(0)
        await expect(page.getByRole("button", { name: "Next article" })).toHaveCount(1)
        await expect(page.getByRole("button", { name: "Previous article" })).toHaveCount(1)
        await expect(page.getByTestId("reader-action-bar")).toHaveCount(phone ? 1 : 0)
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
        const title = await page.locator(".article-title").evaluate((element) => {
          const style = getComputedStyle(element)
          return { align: style.textAlign, size: style.fontSize, weight: style.fontWeight }
        })
        if (phone) {
          expect(title).toEqual({ align: "start", size: "28px", weight: "700" })
        }
      })

      await test.step("Aa sheet opens, toggles Optimized reading, closes with ESC and returns focus", async () => {
        // On the phone "Aa" is the first row of the More sheet; focus returns to More.
        const openText = async () => {
          if (phone) {
            await more.click()
            await moreSheet.getByRole("button", { name: "Text and reading options" }).click()
          } else {
            await aa.click()
          }
        }
        const textTrigger = phone ? more : aa
        await openText()
        const sheet = page.getByRole("dialog", { name: "Text" })
        await expect(sheet).toBeVisible()
        const optimized = sheet.getByRole("switch", { name: "Optimized reading" })
        await expect(optimized).toHaveAttribute("aria-checked", "false")
        expect(await heightOf(optimized)).toBeGreaterThanOrEqual(43.5)
        for (const name of ["Smaller text", "Larger text", "Narrow", "Wide", "Close"]) {
          const control = sheet.getByRole("button", { name, exact: true })
          expect(await heightOf(control)).toBeGreaterThanOrEqual(43.5)
        }
        const sheetBox = await box(sheet)
        if (phone) {
          expect(sheetBox.width).toBeGreaterThan(width - 2)
          expect(Math.round(sheetBox.y + sheetBox.height)).toBeGreaterThanOrEqual(height - 1)
        } else {
          expect(sheetBox.width).toBeLessThanOrEqual(521)
          expect(Math.abs(sheetBox.x + sheetBox.width / 2 - width / 2)).toBeLessThan(2)
        }

        await optimized.click()
        await expect(optimized).toHaveAttribute("aria-checked", "true")
        await expect(page.locator(".article-body")).toHaveAttribute(
          "data-optimized-reading",
          "true",
        )
        await sheet.getByRole("button", { name: "Serif", exact: true }).click()
        await expect(sheet.getByRole("button", { name: "Serif", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        )

        await page.keyboard.press("Escape")
        await expect(sheet).toBeHidden()
        await expect(textTrigger).toBeFocused()

        await openText()
        await expect(sheet).toBeVisible()
        await expect(optimized).toHaveAttribute("aria-checked", "true")
        await optimized.click()
        await expect(page.locator(".article-body")).not.toHaveAttribute(
          "data-optimized-reading",
          "true",
        )
        await sheet.getByRole("button", { name: "Close", exact: true }).click()
        await expect(sheet).toBeHidden()
        await expect(textTrigger).toBeFocused()
      })

      await test.step("more menu lists the article actions", async () => {
        await more.click()
        if (phone) {
          const sheet = page.getByRole("dialog", { name: "More", exact: true })
          await expect(sheet).toBeVisible()
          for (const name of [/Mark as (un)?read/, "Open source link in new tab", "Copy link"]) {
            const item = sheet.getByRole("button", { name })
            await expect(item).toBeVisible()
            expect(await heightOf(item)).toBeGreaterThanOrEqual(43.5)
          }
          await page.keyboard.press("Escape")
          await expect(sheet).toBeHidden()
        } else {
          await expect(page.getByRole("menuitem", { name: /Mark as (un)?read/ })).toBeVisible()
          await expect(
            page.getByRole("menuitem", { name: "Open source link in new tab" }),
          ).toBeVisible()
          await expect(page.getByRole("menuitem", { name: /WallHop/ })).toHaveCount(0)
          const items = page.getByRole("menuitem")
          for (let index = 0; index < (await items.count()); index += 1) {
            // The popup scales in; poll until it settles.
            await expect.poll(() => heightOf(items.nth(index))).toBeGreaterThanOrEqual(43.5)
          }
          await page.keyboard.press("Escape")
          await expect(page.getByRole("menuitem").first()).toBeHidden()
        }
      })

      await test.step(
        phone
          ? "the bar hides on scroll down and returns on scroll up"
          : "without a thumb bar the top bar stays visible while scrolling",
        async () => {
          // Focus inside the bar keeps it visible by design, so release it first.
          await page.evaluate(() => document.activeElement?.blur())
          await expect(bar).not.toHaveClass(/chrome-hidden/)
          await scrollReader(page, 900)
          await page.mouse.move(width / 2, height / 2)
          await page.mouse.wheel(0, 400)
          // Without a thumb bar, Back to list is the only way out: the top bar must never hide.
          await (phone
            ? expect(bar).toHaveClass(/chrome-hidden/)
            : expect(bar).not.toHaveClass(/chrome-hidden/))
          await page.mouse.wheel(0, -300)
          await expect(bar).not.toHaveClass(/chrome-hidden/)
        },
      )

      await test.step("end of article: original link and Next/Previous blocks", async () => {
        await scrollReader(page)
        const next = page.getByTestId("article-end-next")
        const previous = page.getByTestId("article-end-previous")
        await expect(next).toBeVisible()
        await expect(previous).toBeVisible()
        await expect(page.getByRole("link", { name: "Open original" })).toHaveAttribute(
          "href",
          /example\.invalid/,
        )
        await expect(next.locator(".article-end__title")).not.toBeEmpty()
        const [nextBox, previousBox] = await Promise.all([box(next), box(previous)])
        expect(nextBox.height).toBeGreaterThanOrEqual(87)
        if (phone) {
          expect(nextBox.y).toBeLessThan(previousBox.y)
          expect(Math.abs(nextBox.x - previousBox.x)).toBeLessThan(2)
        } else {
          expect(previousBox.x).toBeLessThan(nextBox.x)
          expect(Math.abs(nextBox.y - previousBox.y)).toBeLessThan(2)
        }
        const before = new URL(page.url()).pathname
        await next.click()
        await expect.poll(() => new URL(page.url()).pathname).not.toBe(before)
        await expect(page).toHaveURL(/\/all\/entry\/\d+$/)
      })

      expect(errors).toEqual([])
    })
  }
}
