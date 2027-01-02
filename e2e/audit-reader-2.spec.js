import { mkdirSync } from "node:fs"
import process from "node:process"

import { cards } from "./support/app.js"
import { IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * AUDIT-READER, second round — defects a design audit found on the owner's devices:
 *  11. The summary sheet keeps its buttons whole at its foot; only the text above them scrolls.
 *  12. A Catch up page holds only cards that fit whole; the rest goes to the next page.
 *  13. Settings › Sources follows the width of its own pane, not of the window.
 *  14. One icon for "Mark as read", one for "Mark as unread", one for "Mark all as read".
 *  15. The book means Catch up everywhere; the circled check does not.
 *  16. Nothing but the screen and the text cuts Catch up's pages again: not the footer, not a new
 *      measurement; and a headline that changed is measured again.
 */

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
// Set AUDIT_SCREENSHOTS to a folder to keep a picture of each state there.
const SHOTS = process.env.AUDIT_SCREENSHOTS

const DEVICES = {
  "iphone-air": { width: 420, height: 912, insets: { bottom: 34 } },
  "duo-closed": { width: 466, height: 678, insets: { right: 84 }, userAgent: IPHONE_UA },
  // The iPhone's user agent gives the open Duo its fold.
  "duo-open": { width: 951, height: 669, insets: { right: 84, bottom: 34 }, userAgent: IPHONE_UA },
  "fold-closed": { width: 475, height: 751, insets: {} },
  "fold-open": { width: 933, height: 704, insets: {} },
}

// Headlines as long as the longest a real source sends.
const LONG_TAIL =
  ", and the neighbours who have watched it happen for forty years explain why the whole town is now arguing about what comes next"

// Headlines as long as most of the owner's sources write them.
const USUAL_TITLES = [
  "The government announces a new set of measures to hold food prices and promises results by March",
  "Heavy rain floods streets by the harbour and leaves whole districts without power for a second night",
  "The central bank keeps its rate and says that cuts should only come back in the second half",
  "A study of 40 thousand people links irregular sleep to a higher risk of heart disease",
  "Prices fall for a fifth day",
  "What is known about the crash between a coach and a lorry that closed the coast road overnight",
  "The town's club comes from behind to win the derby and leads the league with three rounds to go",
]

const settle = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    // Let the transitions end, but no longer than a moment: a looping hint never does.
    await Promise.race([
      Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ])
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })

const shot = async (page, name) => {
  if (!SHOTS) {
    return
  }
  mkdirSync(SHOTS, { recursive: true })
  await settle(page)
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

const setInsets = async (page, insets) => {
  const client = await page.context().newCDPSession(page)
  await client.send("Emulation.setSafeAreaInsetsOverride", { insets })
}

// Text at 200%, as a phone's own text size does it: every font, the ones set in pixels too.
const enlarge = (page) =>
  page.evaluate(() => {
    const sizes = [...document.querySelectorAll("body *")].map((node) => {
      const { fontSize, lineHeight } = getComputedStyle(node)
      return [node, Number.parseFloat(fontSize), Number.parseFloat(lineHeight)]
    })
    for (const [node, fontSize, lineHeight] of sizes) {
      node.style.setProperty("font-size", `${fontSize * 2}px`, "important")
      if (!Number.isNaN(lineHeight)) {
        node.style.setProperty("line-height", `${lineHeight * 2}px`, "important")
      }
    }
  })

const changeTitles = async (page, titleOf) => {
  await page.route(/\/v1\/entries/u, async (route) => {
    if (route.request().method() !== "GET") {
      return route.continue()
    }
    const response = await route.fetch()
    const body = await response.json()
    for (const entry of body.entries ?? []) {
      entry.title = titleOf(entry)
    }
    await route.fulfill({ response, json: body })
  })
}

const openCatchUp = async (openApp, mock, device, { settings = {}, long = false } = {}) => {
  await mock.dataset("morning")
  const { insets, ...screen } = DEVICES[device]
  const app = await openApp({
    path: "",
    ...screen,
    touch: true,
    provisionedApiKey: AI_BUILD,
    settings: { markReadBy: "manually", themeMode: "dark", ...settings },
  })
  await setInsets(app.page, insets)
  if (long) {
    await changeTitles(app.page, ({ title }) => `${title}${LONG_TAIL}`)
  }
  return app
}

// ---------------------------------------------------------------------------------------------
// 11. The summary sheet

const SUMMARY_PARAGRAPH =
  "Two early boats now carry the shift workers across the canal, and the bridge stays shut until the spring. The company says the timetable will be reviewed after the first month. "

const catalog = {
  schema_version: "1",
  default_model_id: "s5-free",
  profile_version: "summary-profile-v1",
  default_profile: {},
  models: [
    {
      id: "s5-free",
      label: "S5",
      provider: "LiteLLM",
      available: true,
      unavailable_reason: null,
      requires_paid_authorization: false,
      pricing: {
        status: "operator_declared_zero",
        input_usd_per_million: "0",
        output_usd_per_million: "0",
      },
      limits: {
        max_input_tokens: 4096,
        max_output_tokens: 2048,
        requests_per_minute: 5,
        timeout_seconds: 25,
      },
      notices: ["ARTICLE_SENT_TO_MODEL_PROVIDER"],
    },
  ],
}

// On a build with summaries the sheet shows a long one; without them it says why it has none, under
// a long headline. Either way there is more to read than the sheet holds at 200%.
const answerAi = async (page) => {
  await page.route("**/api/ai/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/models")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(catalog),
      })
    }
    const request = JSON.parse(route.request().postData() ?? "{}")
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        request_id: request.request_id,
        entry_id: Number(path.match(/entries\/(\d+)/u)?.[1]),
        schema_version: "2",
        status: "complete",
        content_scope: "full",
        summary: SUMMARY_PARAGRAPH.repeat(4),
        summary_paragraph_ids: ["p1"],
        key_points: [{ text: "The first boat leaves before dawn.", paragraph_ids: ["p1"] }],
        limitations: [],
        facts: [],
        implications: [],
        action_points: [],
        open_questions: [],
        profile: request.profile,
        provenance: {
          content_origin: "ORIGINAL_MINIFLUX",
          content_fingerprint: "a".repeat(64),
          provider_id: "litellm",
          model_id: request.model_id,
          effective_model_id: "synthetic-s5-free",
          prompt_version: "editorial-summary-v2-profile-litellm",
          profile_version: "summary-profile-v1",
          fallback_used: false,
        },
      }),
    })
  })
}

