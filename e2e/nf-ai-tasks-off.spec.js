import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * AI-TAP — on-tap AI tasks (Essentials "Brief me", reader "Translate with AI").
 * The main suite runs the production build with AI disabled: even with a provisioned key, Home
 * Essentials and the reader More sheet look exactly as before and nothing reaches /api/ai.
 * The AI-enabled behaviour is covered by tests/aux/reader-ai-e2e/ai-tasks.spec.js.
 */

test("AI-TAP-1: with AI off there is no Brief me, no Translate, and no AI request", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/",
    width: 466,
    height: 678,
    touch: true,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  const aiRequests = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/ai/")) {
      aiRequests.push(request.url())
    }
  })

  await test.step("Essentials are unchanged and offer no briefing", async () => {
    const essentials = page.getByRole("region", { name: "Essentials", exact: true })
    await expect(essentials).toBeVisible()
    await expect(page.locator(".home-essentials-item").first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Brief me" })).toHaveCount(0)
    await expect(page.locator(".home-briefing, .home-briefing-start")).toHaveCount(0)
  })

  await test.step("the reader More sheet offers no translation", async () => {
    await page.goto("/all/entry/3")
    const bar = page.getByTestId("reader-action-bar")
    await expect(bar).toBeVisible()
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await expect(sheet.getByRole("button", { name: "Open source link in new tab" })).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Translate with AI" })).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("article-translation-banner")).toHaveCount(0)
  })

  expect(aiRequests).toEqual([])
  expect(errors).toEqual([])
})
