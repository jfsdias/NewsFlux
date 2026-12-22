import { expect, test } from "./support/fixtures.js"

/*
 * SETTINGS-TABS-TOUCH: every category of Settings is in view at once. The tabs wrap into rows, so
 * nothing scrolls sideways, no name is cut, and each tab is a 44px touch target (audit A17).
 */

const SCREENS = [
  { width: 616, height: 816 },
  { width: 884, height: 900 },
  { width: 951, height: 669 },
]

test("SETTINGS-TABS-TOUCH-1: every settings tab is whole, in view and at least 44x44, clear of the Close button", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/settings",
    ...SCREENS[0],
    touch: true,
    provisionedApiKey: true,
    settings: { themeMode: "dark" },
  })
  for (const { width, height } of SCREENS) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole("tab", { name: "General", exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    // The dialog's open animation settles before anything is measured.
    await page.waitForTimeout(550)
    const problems = await page.locator(".settings-modal").evaluate((modal) => {
      const found = []
      const sheet = modal.getBoundingClientRect()
      const tabs = [...modal.querySelectorAll('[role="tab"]')]
      for (const tab of tabs) {
        const box = tab.getBoundingClientRect()
        const title = tab.querySelector(".custom-tab-title")
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        if (box.width < 44 || box.height < 44) {
          found.push(`${tab.textContent}: ${box.width}x${box.height}`)
        }
        if (box.left < sheet.left || box.right > sheet.right || !tab.contains(hit)) {
          found.push(`${tab.textContent}: out of view`)
        }
        if (title.scrollWidth > title.clientWidth + 1) {
          found.push(`${tab.textContent}: cut`)
        }
      }
      const search = modal.querySelector(".settings-search-field").getBoundingClientRect()
      const close = modal.querySelector(".arco-modal-close-icon").getBoundingClientRect()
      if (search.right > close.left && search.top < close.bottom) {
        found.push("Close overlaps the search field")
      }
      return { found, count: tabs.length }
    })
    expect(problems.found, `${width}x${height}`).toEqual([])
    expect(problems.count).toBeGreaterThanOrEqual(5)
    await expect(page.locator(".arco-tabs-left-icon, .arco-tabs-right-icon")).toHaveCount(0)
  }

  const last = page.getByRole("tab").last()
  await last.tap()
  await expect(last).toHaveAttribute("aria-selected", "true")
})
