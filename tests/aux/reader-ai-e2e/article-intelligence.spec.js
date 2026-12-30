import process from "node:process"

import { expect, test } from "@playwright/test"

test.skip(
  process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED !== "1",
  "requires explicit build-time AI UI enablement",
)

// The reader's Summarize (rail, top bar or compact bar): one tap opens the summary sheet and sends.
const summaryButton = (page) => page.locator('button[data-action="summarize"]:visible').first()
const sheet = (page) => page.getByRole("dialog", { name: "Summary" })

const openReader = async (page, mode, viewport, { auto = false } = {}) => {
  await page.setViewportSize(viewport)
  await page.goto(
    `/scripts/tests/reader-summary-harness.html?article_summary=${mode}${
      auto ? "&auto_summary=1" : ""
    }`,
  )
  await expect(page.getByTestId("reader-harness-report")).toHaveAttribute("data-status", "pass")
  await expect(summaryButton(page)).toBeVisible()
  // The summary sheet is the reader's one summary surface: no summary box in the article.
  await expect(page.getByTestId("article-intelligence-summary")).toHaveCount(0)
}

test("one tap on Summarize sends and the sheet shows grounded output, the article unchanged", async ({
  page,
}) => {
  await openReader(page, "success", { width: 390, height: 844 })
  await expect(page.getByText("Original Miniflux body stays visible on failure.")).toBeVisible()
  await expect(summaryButton(page)).toBeVisible()
  await expect(page.getByTestId("reader-harness-report")).toContainText(
    '"NO_SUMMARY_BEFORE_ACTIVATION":true',
  )

  const actionReceivesPointer = await summaryButton(page).evaluate((button) => {
    const rect = button.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return hit === button || button.contains(hit)
  })
  expect(actionReceivesPointer).toBe(true)

  await summaryButton(page).click()
  await expect(sheet(page).getByText("Synthetic AI summary for the current article.")).toBeVisible()
  // The summary starts with the summary, at the size of a story's text; over the story itself the
  // headline is for assistive technology only.
  const summaryText = page.locator(".article-intelligence-summary__result > :first-child")
  await expect(summaryText).toHaveText("Synthetic AI summary for the current article.")
  await expect(summaryText).toHaveCSS("font-size", "18px")
  await expect(sheet(page).locator(".summary-sheet__headline")).toHaveClass(/visually-hidden/u)
  await expect(sheet(page).getByRole("button", { name: "Summarize with AI" })).toHaveCount(0)
  await expect(page.getByText("Synthetic grounded key point.")).toBeVisible()
  await expect(page.getByText("Synthetic open question.")).toBeVisible()
  await expect(page.getByText("Written by S5, through your server", { exact: true })).toBeVisible()
  await expect(sheet(page)).not.toContainText(/synthetic-s5-free|Miniflux text ·/u)
  await expect(page.getByText("Only the available Miniflux text was summarized.")).toBeVisible()
  await expect(page.getByText("This summary may cover only part of the article.")).toBeVisible()
  await expect(page.getByText("Original Miniflux body stays visible on failure.")).toBeVisible()

  const report = await page.evaluate(() => globalThis.__readerHarnessReport)
  expect(report.minifluxWrites).toBe(0)
  expect(report.articleSummaryRequests).toHaveLength(1)
  expect(report.articleSummaryRequests[0].path).toBe("/api/ai/v1/entries/501/summary")
  expect(report.articleSummaryRequests[0].method).toBe("POST")
  expect(report.articleSummaryRequests[0].headerNames).toEqual([
    "Content-Type",
    "X-Miniflux-API-Key",
    "X-NewsFlux-Miniflux-Server",
  ])
  expect(report.articleSummaryRequests[0].bodyKeys).toEqual([
    "model_id",
    "profile",
    "request_id",
    "schema_version",
  ])

  await page.setViewportSize({ width: 884, height: 1104 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect
    .poll(async () => {
      const box = await sheet(page).boundingBox()
      return box !== null && box.x >= 0 && box.x + box.width <= 885
    })
    .toBe(true)
})

test("loading is announced; a safe error remains recoverable with the original body visible", async ({
  page,
}) => {
  await openReader(page, "loading", { width: 884, height: 1104 })
  await summaryButton(page).click()
  await expect(
    sheet(page).getByRole("status").filter({ hasText: "Asking your server" }),
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(() => globalThis.__articleIntelligenceHarness.summaryRequests().length),
    )
    .toBe(1)
  await page.evaluate(() => globalThis.__articleIntelligenceHarness.resolvePendingSummary())
  await expect(page.getByText("Synthetic AI summary for the current article.")).toBeVisible()

  await openReader(page, "retry", { width: 884, height: 1104 })
  await summaryButton(page).click()
  await expect(
    page.getByText(
      "The model took too long or the server is busy. Try again, or choose a faster model.",
    ),
  ).toBeVisible()
  await expect(page.getByText("(code: SUMMARY_BUSY)")).toBeVisible()
  await sheet(page).getByRole("button", { name: "Try again" }).click()
  await expect(page.getByText("Synthetic AI summary for the current article.")).toBeVisible()
  await expect(page.getByText("Original Miniflux body stays visible on failure.")).toBeVisible()

  const report = await page.evaluate(() => globalThis.__readerHarnessReport)
  expect(report.articleSummaryRequests).toHaveLength(2)
  expect(report.minifluxWrites).toBe(0)
})

test("a late summary is discarded after navigating to another article", async ({ page }) => {
  await openReader(page, "stale", { width: 884, height: 1104 })
  await summaryButton(page).click()
  await expect
    .poll(() =>
      page.evaluate(() => globalThis.__articleIntelligenceHarness.summaryRequests().length),
    )
    .toBe(1)

  await page.evaluate(() => globalThis.__articleIntelligenceHarness.navigateToOther())
  await expect(page.getByText("Original body for entry 502.")).toBeVisible()
  await page.evaluate(() => globalThis.__articleIntelligenceHarness.resolvePendingSummary())
  await expect(page.getByText("Synthetic AI summary for the current article.")).toHaveCount(0)
  await expect(page.getByText("Original body for entry 502.")).toBeVisible()

  const report = await page.evaluate(() => globalThis.__readerHarnessReport)
  expect(report.articleSummaryRequests).toHaveLength(1)
  expect(report.minifluxWrites).toBe(0)
})

test("a late summary is discarded after the Miniflux account session changes", async ({ page }) => {
  await openReader(page, "stale", { width: 884, height: 1104 })
  await summaryButton(page).click()
  await expect
    .poll(() =>
      page.evaluate(() => globalThis.__articleIntelligenceHarness.summaryRequests().length),
    )
    .toBe(1)

  await page.evaluate(() => globalThis.__articleIntelligenceHarness.changeSession())
  await page.evaluate(() => globalThis.__articleIntelligenceHarness.resolvePendingSummary())
  await expect(page.getByText("Synthetic AI summary for the current article.")).toHaveCount(0)
  await expect(page.getByText("Original Miniflux body stays visible on failure.")).toBeVisible()

  const report = await page.evaluate(() => globalThis.__readerHarnessReport)
  expect(report.articleSummaryRequests).toHaveLength(1)
  expect(report.minifluxWrites).toBe(0)
})

test("opening an article sends nothing, even with the removed automatic choice stored", async ({
  page,
}) => {
  await openReader(page, "success", { width: 390, height: 844 }, { auto: true })
  await expect(page.getByTestId("reader-harness-report")).toContainText(
    '"NO_SUMMARY_BEFORE_ACTIVATION":true',
  )
  // Well past the 1.5 s the removed automatic summary waited before sending.
  await page.waitForTimeout(3000)
  await expect(page.getByText("Synthetic AI summary for the current article.")).toHaveCount(0)
  await expect(sheet(page)).toHaveCount(0)
  const report = await page.evaluate(() => globalThis.__readerHarnessReport)
  expect(report.articleSummaryRequests).toHaveLength(0)
  expect(report.minifluxWrites).toBe(0)
})
