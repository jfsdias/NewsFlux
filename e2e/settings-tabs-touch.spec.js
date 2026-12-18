import { expect, test } from "./support/fixtures.js"

/*
 * SETTINGS-TABS-TOUCH — the horizontal tab strip of Settings must stay reachable by touch.
 * When the tabs overflow (884px, dark theme, touch), Arco renders bare 12×12 scroll arrows that
 * a tap 18px off-center misses. Both arrows now carry a 44×44 target: a tap anywhere inside it —
 * 18px below the center, 21px toward an edge — scrolls the strip, right and back to the start,
 * and no tab label is ever truncated (no ellipsis).
 */

const VIEWPORT = { width: 884, height: 900, touch: true }

test("SETTINGS-TABS-TOUCH-1: at 884px with touch the tab-strip arrows measure at least 44×44 and a tap 18px off-center scrolls the strip", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/settings",
    ...VIEWPORT,
    provisionedApiKey: true,
    settings: { themeMode: "dark" },
  })
  await expect(page.getByRole("tab", { name: "General", exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const leftArrow = page.locator(".arco-tabs-left-icon").first()
  const rightArrow = page.locator(".arco-tabs-right-icon").first()
  await expect(rightArrow).toBeVisible()
  await expect(leftArrow).toBeVisible()
  // Let the dialog's open animation and Arco's throttled resize measurements settle, so the tap
  // coordinates match the final arrow position.
  await page.waitForTimeout(550)

  // Both arrows measure at least 44×44.
  for (const arrow of [leftArrow, rightArrow]) {
    const box = await arrow.boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }

  // No tab label is truncated: every title fits its box, so no ellipsis is needed.
  const truncated = await page
    .locator('[role="tab"] .custom-tab-title')
    .evaluateAll((titles) =>
      titles
        .filter((title) => title.scrollWidth > title.clientWidth + 1)
        .map((title) => title.textContent),
    )
  expect(truncated).toEqual([])

  const firstTabX = () =>
    page
      .getByRole("tab")
      .first()
      .evaluate((tab) => tab.getBoundingClientRect().x)
  const tapArrow = async (arrow, dx, dy) => {
    const box = await arrow.boundingBox()
    await page.touchscreen.tap(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy)
    await page.waitForTimeout(350)
  }

  // A tap 18px below the arrow's center scrolls the strip to the right.
  const startX = await firstTabX()
  await tapArrow(rightArrow, 0, 18)
  const scrolledX = await firstTabX()
  expect(scrolledX).toBeLessThan(startX)

  // A tap 21px toward the edge of the 44px target scrolls on to the last tab.
  await tapArrow(rightArrow, 21, -21)
  const scrollBox = await page.locator(".arco-tabs-header-scroll").boundingBox()
  const lastTabBox = await page.getByRole("tab").last().boundingBox()
  expect(lastTabBox.x + lastTabBox.width).toBeLessThanOrEqual(scrollBox.x + scrollBox.width + 1)

  // The left arrow scrolls back with the same off-center taps, until the strip is at the start again.
  await tapArrow(leftArrow, 0, 18)
  const backX = await firstTabX()
  expect(backX).toBeGreaterThan(scrolledX)
  await tapArrow(leftArrow, -21, 21)
  expect(Math.abs((await firstTabX()) - startX)).toBeLessThanOrEqual(1)
})
