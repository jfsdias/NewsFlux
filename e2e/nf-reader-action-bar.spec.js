import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

/**
 * Reader bottom action bar on the compact window class (Duo closed 466x678): back, previous, next,
 * star and more within thumb reach, hidden on scroll down and back on scroll up. Text settings are
 * the first row of the More sheet. Wide layouts keep the top arrows and show no bottom bar.
 * "Copy link" lives in the more menu.
 */
const scrollReader = (page, top) =>
  page.evaluate((value) => {
    const scroller =
      document.querySelector(".article-content .simplebar-content-wrapper") ??
      document.querySelector(".article-content .adaptive-scroll-area-native")
    scroller.scrollTop = value
    return scroller.scrollTop
  }, top)

test("NF-READER-BAR-1: compact reader bottom action bar, scroll hide and copy link", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/3",
    width: 466,
    height: 678,
    touch: true,
    settings: { markReadBy: "manually", immersiveReader: false },
  })
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  const bar = page.getByTestId("reader-action-bar")
  await expect(bar).toBeVisible()

  await test.step("the bar sits at the bottom with 44px targets and an opaque-enough surface", async () => {
    await expect(bar.getByRole("button", { name: "Text and reading options" })).toHaveCount(0)
    const barBox = await bar.boundingBox()
    expect(Math.round(barBox.y + barBox.height)).toBeGreaterThanOrEqual(678 - 1)
    for (const name of [
      "Back to list",
      "Previous article",
      "Next article",
      /^(Star|Unstar)$/,
      "More actions",
    ]) {
      const control = bar.getByRole("button", { name })
      await expect(control).toBeVisible()
      const box = await control.boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(43.5)
      expect(box.height).toBeGreaterThanOrEqual(43.5)
    }
    // The nav is a transparent frame; the floating glass pill inside it carries the fill.
    const background = await bar
      .locator(".reader-action-bar__items")
      .evaluate((element) => getComputedStyle(element).backgroundColor)
    expect(background).not.toBe("rgba(0, 0, 0, 0)")
    await expect(page.getByTestId("compact-nav-bar")).toHaveCount(0)
  })

  await test.step("star toggles from the bar", async () => {
    const star = bar.getByRole("button", { name: /^(Star|Unstar)$/ })
    const before = await star.getAttribute("aria-pressed")
    await star.click()
    await expect(star).not.toHaveAttribute("aria-pressed", before)
  })

  await test.step("copy link in the more menu confirms with a toast", async () => {
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await expect(sheet.getByRole("button", { name: "Open source link in new tab" })).toBeVisible()
    // Opening focuses the title, never an item; the groups read top to bottom.
    await expect(sheet.locator(".reader-action-sheet__title")).toBeFocused()
    await expect(sheet.getByRole("heading", { level: 3 })).toHaveText([
      "Read",
      "Open",
      "Organize",
      "Share",
    ])
    await expect(sheet.locator(".reader-action-sheet__item").first()).toHaveAttribute(
      "data-action",
      "text",
    )
    await sheet.getByRole("button", { name: "Copy link" }).click()
    await expect(sheet).toBeHidden()
    await expect(page.locator(".arco-message")).toContainText("Link copied")
  })

  await test.step("the bar hides on scroll down and returns on scroll up", async () => {
    await page.evaluate(() => document.activeElement?.blur())
    await expect(bar).not.toHaveClass(/reader-action-bar--hidden/)
    await scrollReader(page, 900)
    await page.mouse.move(233, 300)
    await page.mouse.wheel(0, 400)
    await expect(bar).toHaveClass(/reader-action-bar--hidden/)
    await page.mouse.wheel(0, -300)
    await expect(bar).not.toHaveClass(/reader-action-bar--hidden/)
  })

  await test.step("Next article moves to another article", async () => {
    const before = new URL(page.url()).pathname
    await bar.getByRole("button", { name: "Next article" }).click()
    await expect.poll(() => new URL(page.url()).pathname).not.toBe(before)
    await expect(page).toHaveURL(/\/all\/entry\/\d+$/)
  })

  await test.step("Back in the thumb bar returns to the list like the top bar does", async () => {
    await bar.getByRole("button", { name: "Back to list" }).click()
    await expect(page).toHaveURL(/\/all$/)
    await expect(page.getByTestId("reader-action-bar")).toHaveCount(0)
  })

  expect(errors).toEqual([])
})

test("NF-READER-BAR-2: wide reader keeps the top arrows and shows no bottom bar", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/3",
    width: 884,
    height: 1104,
    touch: true,
    settings: { immersiveReader: false },
  })
  await expect(page.getByRole("button", { name: "Back to list" }).first()).toBeVisible()
  await expect(page.getByTestId("reader-action-bar")).toHaveCount(0)
  await expect(
    page.locator(".action-buttons").getByRole("button", { name: "Next article" }),
  ).toBeVisible()
  await expect(
    page.locator(".action-buttons").getByRole("button", { name: /^(Star|Unstar)$/ }),
  ).toBeVisible()
  expect(errors).toEqual([])
})