// Every control at the sheet's foot: whole, above the bottom inset, inside the sheet, and the thing
// a finger at its corners and middle would touch.
const footReport = (page) =>
  page.evaluate(async () => {
    const sheet = document.querySelector(".summary-sheet-wrap .arco-modal")
    const probe = document.createElement("div")
    probe.style.cssText = "position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px)"
    document.body.append(probe)
    const bottomLimit = innerHeight - probe.getBoundingClientRect().height
    probe.remove()
    const box = sheet.getBoundingClientRect()
    return [...sheet.querySelectorAll(".summary-sheet__button")].map((button) => {
      const rect = button.getBoundingClientRect()
      const points = [
        [rect.left + 14, rect.top + 4],
        [rect.right - 14, rect.bottom - 4],
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
      ]
      return {
        name: button.textContent,
        whole:
          rect.top >= Math.max(0, box.top) - 0.5 &&
          rect.bottom <= Math.min(box.bottom, bottomLimit) + 0.5 &&
          rect.left >= box.left - 0.5 &&
          rect.right <= box.right + 0.5,
        hit: points.every(([x, y]) => button.contains(document.elementFromPoint(x, y))),
        height: Math.round(rect.height),
        top: Math.round(rect.top),
        textFits:
          button.scrollWidth <= button.clientWidth + 1 &&
          button.scrollHeight <= button.clientHeight + 1,
      }
    })
  })

// Scrolls whatever holds the sheet's text to its end; says whether there was anything to scroll.
const scrollSheetText = (page) =>
  page.evaluate(() => {
    const sheet = document.querySelector(".summary-sheet-wrap .arco-modal")
    let scrolled = false
    for (const node of [sheet, ...sheet.querySelectorAll("*")]) {
      const { overflowY } = getComputedStyle(node)
      if (/auto|scroll/u.test(overflowY) && node.scrollHeight > node.clientHeight + 1) {
        node.scrollTop = node.scrollHeight
        scrolled = true
      }
    }
    return scrolled
  })

const expectFoot = async (page, label) => {
  const report = await footReport(page)
  expect(report, label).toHaveLength(2)
  for (const button of report) {
    const where = `${label}: ${button.name} ${JSON.stringify(button)}`
    expect(button.whole, where).toBe(true)
    expect(button.hit, where).toBe(true)
    expect(button.textFits, where).toBe(true)
    expect(button.height, where).toBeGreaterThanOrEqual(44)
  }
  return report
}

