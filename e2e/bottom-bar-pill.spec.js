import { expect, test } from "./support/fixtures.js"

/*
 * BAR-PILL — the compact bottom navigation bar shrinks to a compact pill on scroll (DESIGN.md §6.1,
 * owner 2026-12-20) and the grey ramps stay neutral for every accent family (DESIGN.md §2.2, D8).
 *
 * Pill content (lead decision, DESIGN.md §6.1 "never icon-only"): the pill shows ONLY the active
 * destination — icon + its one-word label (+ its unread badge) in a compact glass capsule >= 44px
 * tall, like a minimized tab bar. The pill's button is labelled "Show navigation (<active label>)"
 * with aria-expanded="false" and no aria-current; a tap anywhere on the pill restores the full bar
 * and does not navigate. Only a user gesture (wheel/touch/pointer on the scroller, scrolling keys)
 * can shrink the bar: programmatic scrollTop assignment / scroll restoration never shrinks it. The bar
 * keeps the 88-92% high-opacity fill guard, so labels keep >= 7:1 contrast over any content in light
 * and Black. On routes with no active destination (e.g. /history) the pill is disabled: the full
 * bar stays and every button navigates.
 *
 *  1. At 390x844 the bar starts fully shown at the top; after ~24px of wheel-driven downward scroll it
 *     is a pill holding exactly the active destination with a visible label on the glass bar.
 *  2. The pill comes back after ~14px of upward wheel scroll (hysteresis against flicker).
 *  3. A tap on the pill restores the full bar without changing the route.
 *  4. Under prefers-reduced-motion the pill still works but swaps plainly (~0ms, no slide/scale).
 *  5. In the Black (OLED) theme the grey tokens on <body> are identical for all six accent families.
 *  6. Label contrast >= 7:1 over pure white and pure black content: the pill's label and the full
 *     bar's active and inactive labels, for all six families in light and Black.
 *  7. A programmatic scrollTop jump never shrinks the bar and is ignored while the pill is shown
 *     (no restore); only the top zone (scrollTop <= 24) restores regardless of source; a wheel
 *     gesture shrinks again.
 *  8. On /history (no active destination) the bar never pills; every button still navigates.
 *  9. A touch flick keeps shrinking up to 2s after touchend (iOS momentum, no pop-back).
 */

const PHONE = { width: 390, height: 844 }
const LIST_SCROLLER = ".entry-list.adaptive-scroll-area-native"
const NAV = '[data-testid="compact-nav-bar"]'
const NAV_ITEMS = '[data-testid="compact-nav-items"]'
const NAV_ITEMS_SELECTOR = `${NAV} .compact-nav-item`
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

const openPhoneList = async (openApp, { path = "/all", settings = {} } = {}) => {
  const { page } = await openApp({
    path,
    ...PHONE,
    touch: true,
    deviceScaleFactor: 2,
    settings: {
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
      // BAR-PICK: the pill scenarios run on /all, so the pick keeps "all" (and "today") on the bar.
      compactNavDestinations: ["home", "all", "today", "starred"],
      ...settings,
    },
  })
  return page
}

// Waits for the list, makes it long enough to scroll, and returns the page.
const openScrollableList = async (
  openApp,
  mock,
  { path = "/all", settings = {}, read = false } = {},
) => {
  const page = await openPhoneList(openApp, { path, settings })
  await mock.inject(600, { feed: 1, ...(read ? { status: "read" } : {}) })
  await page.reload()
  await expect(page.locator(LIST_SCROLLER).first()).toBeVisible()
  await expect(page.locator(`${LIST_SCROLLER} [role="list"] a.article-entry`).first()).toBeVisible()
  await expect(page.locator(NAV)).toBeVisible()
  await settle(page)
  return page
}

// Programmatic scroll (scrollTop assignment): must never shrink the bar.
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

// Real wheel input over the list: the only thing that can shrink the bar.
const wheelList = async (page, delta) => {
  const box = await page.locator(LIST_SCROLLER).first().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 300))
  await page.mouse.wheel(0, delta)
  await settle(page)
}

const pillState = (page) => page.locator(NAV).evaluate((element) => element.dataset.pill ?? null)

const navKeys = (page) =>
  page
    .locator(NAV_ITEMS_SELECTOR)
    .evaluateAll((elements) => elements.map((element) => element.dataset.navKey))

