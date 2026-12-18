// eslint-disable-next-line import/no-relative-parent-imports -- exercise every layout offered by the product.
import { ARTICLE_LIST_LAYOUT_OPTIONS } from "../src/utils/settings-options.js"

import { expect, test } from "./support/fixtures.js"

const title = `Harbor authority announces a new timetable for the reopening of the main port after extensive repairs to the breakwater and the completion of safety inspections ${"waterfront".repeat(
  6,
)}`

for (const [width, height] of [
  [390, 844],
  [467, 669],
  [1280, 800],
]) {
  for (const layout of [...ARTICLE_LIST_LAYOUT_OPTIONS.map(({ value }) => value), "home"]) {
    test(`Full headline in ${layout} at ${width}x${height}`, async ({ mock, openApp }) => {
      await mock.inject(1, { title, feed: 2, age: 1 })
      const { page } = await openApp({
        path: layout === "home" ? "/" : "/all",
        width,
        height,
        settings: {
          articleListLayout: layout === "home" ? "column" : layout,
          themeMode: "dark",
          markReadBy: "manually",
        },
      })
      const headline = page
        .locator(".article-entry-title, .home-essentials-title, .editorial-brief-title")
        .filter({ hasText: title })
        .first()
      await expect(headline).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const metrics = await headline.evaluate((node) => {
        const style = getComputedStyle(node)
        return {
          vertical: node.scrollHeight - node.clientHeight,
          horizontal: node.scrollWidth - node.clientWidth,
          overflow: style.textOverflow,
          clamp: style.webkitLineClamp,
        }
      })
      expect(metrics.vertical).toBeLessThanOrEqual(1)
      expect(metrics.horizontal).toBeLessThanOrEqual(1)
      expect(metrics.overflow).not.toBe("ellipsis")
      expect(metrics.clamp).toBe("none")
    })
  }
  test(`Catch up keeps long leads and secondary headlines inside their stories at ${width}x${height}`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page } = await openApp({ path: "", width, height })
    await page.route("**/v1/entries?*", async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      for (const entry of data.entries) {
        entry.title = `${entry.id} ${title}`
      }
      await route.fulfill({ response, json: data })
    })
    await page.goto("/catch-up")
    await expect(page.locator(".mag-lead-headline").first()).toContainText(title)
    await expect(page.locator(".mag-secondary-headline").first()).toContainText(title)
    await page.evaluate(() => document.fonts.ready)
    for (const headline of await page.locator(".mag-headline").all()) {
      await headline.scrollIntoViewIfNeeded()
      expect(
        await headline.evaluate((node) => {
          const rect = node.getBoundingClientRect()
          const story = node.closest(".mag-story").getBoundingClientRect()
          return [
            rect.top >= story.top - 1,
            rect.bottom <= story.bottom + 1,
            node.scrollHeight <= node.clientHeight + 1,
            node.scrollWidth <= node.clientWidth + 1,
          ]
        }),
      ).toEqual([true, true, true, true])
    }
  })
}