for (const device of Object.keys(DEVICES)) {
  test(`AUDIT-READER-11-${device}: the summary sheet keeps Read and Save whole at its foot`, async ({
    mock,
    openApp,
  }) => {
    for (const language of ["en-US", "pt-BR"]) {
      const { context, page, errors } = await openCatchUp(openApp, mock, device, {
        long: true,
        settings: { language },
      })
      await answerAi(page)
      await page.goto("/catch-up")
      await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
      await page.keyboard.press("s")
      const sheet = page.locator(".summary-sheet-wrap .arco-modal")
      await expect(sheet.locator(".summary-sheet__button")).toHaveCount(2)
      if (AI_BUILD) {
        await expect(sheet).toContainText("Two early boats")
      }
      await settle(page)
      await shot(page, `B4-${device}-${language}`)
      const [read, save] = await expectFoot(page, `${language} 100%`)
      expect(read.top, "side by side where they fit").toBe(save.top)

      await enlarge(page)
      await settle(page)
      await shot(page, `B4-${device}-${language}-200`)
      await expectFoot(page, `${language} 200%`)
      expect(await scrollSheetText(page), "the text scrolls").toBe(true)
      const text = sheet.locator(".summary-sheet__body")
      // Not every browser gives a text that scrolls the focus by itself.
      await expect(text).toHaveAttribute("tabindex", "0")
      await text.focus()
      // A key pressed while the last scroll still glides is lost: press it until it has arrived.
      for (const [key, end] of [
        ["Home", 0],
        ["End", await text.evaluate((node) => node.scrollHeight - node.clientHeight)],
      ]) {
        await expect(async () => {
          await page.keyboard.press(key)
          await expect
            .poll(() => text.evaluate((node) => node.scrollTop), { timeout: 1000 })
            .toBeCloseTo(end, -1)
        }, `${key} scrolls the text`).toPass()
      }
      await expectFoot(page, `${language} 200%, scrolled to the end`)
      expect(errors).toEqual([])
      // One open page at a time: the variants share one mock, and a page left open can write to it.
      await context.close()
    }
  })
}

// ---------------------------------------------------------------------------------------------
// 12. Catch up pages

const STORIES = 22

// Catch up at 200%, from its first paint.
const largeText = (page) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent =
        "html { font-size: 200% !important } .mag-headline, .mag-headline * { font-size: 34px !important; line-height: 42px !important } .mag-eyebrow, .mag-eyebrow *, .mag-lead-excerpt, .mag-lead-meta *, .mag-page-indicator, .morning-undo-toast * { font-size: 26px !important; line-height: 36px !important }"
      document.head.append(style)
    })
  })

// What the page on show holds, and whether each card is whole.
const pageReport = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".mag-page")].map((node) => {
      const box = node.getBoundingClientRect()
      const stage = node.closest(".mag-stage").getBoundingClientRect()
      const bottom = Math.min(box.bottom, stage.bottom)
      const stories = [...node.querySelectorAll(".mag-story")]
      return {
        ids: stories.map((story) => Number(story.dataset.entryId)),
        cut: stories
          .filter((story) => {
            const rect = story.getBoundingClientRect()
            return (
              rect.bottom > bottom + 1 ||
              rect.top < box.top - 1 ||
              story.scrollHeight > story.clientHeight + 1
            )
          })
          .map((story) => Number(story.dataset.entryId)),
        scrolls: node.scrollHeight > node.clientHeight + 1,
        height: stage.height,
        // Where the last card of the row ends short of the page's own edge.
        hole: stories.length > 1 && box.right - stories.at(-1).getBoundingClientRect().right > 1,
      }
    }),
  )

// Leafs through the whole session, a page at a time (two on the open book). A read story keeps its
// place, so the pages stay as they are.
const walkPages = async (page) => {
  // No page-turn animation: a page is measured where it rests.
  await page.addStyleTag({ content: ".mag-turn { animation: none !important }" })
  await settle(page)
  const seen = []
  const indicator = page.getByTestId("magazine-indicator").first()
  const label = await indicator.textContent()
  const total = Number(label.match(/\/ (\d+)/u)[1])
  while (seen.length < total) {
    await expect(page.locator(".mag-page").first()).toHaveAttribute(
      "data-page-index",
      String(seen.length),
    )
    seen.push(...(await pageReport(page)))
    await page.keyboard.press("ArrowRight")
  }
  await expect(page.locator(".morning-caught-up")).toBeVisible()
  return { seen, total }
}

const expectWholePages = (seen, label) => {
  const ids = seen.flatMap((report) => report.ids)
  expect(new Set(ids).size, `${label}: every story has one page`).toBe(STORIES)
  expect(ids, `${label}: no story twice`).toHaveLength(STORIES)
  // Every page has the same height, whatever its footer says.
  const heights = seen.map(({ height }) => Math.round(height))
  expect(new Set(heights).size, `${label}: ${heights.join(" ")}`).toBe(1)
  for (const [index, report] of seen.entries()) {
    const where = `${label}, page ${index + 1} of ${seen.length} (${report.ids.join(" ")})`
    // Only a card taller than the page on its own makes a page scroll.
    if (report.ids.length > 1) {
      expect(report.cut, where).toEqual([])
      expect(report.scrolls, where).toBe(false)
    }
  }
}

