import process from "node:process"

import { expect, test } from "@playwright/test"

// Summary language (en, es) against the Summary API contract. The Reader and the server deploy
// separately: a server that does not list the language is never sent it, and a server that refuses
// it anyway is answered once with the article's own language, with no error shown.
test.skip(
  process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED !== "1",
  "requires explicit build-time AI UI enablement",
)

// The reader's Summarize: one tap opens the summary sheet and sends.
const summaryButton = (page) => page.locator('button[data-action="summarize"]:visible').first()
const sheet = (page) => page.getByRole("dialog", { name: "Summary" })

const openReader = async (page, { language, server }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(
    `/scripts/tests/reader-summary-harness.html?article_summary=success&summary_language=${language}&server_languages=${server}`,
  )
  await expect(page.getByTestId("reader-harness-report")).toHaveAttribute("data-status", "pass")
  await expect(summaryButton(page)).toBeVisible()
}

const requestLanguages = (page) =>
  page.evaluate(() =>
    globalThis.__readerHarnessReport.articleSummaryRequests.map((request) => request.language),
  )
const SUMMARY = "Synthetic AI summary for the current article."

for (const language of ["en", "es"]) {
  test(`a server that lists ${language} receives ${language} in the profile`, async ({ page }) => {
    await openReader(page, { language, server: "new" })
    await summaryButton(page).click()
    await expect(page.getByText(SUMMARY)).toBeVisible()
    expect(await requestLanguages(page)).toEqual([language])
    // The server path is never presented as the on-device one.
    const card = sheet(page)
    await expect(card).not.toContainText(/Apple Intelligence|on-device/iu)
    await expect(card).toContainText("Written by S5, through your server")
  })
}

test("an older server (no language list) is asked for the article's own language, without an error", async ({
  page,
}) => {
  await openReader(page, { language: "en", server: "old" })
  await expect(page.getByText(/cannot write summaries in English yet/u)).toHaveCount(0)
  await summaryButton(page).click()
  await expect(page.getByText(SUMMARY)).toBeVisible()
  await expect(page.getByText(/code: INVALID_REQUEST/u)).toHaveCount(0)
  // One request, already "original": the Reader never sent what the server could not read.
  expect(await requestLanguages(page)).toEqual(["original"])
})

test("a server that lists en but refuses it: one retry as original, remembered, no error state", async ({
  page,
}) => {
  await openReader(page, { language: "en", server: "stale" })
  await summaryButton(page).click()
  await expect(page.getByText(SUMMARY)).toBeVisible()
  await expect(page.getByText(/code: INVALID_REQUEST/u)).toHaveCount(0)
  expect(await requestLanguages(page)).toEqual(["en", "original"])

  // Asking again in the same tab goes straight to "original": the refusal is remembered.
  await page.evaluate(() => globalThis.__articleIntelligenceHarness.navigateToOther())
  await expect(page.getByText("Original body for entry 502.")).toBeVisible()
  await summaryButton(page).click()
  await expect(page.getByText(SUMMARY)).toBeVisible()
  expect(await requestLanguages(page)).toEqual(["en", "original", "original"])
})

test("pt-BR is sent as pt-BR to old and new servers alike", async ({ page }) => {
  await openReader(page, { language: "pt-BR", server: "old" })
  await summaryButton(page).click()
  await expect(page.getByText(SUMMARY)).toBeVisible()
  expect(await requestLanguages(page)).toEqual(["pt-BR"])
})

const HARNESS = "/scripts/tests/settings-ai-ux.html"
const note = (page) => page.getByText(/cannot write summaries in English yet/u)
const picker = (page) => page.locator(".ai-language-select")

test.describe("Settings hint", () => {
  test("an older server: choosing English says the server uses the article's language", async ({
    page,
  }) => {
    await page.goto(`${HARNESS}?summary_language=en`)
    await expect(picker(page)).toContainText("English")
    await expect(note(page)).toBeVisible()
    await expect(note(page)).toContainText("uses the article's own language")
  })

  test("a server that lists English: no such note", async ({ page }) => {
    await page.goto(`${HARNESS}?summary_language=en&languages=new`)
    await expect(picker(page)).toContainText("English")
    await expect(page.getByRole("combobox", { name: "AI model" })).toBeVisible()
    await expect(note(page)).toHaveCount(0)
  })

  test("Brazilian Portuguese never shows the note", async ({ page }) => {
    await page.goto(`${HARNESS}?summary_language=pt-BR`)
    await expect(picker(page)).toContainText("Brazilian Portuguese")
    await expect(page.getByText(/cannot write summaries in/u)).toHaveCount(0)
  })
})
