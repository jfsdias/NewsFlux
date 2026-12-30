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

const lengthenTitles = async (page) => {
  await page.route(/\/v1\/entries/u, async (route) => {
    if (route.request().method() !== "GET") {
      return route.continue()
    }
    const response = await route.fetch()
    const body = await response.json()
    for (const entry of body.entries ?? []) {
      entry.title = `${entry.title}${LONG_TAIL}`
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
    await lengthenTitles(app.page)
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
      const { page, errors } = await openCatchUp(openApp, mock, device, {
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
      await expectFoot(page, `${language} 200%, scrolled to the end`)
      expect(errors).toEqual([])
    }
  })
}

// ---------------------------------------------------------------------------------------------
// 12. Catch up pages

const STORIES = 22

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
      const { page, errors } = await openCatchUp(openApp, mock, device, {
        long,
        settings: { language },
      })
      if (large) {
        await page.addInitScript(() => {
          document.addEventListener("DOMContentLoaded", () => {
            const style = document.createElement("style")
            style.textContent =
              "html { font-size: 200% !important } .mag-headline, .mag-headline * { font-size: 34px !important; line-height: 42px !important } .mag-eyebrow, .mag-eyebrow *, .mag-lead-excerpt, .mag-lead-meta * { font-size: 26px !important; line-height: 34px !important }"
            document.head.append(style)
          })
        })
      }
      await page.goto("/catch-up")
      await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
      await settle(page)
      await shot(page, `B7-${device}-${id}`)
      const { seen, total } = await walkPages(page)
      expect(seen).toHaveLength(total)
      expectWholePages(seen, id)
      expect(errors).toEqual([])
    }
  })
}