for (const device of Object.keys(DEVICES)) {
  test(`AUDIT-READER-12-${device}: a Catch up page holds only whole cards`, async ({
    mock,
    openApp,
  }) => {
    const variants = [
      { id: "short", long: false, language: "en-US" },
      { id: "long-en", long: true, language: "en-US" },
      { id: "long-pt", long: true, language: "pt-BR" },
      { id: "long-200", long: true, language: "en-US", large: true },
    ]
    for (const { id, language, large, long } of variants) {
      const { context, page, errors } = await openCatchUp(openApp, mock, device, {
        long,
        settings: { language },
      })
      if (large) {
        await largeText(page)
      }
      await page.goto("/catch-up")
      await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
      await settle(page)
      await shot(page, `B7-${device}-${id}`)
      const { seen, total } = await walkPages(page)
      expect(seen).toHaveLength(total)
      expectWholePages(seen, id)
      expect(errors).toEqual([])
      // One open page at a time: the variants share one mock, and turning pages marks its stories
      // read. Once on GitHub the second variant found all 22 already read after the reset.
      await context.close()
    }
  })
}

test("AUDIT-READER-12-usual: with headlines of the usual length the open Fold's pages stay full, no hole", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openCatchUp(openApp, mock, "fold-open")
  await changeTitles(page, ({ id }) => USUAL_TITLES[id % USUAL_TITLES.length])
  await page.goto("/catch-up")
  await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
  await settle(page)
  const { seen, total } = await walkPages(page)
  expectWholePages(seen, "usual")
  // Three sections of 8, 7 and 7 stories, five to a page at most: two pages each at the very least.
  expect(total).toBeLessThanOrEqual(7)
  expect(seen.filter(({ hole }) => hole)).toEqual([])
  expect(errors).toEqual([])
})

// ---------------------------------------------------------------------------------------------
// 16. What cuts the pages again

const LONG_FOLDER = "Shipping lanes, night ferries and coastal reconstruction works"

const renamed = (category) => (category?.id === 12 ? { ...category, title: LONG_FOLDER } : category)

// The second folder gets a name of several lines.
const renameFolder = (page) =>
  page.route(/\/v1\/(categories|feeds|entries)(\?.*)?$/u, async (route) => {
    if (route.request().method() !== "GET") {
      return route.fallback()
    }
    const response = await route.fetch()
    const body = await response.json()
    const json = Array.isArray(body)
      ? body.map((item) =>
          item.category ? { ...item, category: renamed(item.category) } : renamed(item),
        )
      : {
          ...body,
          entries: body.entries?.map((entry) => ({
            ...entry,
            feed: { ...entry.feed, category: renamed(entry.feed.category) },
          })),
        }
    await route.fulfill({ response, json })
  })

const shownPage = (page) =>
  page.evaluate(() => ({
    index: document.querySelector(".mag-page").dataset.pageIndex,
    ids: [...document.querySelectorAll(".mag-page .mag-story")].map(
      (story) => story.dataset.entryId,
    ),
    height: document.querySelector(".mag-stage").getBoundingClientRect().height,
  }))

for (const device of ["duo-closed", "duo-open"]) {
  test(`AUDIT-READER-16-footer-${device}: at 200% neither the undo message nor a longer folder name cuts the pages again`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openCatchUp(openApp, mock, device)
    await renameFolder(page)
    await largeText(page)
    await page.goto("/catch-up")
    await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
    await settle(page)
    const first = await shownPage(page)
    // Straight to the folder with the long name (nothing is marked, so there is no message yet).
    await page.locator(".morning-chip", { hasText: LONG_FOLDER }).click()
    const indicator = page.getByTestId("magazine-indicator").first()
    await expect(indicator).toContainText(LONG_FOLDER)
    await settle(page)
    const long = await shownPage(page)
    expect(long.height).toBe(first.height)

    // The undo message comes over the indicator, and goes again.
    await page.keyboard.press("ArrowRight")
    const toast = page.getByTestId("morning-undo-toast")
    await expect(toast).toBeVisible()
    await settle(page)
    const covered = await shownPage(page)
    expect(covered.height).toBe(first.height)
    expect(covered.ids.filter((id) => long.ids.includes(id))).toEqual([])
    await shot(page, `B7-${device}-footer-toast`)
    await expect(toast).toBeHidden({ timeout: 8000 })
    await settle(page)
    expect(await shownPage(page)).toEqual(covered)

    await page.locator(".morning-chip").first().click()
    await expect(page.locator(".mag-page").first()).toHaveAttribute("data-page-index", first.index)
    const { seen } = await walkPages(page)
    expectWholePages(seen, "a long folder name")
    expect(errors).toEqual([])
  })
}