// Serialized into the page: WCAG 2.1 contrast helpers for labels over the bar fill.
// The kit must stay self-contained: Playwright serializes this whole function into the page.
/* eslint-disable unicorn/consistent-function-scoping */
const contrastKitInPage = () => {
  const parseColor = (value) => {
    // Handles rgb()/rgba() and color(srgb r g b / a) (0-1 channels) serializations; drops the
    // non-numeric function-name token ("srgb") if present.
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

// Label contrast of the bar (pill or full) over the worst-case content behind it.
const labelContrast = (page, scope) =>
  page.evaluate((scopeSelector) => {
    const kit = globalThis.__contrastKit
    const bar = document.querySelector('[data-testid="compact-nav-items"]')
    const fill = kit.parseColor(getComputedStyle(bar).backgroundColor)
    const read = (selector) => {
      const label = document.querySelector(selector)
      if (!label) {
        return null
      }
      const color = kit.parseColor(getComputedStyle(label).color)
      return {
        overWhite: kit.ratio(color, kit.over(fill, 255)),
        overBlack: kit.ratio(color, kit.over(fill, 0)),
      }
    }
    return {
      fillAlpha: fill.a,
      active: read(`${scopeSelector} .compact-nav-item-active .compact-nav-label`),
      inactive: read(
        `${scopeSelector} .compact-nav-item:not(.compact-nav-item-active) .compact-nav-label`,
      ),
      pill: read(`${scopeSelector} .compact-nav-label`),
    }
  }, scope)

test("BAR-PILL-1-390: at 390x844 the bar is full at the top and a pill after wheel-driven downward scroll, holding only the active destination with a visible label on the glass bar", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })

  // Never a pill at the top of the page; the full bar shows all destinations, active one aria-current.
  expect(await pillState(page)).not.toBe("true")
  const keysBefore = await navKeys(page)
  expect(keysBefore.length).toBeGreaterThan(1)
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()
  const activeButton = page.locator(`${NAV} .compact-nav-item-active`)
  expect(await activeButton.getAttribute("aria-current")).toBe("page")

  // ~24px of downward wheel scroll is enough: 60px in one wheel step crosses the threshold.
  await wheelList(page, 60)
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
  // label, a >= 44px tall capsule. The pill button says what it does and is not aria-current.
  const buttons = page.locator(NAV_ITEMS_SELECTOR)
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
  expect(ariaLabel).toBe("Show navigation (All)")
  expect(await pillButton.getAttribute("aria-expanded")).toBe("false")
  expect(await pillButton.getAttribute("aria-current")).toBeNull()
  const itemsBox = await items.boundingBox()
  expect(itemsBox.height).toBeGreaterThanOrEqual(44)

  // Scrolling back to the top always shows the full bar again, with the same destinations.
  await scrollList(page, -1000)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()
  expect(await navKeys(page)).toEqual(keysBefore)
})

test("BAR-PILL-2: the pill comes back after ~14px of upward wheel scroll", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })

  await wheelList(page, 120)
  expect(await pillState(page)).toBe("true")

  // Small upward wheel scroll (>= 14px, below the 24px down threshold) restores the full bar.
  await wheelList(page, -20)
  expect(await pillState(page)).not.toBe("true")
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // And a fresh 24px+ of downward wheel scroll pills it again (hysteresis, no flicker in between).
  await wheelList(page, 10)
  expect(await pillState(page)).not.toBe("true")
  await wheelList(page, 30)
  expect(await pillState(page)).toBe("true")
})

test("BAR-PILL-3: a tap on the pill restores the full bar without changing the route", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })
  const keysBefore = await navKeys(page)

  await wheelList(page, 120)
  expect(await pillState(page)).toBe("true")
  const urlBefore = page.url()

  // Tap the pill's single destination: the bar expands and the route does NOT change.
  await page.locator(NAV_ITEMS_SELECTOR).first().click()
  await settle(page)
  expect(await pillState(page)).not.toBe("true")
  expect(page.url()).toBe(urlBefore)
  expect(await navKeys(page)).toEqual(keysBefore)
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // Tap the pill's padding as well: same restore, no navigation.
  await wheelList(page, 120)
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
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await settle(page)

  expect(await pillState(page)).not.toBe("true")
  await wheelList(page, 80)
  expect(await pillState(page)).toBe("true")
  expect(await page.locator(NAV_ITEMS_SELECTOR).count()).toBe(1)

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
    .locator(NAV_ITEMS_SELECTOR)
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element)
      return { duration: style.transitionDuration, transform: style.transform }
    })
  expect(Number.parseFloat(itemMotion.duration)).toBeLessThan(0.001)
  expect(itemMotion.transform).toBe("none")

  // The pill still restores on upward wheel scroll and on a tap.
  await wheelList(page, -20)
  expect(await pillState(page)).not.toBe("true")
  await wheelList(page, 80)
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

