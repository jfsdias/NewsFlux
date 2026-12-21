import { expect, test } from "./support/fixtures.js"

/*
 * BAR-PILL — the compact bottom navigation bar shrinks to a compact pill on scroll (DESIGN.md §6.1,
 * owner 2026-12-20) and the grey ramps stay neutral for every accent family (DESIGN.md §2.2, D8).
 *
 * Pill content (lead decision, DESIGN.md §6.1 "never icon-only"): the pill shows ONLY the active
 * destination — icon + its one-word label (+ its unread badge) in a compact glass capsule >= 44px
 * tall, like a minimized tab bar. A tap anywhere on the pill restores the full bar and does not
 * navigate. The bar keeps the 88-92% high-opacity fill guard, so the pill's label keeps >= 7:1
 * contrast over any content in light and Black.
 *
 *  1. At 390x844 (iPhone-class phone, COMPACT class) the bar starts fully shown at the top of the
 *     page; after ~24px+ of downward scroll it is a pill (data-pill) holding exactly the active
 *     destination with a visible text label, >= 44px tall, on the glass bar with the 88-92% fill.
 *  2. The pill comes back after ~14px of upward scroll (hysteresis against flicker).
 *  3. A tap on the pill restores the full bar without changing the route.
 *  4. Under prefers-reduced-motion the pill still works but swaps plainly: transition-duration is
 *     ~0ms, no slide/scale.
 *  5. In the Black (OLED) theme the grey tokens (--gray-*, --color-bg-*, --color-fill-4,
 *     --color-border*, --color-text-*, --color-neutral-*, --nf-*) on <body> are identical for all
 *     six accent families, while the accent token itself changes per family.
 *  6. The pill's label contrast is >= 7:1 over pure white and pure black content (worst case) in
 *     both the light and the Black theme.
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

// Serialized into the page: WCAG 2.1 contrast helpers for the pill's label over the bar fill.
// The kit must stay self-contained: Playwright serializes this whole function into the page.
/* eslint-disable unicorn/consistent-function-scoping */
const contrastKitInPage = () => {
  const parseColor = (value) => {
    // Handles rgb()/rgba() and color(srgb r g b / a) (0-1 channels) serializations.
    const inner = value.slice(value.indexOf("(") + 1, value.lastIndexOf(")"))
    const parts = inner
      .split(/[\s,/]+/)
      .filter((part) => part !== "" && !Number.isNaN(Number(part)))
      .map(Number)
    const scale = value.startsWith("color(") ? 255 : 1
    return { r: parts[0] * scale, g: parts[1] * scale, b: parts[2] * scale, a: parts[3] ?? 1 }
  }
  const lin = (channel) => {
    const v = channel / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const over = (fill, backdrop) => ({
    r: fill.r * fill.a + backdrop * (1 - fill.a),
    g: fill.g * fill.a + backdrop * (1 - fill.a),
    b: fill.b * fill.a + backdrop * (1 - fill.a),
  })
  const ratio = (foreground, background) => {
    const l1 = luminance(foreground)
    const l2 = luminance(background)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }
  globalThis.__contrastKit = { parseColor, over, ratio }
}
/* eslint-enable unicorn/consistent-function-scoping */

const readBodyTokens = (page, tokens) =>
  page.evaluate((names) => {
    const style = getComputedStyle(document.body)
    const result = {}
    for (const token of names) {
      result[token] = style.getPropertyValue(token).trim()
    }
    result["--nf-accent"] = style.getPropertyValue("--nf-accent").trim()
    return result
  }, tokens)

const fillAlphaOf = (locator) =>
  locator.evaluate((element) => {
    const value = getComputedStyle(element).backgroundColor
    const inner = value.slice(value.indexOf("(") + 1, value.lastIndexOf(")"))
    const parts = inner
      .split(/[\s,/]+/)
      .filter((part) => part !== "" && !Number.isNaN(Number(part)))
      .map(Number)
    return parts.length > 3 ? parts[3] : 1
  })

test("BAR-PILL-1-390: at 390x844 the bar is full at the top and a pill after downward scroll, holding only the active destination with a visible label on the glass bar", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })

  // Never a pill at the top of the page.
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()
  expect(await page.locator(`${NAV} .compact-nav-item`).count()).toBe(5)

  // ~24px of downward scroll is enough: 60px in one step crosses the threshold.
  await scrollList(page, 60)
  expect(await pillState(page)).toBe("true")

  // The pill keeps the glass bar material (class + backdrop blur) with the 88-92% fill guard.
  const items = page.locator(NAV_ITEMS)
  await expect(items).toHaveClass(/nf-glass-bar/)
  const backdrop = await items.evaluate((element) => getComputedStyle(element).backdropFilter)
  expect(backdrop).toContain("blur")
  const fillAlpha = await fillAlphaOf(items)
  expect(fillAlpha).toBeGreaterThanOrEqual(0.88)
  expect(fillAlpha).toBeLessThanOrEqual(0.92)

  // The pill holds exactly ONE destination: the active one ("all" on /all), icon + visible text
  // label, a >= 44px tall capsule.
  const buttons = page.locator(`${NAV} .compact-nav-item`)
  expect(await buttons.count()).toBe(1)
  const pillButton = buttons.first()
  const navKey = await pillButton.getAttribute("data-nav-key")
  expect(navKey).toBe("all")
  const box = await pillButton.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)
  const label = pillButton.locator(".compact-nav-label")
  await expect(label).toBeVisible()
  const labelText = await label.textContent()
  expect(labelText.trim()).toBe("All")
  const ariaLabel = await pillButton.getAttribute("aria-label")
  expect(ariaLabel).toBeTruthy()
  const itemsBox = await items.boundingBox()
  expect(itemsBox.height).toBeGreaterThanOrEqual(44)

  // Scrolling back to the top always shows the full bar again.
  await scrollList(page, -1000)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()
  expect(await page.locator(`${NAV} .compact-nav-item`).count()).toBe(5)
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