test("AUDIT-READER-16-fonts: a font that comes late leaves the page on show, its focus and scroll as they were", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openCatchUp(openApp, mock, "duo-open", { long: true })
  await page.goto("/catch-up")
  await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
  await settle(page)
  // The last pages: a cut with more stories on a page would have no page of this number.
  const indicator = page.getByTestId("magazine-indicator").first()
  const label = await indicator.textContent()
  const total = Number(label.match(/\/ (\d+)/u)[1])
  for (let left = 2; left < total; left += 2) {
    await page.keyboard.press("ArrowRight")
  }
  await settle(page)
  const before = await shownPage(page)
  expect(Number(before.index)).toBeGreaterThanOrEqual(total - 2)

  const link = page.locator(".mag-page .mag-story-link").first()
  await link.focus()
  const kept = await page.evaluate(async () => {
    const story = document.activeElement
    const gone = []
    const observer = new MutationObserver((changes) => {
      for (const { removedNodes } of changes) {
        gone.push(...[...removedNodes].filter((node) => node.contains(story)))
      }
    })
    observer.observe(document.querySelector(".morning-edition"), { childList: true, subtree: true })
    document.fonts.dispatchEvent(new Event("loadingdone"))
    await new Promise((resolve) => setTimeout(resolve, 300))
    observer.disconnect()
    return { gone: gone.length, focused: document.activeElement === story && story.isConnected }
  })
  expect(kept).toEqual({ gone: 0, focused: true })
  expect(await shownPage(page)).toEqual(before)
  expect(errors).toEqual([])
})

test("AUDIT-READER-16-headline: a headline that a refresh made longer is measured again, and no card is cut", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openCatchUp(openApp, mock, "iphone-air")
  let grown = false
  await changeTitles(page, ({ title }) => (grown ? `${title}${LONG_TAIL}` : title))
  await page.goto("/catch-up")
  await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
  await settle(page)
  const [before] = await pageReport(page)
  expect(before.ids.length).toBeGreaterThan(1)

  grown = true
  const answer = page.waitForResponse(/\/v1\/entries/u)
  await page.keyboard.press("r")
  await answer
  await expect(page.getByTestId("magazine-lead").first()).toContainText("arguing about")
  const { seen } = await walkPages(page)
  expectWholePages(seen, "after the refresh")
  expect(errors).toEqual([])
})

// ---------------------------------------------------------------------------------------------
// 13. Settings › Sources

const openSources = async (openApp, { insets = {}, ...size }, { language = "en-US" } = {}) => {
  const app = await openApp({
    path: "",
    ...size,
    touch: true,
    settings: { themeMode: "dark", language },
  })
  await setInsets(app.page, insets)
  await app.page.goto("/settings")
  await app.page.locator('[data-settings-tab-key="feeds"]').first().click()
  await expect(app.page.locator(".feed-table tbody tr").first()).toBeVisible()
  await settle(app.page)
  return app
}