test("BAR-PILL-6-label-contrast: pill and full-bar labels keep >= 7:1 over any content for all six families in light and Black", async ({
  mock,
  openApp,
}) => {
  for (const settings of [
    { label: "light", themeMode: "light" },
    { label: "black", themeMode: "dark", pureBlack: true },
  ]) {
    for (const family of FAMILIES) {
      const page = await openScrollableList(openApp, mock, {
        settings: { ...settings, themeColor: family },
      })
      await page.evaluate(contrastKitInPage)

      // Full bar at the top: active and inactive labels over the bar's 90% fill.
      const full = await labelContrast(page, NAV)
      expect(full.fillAlpha, `${settings.label}/${family}: fill alpha`).toBeGreaterThanOrEqual(0.88)
      expect(full.fillAlpha, `${settings.label}/${family}: fill alpha`).toBeLessThanOrEqual(0.92)
      expect(full.active, `${settings.label}/${family}: active label present`).toBeTruthy()
      expect(full.inactive, `${settings.label}/${family}: inactive label present`).toBeTruthy()
      expect(
        full.active.overWhite,
        `${settings.label}/${family}: active over white`,
      ).toBeGreaterThanOrEqual(7)
      expect(
        full.active.overBlack,
        `${settings.label}/${family}: active over black`,
      ).toBeGreaterThanOrEqual(7)
      expect(
        full.inactive.overWhite,
        `${settings.label}/${family}: inactive over white`,
      ).toBeGreaterThanOrEqual(7)
      expect(
        full.inactive.overBlack,
        `${settings.label}/${family}: inactive over black`,
      ).toBeGreaterThanOrEqual(7)

      // Pill after a wheel-driven shrink: the single label.
      await wheelList(page, 80)
      expect(await pillState(page)).toBe("true")
      const pill = await labelContrast(page, NAV)
      expect(
        pill.pill.overWhite,
        `${settings.label}/${family}: pill over white`,
      ).toBeGreaterThanOrEqual(7)
      expect(
        pill.pill.overBlack,
        `${settings.label}/${family}: pill over black`,
      ).toBeGreaterThanOrEqual(7)
    }
  }
})

test("BAR-PILL-7-programmatic-scroll: a programmatic scrollTop jump never shrinks the bar, a real wheel gesture does", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })

  // scrollTop assignment (scroll restoration, scrollToIndex, anchors) is not a user gesture:
  // it never shrinks the bar.
  await scrollList(page, 300)
  expect(await pillState(page)).not.toBe("true")
  await scrollList(page, 300)
  expect(await pillState(page)).not.toBe("true")
  const keys = await navKeys(page)
  expect(keys.length).toBeGreaterThan(1)

  // A real wheel gesture within the gesture window does shrink it.
  await wheelList(page, 60)
  expect(await pillState(page)).toBe("true")

  // Wait out the gesture window so the next scrolls are unambiguously programmatic.
  await page.waitForTimeout(900)
  // A programmatic jump while the pill is shown is IGNORED: the pill stays (no restore, no
  // re-shrink — the bar state and accumulation are left unchanged).
  await scrollList(page, 400)
  expect(await pillState(page)).toBe("true")
  await scrollList(page, -200)
  expect(await pillState(page)).toBe("true")

  // Only the top zone restores regardless of source: a programmatic jump to the top shows the
  // full bar again.
  await page.evaluate((selector) => {
    document.querySelector(selector).scrollTop = 0
  }, LIST_SCROLLER)
  await settle(page)
  expect(await pillState(page)).not.toBe("true")

  // And a fresh wheel gesture pills it again.
  await wheelList(page, 60)
  expect(await pillState(page)).toBe("true")
})

