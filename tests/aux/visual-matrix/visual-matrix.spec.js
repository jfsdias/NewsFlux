import process from "node:process"

import { IPHONE_UA } from "../../../e2e/support/duo.js"
import { expect, test } from "../../../e2e/support/fixtures.js"

import { MATRIX_ROWS, SURFACES } from "./matrix.js"

const FIXED_NOW = process.env.E2E_FIXED_NOW ?? "2026-12-20T22:30:00.000Z"
const TIMEZONE_ID = "Etc/GMT"
const QUIET_MS = 250

// Two equal builds differ in up to 370 pixels of a shot, on the edges of letters and icons, by less
// than a fifth of the colour range. So no pixel may change a lot, and only a few may change a little:
// a surface one step lighter is tens of thousands of them.
const TOLERANCES = [
  { maxDiffPixels: 0, threshold: 0.2 },
  { maxDiffPixels: 1000, threshold: 0 },
]

test.use({ essentials: true })

// Resolves once the page has asked for nothing for a while. A page that leaves takes its unfinished
// requests with it, and not every one of them reports an end.
const trackNetwork = (page) => {
  const inflight = new Set()
  let lastChangeAt = Date.now()
  const onDone = (request) => {
    inflight.delete(request)
    lastChangeAt = Date.now()
  }
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      inflight.clear()
    }
    inflight.add(request)
    lastChangeAt = Date.now()
  })
  page.on("requestfinished", onDone)
  page.on("requestfailed", onDone)
  return async () => {
    await expect
      .poll(() => inflight.size === 0 && Date.now() - lastChangeAt >= QUIET_MS, {
        intervals: [25],
        timeout: 10_000,
      })
      .toBe(true)
  }
}

const waitForSettled = async (page, waitForQuiet) => {
  await waitForQuiet()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.images]
        .filter((image) => {
          if (image.loading !== "lazy") {
            return true
          }
          const rect = image.getBoundingClientRect()
          return (
            rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
          )
        })
        .map((image) => {
          if (image.complete) {
            return image.decode().catch(() => {})
          }
          return new Promise((resolve) => {
            const done = () => resolve()
            image.addEventListener("load", done, { once: true })
            image.addEventListener("error", done, { once: true })
            setTimeout(done, 5000)
          })
        }),
    )
    await new Promise((resolve) => {
      globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))
    })
  })
}

const waitForBoxSteady = async (locator) => {
  let previous = null
  await expect
    .poll(async () => {
      const box = await locator.boundingBox()
      if (!box) {
        return false
      }
      const key = `${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)},${Math.round(box.height)}`
      const settled = key === previous
      previous = key
      return settled
    })
    .toBe(true)
}

const openAt = async (openApp, row, targetPath, settings) => {
  const opened = await openApp({
    path: null,
    width: row.size.width,
    height: row.size.height,
    touch: row.size.touch,
    userAgent: row.size.iPhoneUa ? IPHONE_UA : undefined,
    timezoneId: TIMEZONE_ID,
    settings,
  })
  const waitForQuiet = trackNetwork(opened.page)
  await opened.page.clock.setFixedTime(FIXED_NOW)
  await opened.page.goto(targetPath)
  return { ...opened, waitForQuiet }
}

const shoot = async (page, waitForQuiet, name) => {
  await waitForSettled(page, waitForQuiet)
  for (const tolerance of TOLERANCES) {
    await expect.soft(page).toHaveScreenshot(`${name}.png`, tolerance)
  }
}

for (const row of MATRIX_ROWS) {
  test(row.slug, async ({ mock, openApp }) => {
    const settings = {
      articleListLayout: "editorial",
      language: row.language,
      languageChosen: true,
      markReadBy: "manually",
      markReadOnScroll: false,
      pinnedSources: [21, 25],
      pureBlack: row.theme.pureBlack,
      themeColor: row.accent,
      themeMode: row.theme.themeMode,
    }

    const taken = []
    const take = async (page, waitForQuiet, surface) => {
      taken.push(surface)
      await shoot(page, waitForQuiet, `${row.slug}--${surface}`)
    }

    await mock.dataset("lists")
    const listsApp = await openAt(openApp, row, "/", settings)
    const { page, waitForQuiet } = listsApp
    await expect(page.locator(".home-essentials-item").first()).toBeVisible()
    await take(page, waitForQuiet, "home")

    await page.goto("/feed/21")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    await take(page, waitForQuiet, "magazine")

    await page.goto("/all")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    await take(page, waitForQuiet, "all")

    await page.locator(".list-title-button").click()
    if (row.size.width < 600) {
      await expect(page.locator(".list-title-picker-sheet")).toBeVisible()
      await page.locator(".list-title-picker-sheet .accessible-modal-close-button").click({
        trial: true,
      })
    } else {
      const popup = page.locator(".list-title-picker-popup")
      await expect(popup.locator(".list-title-picker-panel")).toBeVisible()
      await waitForBoxSteady(popup)
    }
    await take(page, waitForQuiet, "title-picker")

    await page.goto("/sources")
    await expect(page.locator(".sources-category").first()).toBeVisible()
    await take(page, waitForQuiet, "sources")

    await page.goto("/settings")
    await expect(page.locator(".settings-compact")).toBeVisible()
    await page.locator(".settings-compact-back").first().click({ trial: true })
    await page.locator('[data-settings-tab-key="appearance"]').click()
    await expect(page.locator('[data-settings-panel-key="appearance"]')).toBeVisible()
    await take(page, waitForQuiet, "settings-appearance")
    await listsApp.context.close()

    await mock.dataset("immersive")
    const storyApp = await openAt(openApp, row, "/all/entry/601", settings)
    await expect(storyApp.page.locator(".article-container .article-body")).toBeVisible()
    await take(storyApp.page, storyApp.waitForQuiet, "story")
    await storyApp.context.close()

    await mock.dataset("morning")
    const catchUpApp = await openAt(openApp, row, "/catch-up", settings)
    await expect(catchUpApp.page.locator('[data-testid="magazine-page"]').first()).toBeVisible()
    await take(catchUpApp.page, catchUpApp.waitForQuiet, "catch-up")
    await catchUpApp.context.close()
    expect(taken).toEqual(SURFACES)
  })
}
