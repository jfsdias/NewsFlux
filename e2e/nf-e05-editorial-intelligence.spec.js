import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

test("NF-E05-1: Essentials preferences are reversible, show no numbers and are local to the session", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openApp({ path: "/", settings: { markReadBy: "manually" } })
  await page.getByRole("button", { name: "Home tools" }).click()
  const panel = page.getByRole("dialog", { name: "Home tools" })
  await expect(panel).toBeVisible()
  // Essentials is on by default; the single visible switch controls it.
  await expect(panel.getByRole("switch", { name: "Show Essentials" })).toBeChecked()
  await expect(panel.getByText(/Preference: \d|score|Briefing/)).toHaveCount(0)
  const review = panel.locator("details").filter({ hasText: "Review sources in this sample" })
  await review.locator("summary").click()
  await expect(review.getByText(/Possible related coverage counts/)).toBeVisible()
  expect(await mock.mutations()).toEqual([])
  const sources = panel.getByLabel("Focus on source")
  await expect.poll(() => sources.locator("option").count()).toBeGreaterThan(1)
  const source = await sources.locator("option").nth(1).getAttribute("value")
  await sources.selectOption(source)
  const more = panel.getByRole("button", { name: "More from this source" })
  await more.click()
  await expect(more).toHaveAttribute("aria-pressed", "true")
  await panel.getByRole("button", { name: "Undo last change" }).click()
  await expect(more).toHaveAttribute("aria-pressed", "false")
  await sources.selectOption("")
  const categories = panel.getByLabel("Category preference")
  await expect.poll(() => categories.locator("option").count()).toBeGreaterThan(1)
  const category = await categories.locator("option").nth(1).getAttribute("value")
  await categories.selectOption(category)
  const less = panel.getByRole("button", { name: "Less from this category" })
  await less.click()
  await expect(less).toHaveAttribute("aria-pressed", "true")
  await panel.getByRole("button", { name: "Reset preferences" }).click()
  await expect(less).toHaveAttribute("aria-pressed", "false")
  expect(await mock.mutations()).toEqual([])
  // Preferences are session-local: after a reload the sheet is closed and they are cleared.
  await page.reload()
  await expect(page.getByRole("dialog", { name: "Home tools" })).toHaveCount(0)
  await page.getByRole("button", { name: "Home tools" }).click()
  const reopened = page.getByRole("dialog", { name: "Home tools" })
  await expect(reopened.getByRole("switch", { name: "Show Essentials" })).toBeChecked()
  await expect(reopened.getByRole("button", { name: "More from this source" })).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-E05-2: Essentials entries use the normal explicit article link", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/", settings: { markReadBy: "manually" } })
  const link = page.locator("a.home-essentials-title").first()
  await expect(link).toBeVisible()
  const href = await link.getAttribute("href")
  expect(href).toMatch(/\/entry\/\d+/)
  expect(await mock.mutations()).toEqual([])
  await link.click()
  await expect(page).toHaveURL(/\/entry\/\d+/)
  expect(await mock.mutations()).toEqual([])
})

test("NF-E05-3: Home tools are one keyboard-operable dialog that reaches both tools in two interactions", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openApp({ path: "/", settings: { markReadBy: "manually" } })
  const trigger = page.getByRole("button", { name: "Home tools" })
  await expect(trigger).toBeVisible()
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  await expect(page.getByRole("dialog", { name: "Home tools" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Recommend sources" })).toHaveCount(0)
  // Essentials leads Home; Highlights follows under its own visible heading.
  await expect(page.getByRole("heading", { name: "Essentials", level: 2 })).toBeVisible()
  const highlightsHeading = page.getByRole("heading", { name: "Highlights", level: 2 })
  await expect(highlightsHeading).toHaveCount(1)
  const highlightsBox = await highlightsHeading.boundingBox()
  expect(highlightsBox.height).toBeGreaterThan(16)
  const box = await trigger.boundingBox()
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.waitForLoadState("networkidle")
  const requestsBefore = await mock.requests()
  // Coming back to a Home that has just loaded (a sheet, a password prompt, a quick app switch)
  // keeps it: no second load of the list, sources and counts (checked with the requests below).
  await page.evaluate(() => {
    globalThis.dispatchEvent(new Event("blur"))
    globalThis.dispatchEvent(new Event("focus"))
  })

  // Interaction 1: keyboard open. Interaction 2: use the tool.
  await trigger.focus()
  await page.keyboard.press("Enter")
  const sheet = page.getByRole("dialog", { name: "Home tools" })
  await expect(sheet).toBeVisible()
  const editorial = sheet.getByRole("region", { name: "Essentials" })
  await expect(editorial.getByRole("heading", { name: "Essentials", level: 3 })).toBeVisible()
  await editorial.getByRole("switch", { name: "Show Essentials" }).click()
  await expect(editorial.getByRole("switch", { name: "Show Essentials" })).not.toBeChecked()
  await editorial.getByRole("switch", { name: "Show Essentials" }).click()
  await expect(editorial.getByRole("heading", { name: "Your preferences", level: 4 })).toBeVisible()

  // Same two interactions for source recommendations.
  const recommendations = sheet.getByRole("region", { name: "Recommend sources" })
  await recommendations.getByRole("button", { name: "Recommend sources" }).click()
  await expect(
    recommendations.getByRole("button", { name: "Turn off recommendations" }),
  ).toBeVisible()

  // Escape closes the dialog and returns focus to the trigger.
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(
    sheet.getByRole("region", { name: "Recommend sources" }).getByRole("button", {
      name: "Turn off recommendations",
    }),
  ).toBeVisible()

  expect(await mock.requests()).toEqual(requestsBefore)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

for (const viewport of [
  { id: "NF-E05-4", name: "390", width: 390, height: 844, touch: true, headlines: 5 },
  { id: "NF-E05-5", name: "884", width: 884, height: 1104, touch: false, headlines: 5 },
]) {
  test(`${viewport.id}: at ${viewport.name}px, the Essentials headlines are on the first screen and the lead cover is reserved`, async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({
      path: "/",
      width: viewport.width,
      height: viewport.height,
      touch: viewport.touch,
      settings: { markReadBy: "manually" },
    })
    const titles = page.locator("a.home-essentials-title")
    await expect(titles).toHaveCount(viewport.headlines)
    // Reserve for the compact bottom navigation (about 56px) and the viewport edge.
    const limit = viewport.height - (viewport.width < 600 ? 64 : 0)
    for (let index = 0; index < viewport.headlines; index += 1) {
      const rect = await titles.nth(index).boundingBox()
      expect(rect.y).toBeGreaterThan(0)
      expect(rect.y + rect.height).toBeLessThanOrEqual(limit)
    }
    const media = page.locator(".home-highlight-primary .grid-card-media").first()
    await expect(media).toBeAttached()
    const before = await media.boundingBox()
    await page.waitForLoadState("networkidle")
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".home-highlight-primary .grid-card-media img")].every(
        (image) => image.complete,
      ),
    )
    const after = await media.boundingBox()
    // The 16:9 box is reserved before the image loads: no shift once it arrives.
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5)
    expect(errors).toEqual([])
  })
}
