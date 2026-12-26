import process from "node:process"

import { IPHONE_UA } from "../../../e2e/support/duo.js"
import { expect, test } from "../../../e2e/support/fixtures.js"

import { MATRIX_ROWS } from "./matrix.js"

const FIXED_NOW = process.env.E2E_FIXED_NOW ?? "2026-12-20T22:30:00.000Z"
const TIMEZONE_ID = "Etc/GMT"
const SHOT_OPTIONS = { animations: "disabled", caret: "hide" }

test.use({ essentials: true })

const trackNetwork = (page) => {
  let inflight = 0
  let lastFinishedAt = Date.now()
  const onRequest = () => {
    inflight += 1
  }
  const onDone = () => {
    inflight = Math.max(0, inflight - 1)
    lastFinishedAt = Date.now()
  }
  page.on("request", onRequest)
  page.on("requestfinished", onDone)
  page.on("requestfailed", onDone)
  return async () => {
    await expect
      .poll(() => inflight === 0 && Date.now() - lastFinishedAt >= 80, {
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
  await expect.soft(page).toHaveScreenshot(`${name}.png`, SHOT_OPTIONS)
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

    await mock.dataset("lists")
    const listsApp = await openAt(openApp, row, "/", settings)
    const { page, waitForQuiet } = listsApp
    await expect(page.locator(".home-essentials-item").first()).toBeVisible()
    await shoot(page, waitForQuiet, `${row.slug}--home`)

    await page.goto("/feed/21")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    await shoot(page, waitForQuiet, `${row.slug}--magazine`)

    await page.goto("/all")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    await shoot(page, waitForQuiet, `${row.slug}--all`)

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
    await shoot(page, waitForQuiet, `${row.slug}--title-picker`)

    await page.goto("/sources")
    await expect(page.locator(".sources-category").first()).toBeVisible()
    await shoot(page, waitForQuiet, `${row.slug}--sources`)

    await page.goto("/settings")
    await expect(page.locator(".settings-compact")).toBeVisible()
    await page.locator(".settings-compact-back").first().click({ trial: true })
    await page.locator('[data-settings-tab-key="appearance"]').click()
    await expect(page.locator('[data-settings-panel-key="appearance"]')).toBeVisible()
    await shoot(page, waitForQuiet, `${row.slug}--settings-appearance`)
    await listsApp.context.close()

    await mock.dataset("immersive")
    const storyApp = await openAt(openApp, row, "/all/entry/601", settings)
    await expect(storyApp.page.locator(".article-container .article-body")).toBeVisible()
    await shoot(storyApp.page, storyApp.waitForQuiet, `${row.slug}--story`)
    await storyApp.context.close()

    await mock.dataset("morning")
    const catchUpApp = await openAt(openApp, row, "/catch-up", settings)
    await expect(catchUpApp.page.locator('[data-testid="magazine-page"]').first()).toBeVisible()
    await shoot(catchUpApp.page, catchUpApp.waitForQuiet, `${row.slug}--catch-up`)
    await catchUpApp.context.close()
  })
}