// Text that does not fit its box, controls past the pane or under 44px, and headings that touch.
const paneReport = (page) =>
  page.evaluate(() => {
    const table = document.querySelector(".feed-table")
    const pane = table.closest(".settings-compact-panel, .arco-tabs-content-item, .settings-modal")
    const paneBox = pane.getBoundingClientRect()
    const bar = document.querySelector(".feed-table-action-bar")
    const input = bar.querySelector(".search-input input")
    const canvas = document.createElement("canvas").getContext("2d")
    canvas.font = getComputedStyle(input).font
    const controls = [
      ...bar.querySelectorAll("button, .arco-input-group-addbefore .arco-select-view"),
      input.closest(".arco-input-group"),
      ...table.querySelectorAll("tbody button"),
      ...table.querySelectorAll("tbody .arco-table-checkbox label, tbody td label.arco-checkbox"),
    ].filter((node) => node.getClientRects().length > 0)
    const headings = [...table.querySelectorAll("thead th")]
      .filter((node) => node.getClientRects().length > 0 && node.textContent.trim())
      .map((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getBoundingClientRect()
      })
    const rows = [...table.querySelectorAll("tbody tr")].map((row) => {
      const cells = [...row.querySelectorAll("td")].filter(
        (cell) => cell.getClientRects().length > 0,
      )
      return {
        parts: cells.map((cell) => cell.textContent.trim()).filter(Boolean).length,
        outside: cells.filter((cell) => {
          const rect = cell.getBoundingClientRect()
          return rect.left < paneBox.left - 1 || rect.right > paneBox.right + 1
        }).length,
        cut: cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length,
      }
    })
    return {
      paneWidth: Math.round(paneBox.width),
      placeholderFits: canvas.measureText(input.placeholder).width <= input.clientWidth + 1,
      small: controls
        .filter((node) => {
          const rect = node.getBoundingClientRect()
          return rect.width < 43.5 || rect.height < 43.5
        })
        .map((node) => node.getAttribute("aria-label") || node.textContent || node.className),
      outside: controls
        .filter((node) => {
          const rect = node.getBoundingClientRect()
          return rect.left < paneBox.left - 1 || rect.right > paneBox.right + 1
        })
        .map((node) => node.getAttribute("aria-label") || node.textContent || node.className),
      headingsTouch: headings.some((a, i) =>
        headings.some(
          (b, j) =>
            j > i &&
            Math.abs(a.top - b.top) < a.height &&
            a.right + 4 > b.left &&
            b.right + 4 > a.left,
        ),
      ),
      rows,
      sideways: [...pane.querySelectorAll("*")]
        .filter(
          (node) =>
            /auto|scroll/u.test(getComputedStyle(node).overflowX) &&
            node.scrollWidth > node.clientWidth + 1,
        )
        .map((node) => node.className),
    }
  })

const expectSourceRows = async (page, label) => {
  const report = await paneReport(page)
  const where = `${label} ${JSON.stringify(report)}`
  expect(report.placeholderFits, where).toBe(true)
  expect(report.small, where).toEqual([])
  expect(report.outside, where).toEqual([])
  expect(report.headingsTouch, where).toBe(false)
  expect(report.sideways, where).toEqual([])
  expect(report.rows.length, where).toBeGreaterThan(0)
  for (const row of report.rows) {
    // Name, folder, last check and actions.
    expect(row.parts, where).toBeGreaterThanOrEqual(3)
    expect(row.outside, where).toBe(0)
    expect(row.cut, where).toBe(0)
  }
}

for (const device of ["duo-open", "fold-open"]) {
  test(`AUDIT-READER-13-${device}: in a narrow pane each source is a row, nothing cut`, async ({
    openApp,
  }) => {
    for (const language of ["en-US", "pt-BR"]) {
      const { page, errors } = await openSources(openApp, DEVICES[device], { language })
      await shot(page, `B8-${device}-${language}`)
      await page.locator(".feed-table-action-bar").evaluate((node) => node.scrollIntoView())
      await shot(page, `B8-${device}-${language}-table`)
      await expectSourceRows(page, `${language} 100%`)
      // The row's own menu still answers.
      await page.locator(".feed-table tbody .feed-more-action").first().click()
      await expect(page.locator(".feed-row-action-menu")).toBeVisible()
      // And the source's name: the row a finger has been on lays nothing over it. The same button
      // closes the menu; Escape would close the whole Settings sheet.
      await page.locator(".feed-table tbody .feed-more-action").first().click()
      await expect(page.locator(".feed-row-action-menu")).toBeHidden()
      const name = page.locator(".feed-table tbody a").first()
      const href = await name.getAttribute("href")
      await name.tap()
      await expect(page).toHaveURL(new RegExp(`${href}$`, "u"))
      expect(errors).toEqual([])
    }
  })
}

test("AUDIT-READER-13-wide: a wide pane keeps the table, a narrow one in the same window does not", async ({
  openApp,
}) => {
  const { page, errors } = await openSources(openApp, { width: 1440, height: 900 })
  const table = page.locator(".feed-table table")
  await expect(table).toHaveCSS("display", "table")
  await shot(page, "B8-desktop")
  // The same window, a narrower pane: the pane decides.
  await page.locator(".feed-table-action-bar").evaluate((node) => {
    node.closest(".feed-list").style.width = "390px"
  })
  await expect(table).not.toHaveCSS("display", "table")
  expect(errors).toEqual([])

  // The desktop dialog at its narrowest, with a mouse: the page stays over the table's 640px even
  // when a scrollbar takes 15px of it (headless scrollbars take none).
  const mouse = await openApp({ path: "/settings", width: 993, height: 768 })
  await mouse.page.locator('[data-settings-tab-key="feeds"]').click()
  await expect(mouse.page.locator(".feed-table tbody tr").first()).toBeVisible()
  for (const width of [993, 1024, 1280]) {
    await mouse.page.setViewportSize({ width, height: 768 })
    await expect
      .poll(
        () => mouse.page.locator(".feed-list").evaluate((node) => node.offsetWidth),
        `${width}px`,
      )
      .toBeGreaterThanOrEqual(656)
  }
  expect(mouse.errors).toEqual([])
})

