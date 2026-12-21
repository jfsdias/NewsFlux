import { expect, test } from "./support/fixtures.js"

/*
 * BAR-PILL — the compact bottom navigation bar shrinks to a compact pill on scroll (DESIGN.md §6.1,
 * owner 2026-12-20) and the grey ramps stay neutral for every accent family (DESIGN.md §2.2, D8).
 *
 *  1. At 390x844 (iPhone-class phone, COMPACT class) the bar starts fully shown at the top of the
 *     page; after ~24px+ of downward scroll it is a pill (data-pill), every destination stays a
 *     >= 44px button (icons only, labels live in the full bar) and the pill keeps the glass material.
 *  2. The pill comes back after ~14px of upward scroll (hysteresis against flicker).
 *  3. A tap on the pill brings the full bar back.
 *  4. Under prefers-reduced-motion the pill still works but swaps plainly: transition-duration is
 *     0ms, no slide/scale.
 *  5. In the Black (OLED) theme the grey tokens (--gray-*, --color-bg-*, --color-fill-*,
 *     --color-border*, --color-text-*, --color-neutral-*, --nf-*) on <body> are identical for all
 *     six accent families, while the accent token itself changes per family.
 */

const PHONE = { width: 390, height: 844 }
const LIST_SCROLLER = ".entry-list.adaptive-scroll-area-native"
const NAV = '[data-testid="compact-nav-bar"]'
const NAV_ITEMS = '[data-testid="compact-nav-items"]'
const FAMILIES = ["Red", "Orange", "Yellow", "Green", "Blue", "Violet"]

// The neutral grey ramp. --color-fill-1..3 are deliberately NOT here: in the dark themes the app
// bridges them to the accent state washes (--nf-state-hover/selected/pressed), which is accent
// scope (DESIGN.md §2.2), not a grey ramp; --color-fill-4 is the neutral raised surface.
const GREY_TOKENS = [
  ...Array.from({ length: 10 }, (_, index) => `--gray-${index + 1}`),
  ...Array.from({ length: 5 }, (_, index) => `--color-bg-${index + 1}`),
  "--color-fill-4",
  "--color-border",
  "--color-border-1",
  "--color-border-2",
  ...Array.from({ length: 4 }, (_, index) => `--color-text-${index + 1}`),
  ...Array.from({ length: 4 }, (_, index) => `--color-neutral-${index + 2}`),
  "--nf-canvas",
  "--nf-surface-content",
  "--nf-surface-elevated",
  "--nf-surface-raised",
  "--nf-text-primary",
  "--nf-text-secondary",
  "--nf-text-muted",
  "--nf-separator-subtle",
  "--nf-glass-fill",
]

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 80))),
      ),
  )

const openPhoneList = async (openApp, settings = {}) => {
  const { page } = await openApp({
    path: "/all",
    ...PHONE,
    touch: true,
    deviceScaleFactor: 2,
    settings: { markReadBy: "manually", markReadOnScroll: false, showStatus: "all", ...settings },
  })
  return page
}

// Waits for the list, makes it long enough to scroll, and returns the page.
const openScrollableList = async (openApp, mock, settings) => {
  const page = await openPhoneList(openApp, settings)
  await mock.inject(600, { feed: 1 })
  await page.reload()
  await expect(page.locator(LIST_SCROLLER).first()).toBeVisible()
  await expect(page.locator(`${LIST_SCROLLER} [role="list"] a.article-entry`).first()).toBeVisible()
  await expect(page.locator(NAV)).toBeVisible()
  await settle(page)
  return page
}

const scrollList = async (page, delta) => {
  await page.evaluate(
    ([selector, value]) => {
      const scroller = document.querySelector(selector)
      scroller.scrollTop += value
    },
    [LIST_SCROLLER, delta],
  )
  await settle(page)
}

const pillState = (page) => page.locator(NAV).evaluate((element) => element.dataset.pill ?? null)

test("BAR-PILL-1-390: at 390x844 the bar is full at the top and a pill after downward scroll, with >= 44px icon-only destinations on glass", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })

  // Never a pill at the top of the page.
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // ~24px of downward scroll is enough: 60px in one step crosses the threshold.
  await scrollList(page, 60)
  expect(await pillState(page)).toBe("true")

  // The pill keeps the glass bar material (class + backdrop blur; the solid fallback under
  // reduced transparency is covered by the shared recipe's unit tests).
  const items = page.locator(NAV_ITEMS)
  await expect(items).toHaveClass(/nf-glass-bar/)
  const backdrop = await items.evaluate((element) => getComputedStyle(element).backdropFilter)
  expect(backdrop).toContain("blur")

  // Every destination is still one tap away: icon-only button, >= 44x44, label hidden (the full
  // bar carries the icon + one-word label; the pill buttons keep their aria-labels).
  const buttons = page.locator(`${NAV} .compact-nav-item`)
  expect(await buttons.count()).toBe(5)
  for (let index = 0; index < 5; index += 1) {
    const box = await buttons.nth(index).boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    await expect(buttons.nth(index).locator(".compact-nav-label")).not.toBeVisible()
    expect(await buttons.nth(index).getAttribute("aria-label")).toBeTruthy()
  }

  // Scrolling back to the top always shows the full bar again.
  await scrollList(page, -1000)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()
})