test("BAR-PILL-3: a tap on the pill restores the full bar without changing the route", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { themeMode: "dark" })

  await scrollList(page, 120)
  expect(await pillState(page)).toBe("true")
  const urlBefore = page.url()

  // Tap the pill's single destination: the bar expands and the route does NOT change.
  await page.locator(`${NAV} .compact-nav-item`).first().click()
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
  expect(page.url()).toBe(urlBefore)
  expect(await page.locator(`${NAV} .compact-nav-item`).count()).toBe(5)
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // Tap the pill's padding as well: same restore, no navigation.
  await scrollList(page, 120)
  expect(await pillState(page)).toBe("true")
  await page.locator(NAV_ITEMS).click({ position: { x: 3, y: 24 } })
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
  expect(page.url()).toBe(urlBefore)

  // In the restored full bar, destinations navigate normally again.
  await page.getByTestId("compact-nav-today").click()
  await settle(page)
  await expect(page).toHaveURL(/\/today/)
  expect(await pillState(page)).not.toBe("true")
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
  expect(await page.locator(`${NAV} .compact-nav-item`).count()).toBe(1)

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
    const pureBlack = await page.evaluate(() => "pureBlack" in document.documentElement.dataset)
    expect(pureBlack).toBe(true)
    perFamily[family] = await readBodyTokens(page, GREY_TOKENS)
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

test("BAR-PILL-6-label-contrast: the pill's label keeps >= 7:1 contrast over any content in light and Black", async ({
  mock,
  openApp,
}) => {
  for (const settings of [
    { label: "light", themeMode: "light" },
    { label: "black", themeMode: "dark", pureBlack: true },
  ]) {
    const page = await openScrollableList(openApp, mock, settings)
    await page.evaluate(contrastKitInPage)
    await scrollList(page, 80)
    expect(await pillState(page)).toBe("true")

    const measured = await page.locator(NAV_ITEMS).evaluate((element) => {
      const kit = globalThis.__contrastKit
      const label = element.querySelector(".compact-nav-item .compact-nav-label")
      const labelColor = kit.parseColor(getComputedStyle(label).color)
      const fill = kit.parseColor(getComputedStyle(element).backgroundColor)
      // Worst case: the most contrasting content scrolling under the glass — pure white and pure
      // black — composited with the bar's high-opacity fill.
      return {
        overWhite: kit.ratio(labelColor, kit.over(fill, 255)),
        overBlack: kit.ratio(labelColor, kit.over(fill, 0)),
        fillAlpha: fill.a,
      }
    })
    expect(measured.fillAlpha).toBeGreaterThanOrEqual(0.88)
    expect(measured.fillAlpha).toBeLessThanOrEqual(0.92)
    expect(
      measured.overWhite,
      `${settings.label}: label over white content`,
    ).toBeGreaterThanOrEqual(7)
    expect(
      measured.overBlack,
      `${settings.label}: label over black content`,
    ).toBeGreaterThanOrEqual(7)
  }
})