// Dispatches a touch flick (touchstart/touchmove/touchend) on the scroller, then momentum scroll
// events (scrollTop steps) at the given delays in ms after touchend.
const touchFlickThenMomentum = async (page, stepDelays, delta = 40) => {
  await page.evaluate((selector) => {
    const scroller = document.querySelector(selector)
    const touch = new Touch({ identifier: 1, target: scroller, clientX: 200, clientY: 400 })
    const init = {
      bubbles: true,
      cancelable: true,
      touches: [touch],
      targetTouches: [touch],
      changedTouches: [touch],
    }
    scroller.dispatchEvent(new TouchEvent("touchstart", init))
    scroller.dispatchEvent(new TouchEvent("touchmove", init))
    scroller.dispatchEvent(
      new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        touches: [],
        targetTouches: [],
        changedTouches: [touch],
      }),
    )
  }, LIST_SCROLLER)
  let previousDelay = 0
  for (const delay of stepDelays) {
    await page.waitForTimeout(delay - previousDelay)
    previousDelay = delay
    await page.evaluate(
      ([selector, value]) => {
        document.querySelector(selector).scrollTop += value
      },
      [LIST_SCROLLER, delta],
    )
    await settle(page)
  }
}

test("BAR-PILL-9-touch-momentum: a flick keeps shrinking up to 2s after touchend (no pop-back)", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })
  expect(await pillState(page)).not.toBe("true")

  // Flick, then momentum scroll events at 300ms, 900ms, 1500ms and 2000ms after touchend — all
  // inside the 2.5s momentum window, so they count as user-driven and the bar shrinks.
  await touchFlickThenMomentum(page, [300, 900, 1500, 2000], 40)
  expect(await pillState(page)).toBe("true")

  // Again, checking after every step: once pilled, the bar never pops back to full during the
  // momentum window.
  const page2 = await openScrollableList(openApp, mock, { settings: { themeMode: "dark" } })
  await page2.evaluate((selector) => {
    const scroller = document.querySelector(selector)
    const touch = new Touch({ identifier: 1, target: scroller, clientX: 200, clientY: 400 })
    const init = {
      bubbles: true,
      cancelable: true,
      touches: [touch],
      targetTouches: [touch],
      changedTouches: [touch],
    }
    scroller.dispatchEvent(new TouchEvent("touchstart", init))
    scroller.dispatchEvent(new TouchEvent("touchmove", init))
    scroller.dispatchEvent(
      new TouchEvent("touchend", {
        bubbles: true,
        cancelable: true,
        touches: [],
        targetTouches: [],
        changedTouches: [touch],
      }),
    )
  }, LIST_SCROLLER)
  let sawPill = false
  let previousDelay = 0
  for (const delay of [300, 900, 1500, 2000]) {
    await page2.waitForTimeout(delay - previousDelay)
    previousDelay = delay
    await page2.evaluate(
      ([selector, value]) => {
        document.querySelector(selector).scrollTop += value
      },
      [LIST_SCROLLER, 40],
    )
    await settle(page2)
    const pill = await pillState(page2)
    if (pill === "true") {
      sawPill = true
    } else {
      // Before the threshold is crossed the bar is still full — but once pilled it must stay
      // pilled through the whole momentum window (no pop-back).
      expect(sawPill).toBe(false)
    }
  }
  expect(sawPill).toBe(true)
})

test("BAR-PILL-8-history-no-pill: on /history (no active destination) the bar never pills and every button navigates", async ({
  mock,
  openApp,
}) => {
  const page = await openScrollableList(openApp, mock, {
    path: "/history",
    read: true,
    settings: { themeMode: "dark" },
  })
  const keysBefore = await navKeys(page)
  expect(keysBefore.length).toBeGreaterThan(1)

  // Wheel down: no active destination, so the pill is disabled — the full bar stays.
  await wheelList(page, 120)
  expect(await pillState(page)).not.toBe("true")
  expect(await navKeys(page)).toEqual(keysBefore)
  await expect(page.locator(".compact-nav-label").first()).toBeVisible()

  // Every button still navigates.
  await page.getByTestId("compact-nav-all").click()
  await settle(page)
  await expect(page).toHaveURL(/\/all/)
})