test("BAR-PILL-2: the pill comes back after ~14px of upward scroll", async ({ mock, openApp }) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })

  await scrollList(page, 120)
  expect(await pillState(page)).toBe("true")

  // Small upward scroll (>= 14px, below the 24px down threshold) restores the full bar.
  await scrollList(page, -20)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // And a fresh 24px+ of downward scroll pills it again (hysteresis, no flicker in between).
  await scrollList(page, 10)
  expect(await pillState(page)).not.toBe("true")
  await scrollList(page, 30)
  expect(await pillState(page)).toBe("true")
})

test("BAR-PILL-3: a tap on the pill restores the full bar", async ({ mock, openApp }) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })

  await scrollList(page, 120)
  expect(await pillState(page)).toBe("true")

  // Tap the pill's own padding (not a destination): the bar expands.
  await page.locator(NAV_ITEMS).click({ position: { x: 3, y: 24 } })
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // Tapping a destination while pilled navigates and expands too.
  await scrollList(page, 120)
  expect(await pillState(page)).toBe("true")
  await page.getByTestId("compact-nav-today").click()
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
  await expect(page).toHaveURL(/\/today/)
})

test("BAR-PILL-4-reduced-motion: under prefers-reduced-motion the pill swaps plainly (no slide/scale)", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await settle(page)

  expect(await pillState(page)).not.toBe("true")
  await scrollList(page, 80)
  expect(await pillState(page)).toBe("true")

  // No animated slide/scale: every transition on the bar runs at ~0ms and no transform is used.
  const motion = await page.locator(NAV_ITEMS).evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      duration: style.transitionDuration,
      property: style.transitionProperty,
      transform: style.transform,
    }
  })
  expect(Number.parseFloat(motion.duration)).toBeLessThan(0.001)
  expect(motion.property).not.toContain("transform")
  expect(motion.transform).toBe("none")

  const itemMotion = await page
    .locator(`${NAV} .compact-nav-item`)
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element)
      return { duration: style.transitionDuration, transform: style.transform }
    })
  expect(Number.parseFloat(itemMotion.duration)).toBeLessThan(0.001)
  expect(itemMotion.transform).toBe("none")

  // The pill still restores on upward scroll and on a tap.
  await scrollList(page, -20)
  expect(await pillState(page)).not.toBe("true")
  await scrollList(page, 80)
  expect(await pillState(page)).toBe("true")
  await page.locator(NAV_ITEMS).click({ position: { x: 3, y: 24 } })
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
})

const readTokens = (page) =>
  page.evaluate((tokens) => {
    const style = getComputedStyle(document.body)
    const result = {}
    for (const token of tokens) {
      result[token] = style.getPropertyValue(token).trim()
    }
    result["--nf-accent"] = style.getPropertyValue("--nf-accent").trim()
    return result
  }, GREY_TOKENS)

test("BAR-PILL-5-black-greys: in the Black theme the grey tokens on <body> are identical for all six accent families", async ({
  openApp,
}) => {
  const perFamily = {}
  for (const family of FAMILIES) {
    const { page } = await openApp({
      path: "/all",
      ...PHONE,
      touch: true,
      settings: { themeMode: "dark", pureBlack: true, themeColor: family, showStatus: "all" },
    })
    await expect(page.locator(NAV)).toBeVisible()
    await settle(page)
    // The Black (OLED) theme really is active.
    expect(await page.evaluate(() => "pureBlack" in document.documentElement.dataset)).toBe(true)
    perFamily[family] = await readTokens(page)
  }

  const reference = perFamily.Blue
  for (const token of GREY_TOKENS) {
    expect(reference[token]).toBeTruthy()
  }
  for (const family of FAMILIES) {
    for (const token of GREY_TOKENS) {
      expect(perFamily[family][token], `${family} ${token}`).toBe(reference[token])
    }
  }
  // Sanity: the accent token itself does change per family, so the comparison above is real.
  const accents = new Set(FAMILIES.map((family) => perFamily[family]["--nf-accent"]))
  expect(accents.size).toBe(FAMILIES.length)
})
