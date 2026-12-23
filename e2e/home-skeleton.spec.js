import { expect, test } from "./support/fixtures.js"

/*
 * HOME-SKEL — the Home's first load has the shape of the Home: what arrives lands where the
 * skeleton stood. Entries are held, the skeleton is measured, then the same places are measured in
 * the loaded Home. Every headline here is invented.
 */

const HEADLINE = "Night ferry timetable returns to the northern harbor"
// Beside its photo the lead title has half the card: this one takes two lines there.
const SHORT_HEADLINE = "Night ferries return to port"
const SETTINGS = { markReadBy: "manually", themeMode: "dark" }
// The open iPhone Duo is told apart by its user agent: a synthetic fold sits on its crease.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1"

const PHOTO = ".grid-card-media"
const ROW = ".home-highlights .home-row"

const box = async (locator) => {
  const rect = await locator.first().boundingBox()
  expect(rect).not.toBeNull()
  return rect
}

// Chromium has the Viewport Segments API; the synthetic fold is for a browser without it.
const hideSegmentsApi = () =>
  Object.defineProperty(globalThis, "viewport", { configurable: true, value: undefined })

// Opens Home with the entries held back; `release` lets them through.
const openHeld = async (openApp, options, { essentials = false, headline = HEADLINE } = {}) => {
  const opened = await openApp({ path: null, touch: true, settings: SETTINGS, ...options })
  const { context, page } = opened
  if (options.userAgent) {
    await context.addInitScript(hideSegmentsApi)
  }
  if (essentials) {
    await context.addInitScript(() => localStorage.setItem("home-essentials-enabled", "1"))
  }
  let release
  const gate = new Promise((resolve) => (release = resolve))
  await page.route(/\/v1\/(.*\/)?entries(\?.*)?$/u, async (route) => {
    await gate
    const response = await route.fetch()
    const body = await response.json()
    const entries = body.entries.map((entry) => ({ ...entry, title: `${headline} ${entry.id}` }))
    await route.fulfill({ response, json: { ...body, entries } })
  })
  await page.goto("/")
  await expect(page.locator(".home-state-loading")).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return { ...opened, release }
}

// One announcement, nothing to tab to or navigate by, and nothing past the window's edge.
const expectQuietSkeleton = async (page) => {
  await expect(page.locator('.home-editorial-content [role="status"]')).toHaveCount(1)
  const skeleton = page.locator(".home-state-loading")
  await expect(skeleton).toHaveAttribute("aria-busy", "true")
  await expect(
    skeleton.locator("a, button, input, summary, [tabindex], section, h2, h3, ul, ol, li"),
  ).toHaveCount(0)
  const past = await skeleton.evaluate((node) => [
    ...[node, ...node.querySelectorAll("*")]
      .filter((child) => child.getBoundingClientRect().right > innerWidth)
      .map((child) => `${child.className} ${child.getBoundingClientRect().right}`),
    ...(document.documentElement.scrollWidth > innerWidth ? ["page"] : []),
  ])
  expect(past).toEqual([])
}

const expectSamePlaces = async (openApp, options, headline = HEADLINE) => {
  const { page, errors, release } = await openHeld(openApp, options, { headline })
  await expectQuietSkeleton(page)
  const skeleton = page.locator(".home-state-loading")
  const photo = await box(skeleton.locator(PHOTO))
  const row = await box(skeleton.locator(ROW))
  expect(photo.height).toBeGreaterThan(100)

  release()
  await expect(skeleton).toHaveCount(0)
  const title = page.locator(".home-highlight-card .grid-card-title")
  await expect(title).toContainText(headline)
  // The measure below assumes the usual two-line headline.
  const lines = await title.evaluate((node) =>
    Math.round(
      node.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(node).lineHeight),
    ),
  )
  expect(lines).toBe(2)
  await expect(async () => {
    const loadedPhoto = await box(page.locator(`.home-highlights ${PHOTO}`))
    const loadedRow = await box(page.locator(ROW))
    expect(Math.abs(loadedPhoto.y - photo.y)).toBeLessThanOrEqual(2)
    expect(Math.abs(loadedPhoto.height - photo.height)).toBeLessThanOrEqual(2)
    expect(Math.abs(loadedRow.y - row.y)).toBeLessThanOrEqual(2)
  }).toPass()
  expect(errors).toEqual([])
  return page
}

test("HOME-SKEL-1-420: the phone's skeleton stands where Home will land", async ({ openApp }) => {
  const phone = { width: 420, height: 912 }
  await expectSamePlaces(openApp, phone)

  const { page, errors, release } = await openHeld(openApp, phone, { essentials: true })
  await expectQuietSkeleton(page)
  const card = await box(page.locator(".home-state-loading .home-essentials-card"))
  release()
  await expect(page.locator(".home-state-loading")).toHaveCount(0)
  await expect(async () => {
    const loaded = await box(page.locator(".home-essentials-card"))
    expect(Math.abs(loaded.y - card.y)).toBeLessThanOrEqual(2)
  }).toPass()
  expect(errors).toEqual([])
})

test("HOME-SKEL-2-951: the open Duo's skeleton keeps the two pages", async ({ openApp }) => {
  const page = await expectSamePlaces(openApp, {
    width: 951,
    height: 669,
    userAgent: IPHONE_UA,
  })
  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
})

test("HOME-SKEL-3-616: the medium window's skeleton puts the photo beside the text", async ({
  openApp,
}) => {
  await expectSamePlaces(openApp, { width: 616, height: 816 }, SHORT_HEADLINE)
  await expectSamePlaces(openApp, { width: 466, height: 678 })
})