// ---------------------------------------------------------------------------------------------
// 14. One icon language for read and unread

const icon = (name) => new RegExp(String.raw`\barco-icon-${name}\b`, "u")
const READ_ICON = icon("check-circle")
const UNREAD_ICON = icon("record")

const expectIcon = async (locator, pattern) => {
  await expect(locator.locator("svg.arco-icon").last()).toHaveClass(pattern)
}

const openImmersive = async (openApp, mock, size) => {
  await mock.dataset("immersive")
  return openApp({
    path: "/all/entry/601",
    ...size,
    touch: true,
    settings: { markReadBy: "manually", showStatus: "all", themeMode: "dark" },
  })
}

test.describe("first-run reader", () => {
  test.use({ readerCoach: true })

  test("AUDIT-READER-14-rail: the reader's rail, More sheet and coach mark name read with its icon, no red cross", async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openImmersive(openApp, mock, { width: 951, height: 669 })
    const coach = page.getByTestId("reader-coach")
    await expect(coach).toBeVisible()
    const coached = coach.locator('[data-action="status"]')
    await expectIcon(coached, READ_ICON)
    await expect(coach.locator('[data-tone="dismiss"]')).toHaveCount(0)
    await page.getByTestId("reader-coach-skip").click()

    const status = page.getByTestId("reader-rail").locator('[data-action="status"]')
    await expect(status).toHaveAccessibleName("Mark read")
    await expectIcon(status, READ_ICON)
    await expect(status).not.toHaveAttribute("data-tone", /.*/u)
    await shot(page, "B9-rail-unread")
    await status.click()
    await expect(status).toHaveAccessibleName("Mark unread")
    await expectIcon(status, UNREAD_ICON)
    expect(errors).toEqual([])
  })
})

test("AUDIT-READER-14-reader-menus: the reader's More sheet and menu use the same two icons", async ({
  mock,
  openApp,
}) => {
  // The phone's More sheet.
  const phone = await openImmersive(openApp, mock, { width: 420, height: 912 })
  await phone.page.getByRole("button", { name: "More actions", exact: true }).click()
  const dialog = phone.page.getByRole("dialog")
  const inSheet = (name) => dialog.getByRole("button", { name, exact: true })
  await expectIcon(inSheet("Mark as read"), READ_ICON)
  await shot(phone.page, "B9-more-sheet")
  await inSheet("Mark as read").click()
  await phone.page.getByRole("button", { name: "More actions", exact: true }).click()
  await expectIcon(inSheet("Mark as unread"), UNREAD_ICON)
  expect(phone.errors).toEqual([])

  // The classic reader's "…" menu on a wide screen.
  await mock.reset()
  const wide = await openApp({
    path: "/all/entry/3",
    width: 1440,
    height: 900,
    settings: { markReadBy: "manually", showStatus: "all", immersiveReader: false },
  })
  const more = wide.page
    .locator(".article-container")
    .getByRole("button", { name: "More actions", exact: true })
  await more.click()
  const item = wide.page.getByRole("menuitem", { name: "Mark as read" })
  await expectIcon(item, READ_ICON)
  await shot(wide.page, "B9-reader-menu")
  await item.click()
  await more.click()
  await expectIcon(wide.page.getByRole("menuitem", { name: "Mark as unread" }), UNREAD_ICON)
  expect(wide.errors).toEqual([])
})

test.describe("first-run tour", () => {
  test.use({ appTour: true })

  test("AUDIT-READER-14-rows: the row menu, the swipe and the tour use the same two icons", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({
      path: "/all",
      width: 466,
      height: 932,
      touch: true,
      settings: { showStatus: "all", themeMode: "dark" },
    })
    const tour = page.getByTestId("app-tour")
    await expect(tour).toBeVisible()
    await expect(tour.locator(".arco-icon-check-circle")).toHaveCount(1)
    await expect(tour.locator(".arco-icon-minus-circle")).toHaveCount(0)
    await shot(page, "B9-tour")
    await page.keyboard.press("Escape")
    await expect(tour).toHaveCount(0)

    const shell = page
      .locator(".article-entry-card-shell.entry-swipe-enabled")
      .filter({ has: page.locator("a.article-entry.unread") })
      .first()
    const id = await shell.locator("a.article-entry").getAttribute("data-entry-id")
    const row = page.locator(
      `.article-entry-card-shell:has(a.article-entry[data-entry-id="${id}"])`,
    )
    const swipeAndCheck = async (pattern, name) => {
      const box = await row.boundingBox()
      const from = { x: box.x + box.width - 48, y: box.y + box.height / 2 }
      const client = await page.context().newCDPSession(page)
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ id: 1, ...from }],
      })
      for (let step = 1; step <= 8; step += 1) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ id: 1, x: from.x - step * 22, y: from.y }],
        })
        await page.waitForTimeout(20)
      }
      await expectIcon(row.locator(".entry-swipe-indicator"), pattern)
      await shot(page, name)
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await client.detach()
      await expect(row.locator(".entry-swipe-indicator")).toHaveCount(0)
    }
    await swipeAndCheck(READ_ICON, "B9-swipe-read")
    await expect(row.locator("a.article-entry")).not.toHaveClass(/\bunread\b/u)
    await swipeAndCheck(UNREAD_ICON, "B9-swipe-unread")
    await expect(row.locator("a.article-entry")).toHaveClass(/\bunread\b/u)

    // Another row's menu: the one swiped still holds its own Undo.
    const other = page
      .locator(".article-entry-card-shell")
      .filter({ has: page.locator("a.article-entry.unread") })
      .nth(1)
    const otherId = await other.locator("a.article-entry").getAttribute("data-entry-id")
    const menuRow = page.locator(
      `.article-entry-card-shell:has(a.article-entry[data-entry-id="${otherId}"])`,
    )
    await menuRow.locator(".card-quick-actions").tap()
    const item = page.getByRole("menuitem", { name: "Mark as read" })
    await expectIcon(item, READ_ICON)
    await shot(page, "B9-row-menu")
    await item.tap()
    await expect(menuRow.locator("a.article-entry")).not.toHaveClass(/\bunread\b/u)
    await menuRow.locator(".card-quick-actions").tap()
    await expectIcon(page.getByRole("menuitem", { name: "Mark as unread" }), UNREAD_ICON)
    expect(errors).toEqual([])
  })
})

test("AUDIT-READER-14-mark-all: a source's and a folder's Mark all as read use the list's check", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/category/1",
    width: 1440,
    height: 900,
    settings: { showStatus: "all" },
  })
  const markAll = page.getByRole("menuitem", { name: "Mark all as read" })
  await page.locator("#category-link-1").click({ button: "right" })
  await expectIcon(markAll, icon("check"))
  await shot(page, "B9-folder-menu")
  await page.mouse.click(900, 20)
  await expect(markAll).toHaveCount(0)

  await page
    .locator(".arco-collapse-item-header", { has: page.locator("#category-link-1") })
    .locator("button")
    .first()
    .click()
  await page
    .locator('[aria-labelledby="category-link-1"] .feed-menu-item')
    .first()
    .click({ button: "right" })
  await expectIcon(markAll, icon("check"))
  expect(errors).toEqual([])
})

// ---------------------------------------------------------------------------------------------
// 15. The book means Catch up

const BOOK = icon("book")

test("AUDIT-READER-15: every way into Catch up is the book", async ({ openApp }) => {
  // Home's header on a phone.
  const phone = await openApp({ path: "/", width: 420, height: 912, touch: true })
  const header = phone.page.getByTestId("home-header-catch-up")
  await expectIcon(header, BOOK)
  await shot(phone.page, "B10-home-header")

  // The Sources page.
  await phone.page.goto("/sources")
  // Its own icon leads the shortcut.
  await expect(
    phone.page.getByTestId("sources-catch-up").locator("svg.arco-icon").first(),
  ).toHaveClass(BOOK)
  await shot(phone.page, "B10-sources-page")

  // The side rail.
  const rail = await openApp({ path: "/all", width: 678, height: 466, touch: true })
  const destination = rail.page
    .getByTestId("medium-navigation-rail")
    .getByRole("link", { name: "Catch up" })
  await expectIcon(destination, BOOK)
  await shot(rail.page, "B10-rail")

  // The sidebar and the start-page picker.
  const desktop = await openApp({ path: "/all", width: 1440, height: 900 })
  await expect(cards(desktop.page).first()).toBeVisible()
  const entry = desktop.page.locator(".sidebar-container").getByText("Catch up", { exact: true })
  await expectIcon(entry.locator("xpath=ancestor::*[.//*[local-name()='svg']][1]"), BOOK)
  await shot(desktop.page, "B10-sidebar")
  await desktop.page.goto("/settings")
  await desktop.page.locator(".home-page-summary").click()
  const target = desktop.page.locator('[data-home-target$=":catch-up"]')
  await expectIcon(target, BOOK)
  await shot(desktop.page, "B10-start-page")
  for (const { errors } of [phone, rail, desktop]) {
    expect(errors).toEqual([])
  }
})
