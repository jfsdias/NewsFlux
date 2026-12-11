import process from "node:process"

import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

/*
 * READER-SUMMARIZE — the reader's visible Summarize button (docs/design/morning-edition.md). It
 * opens the same summary sheet as hold-to-summarize, so nobody has to discover the hold. Wide
 * windows carry it in the top bar; the compact thumb bar gives it the slot before More, and it is
 * the first row of the More sheet. It only exists while the article can be summarized.
 *
 * Summaries are a build-time choice (VITE_ARTICLE_INTELLIGENCE_ENABLED). The default build has
 * them off, so there the button must stay away even for a provisioned account; run this spec
 * against a build made with VITE_ARTICLE_INTELLIGENCE_ENABLED=1 (and the same variable set for
 * Playwright) to exercise the button itself. Nothing reaches a model: /api/ai is answered here.
 */

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
// Set READER_SUMMARIZE_SCREENSHOTS=1 to keep pictures under test-results/anytime.
const SCREENSHOTS = process.env.READER_SUMMARIZE_SCREENSHOTS === "1"

const WIDE = { width: 951, height: 669 }
const COMPACT = { width: 466, height: 678 }

const openReader = async (openApp, mock, viewport, { provisionedApiKey = true, theme } = {}) => {
  await mock.dataset("morning")
  const opened = await openApp({
    ...viewport,
    touch: true,
    provisionedApiKey,
    settings: {
      markReadBy: "manually",
      immersiveReader: false,
      ...(theme ? { themeMode: theme } : {}),
    },
  })
  const { page } = opened
  // Every AI request (model catalog or summary) is recorded and refused: the test proves when
  // one is sent, never what a model says.
  const summaryRequests = []
  await page.route("**/api/ai/**", (route) => {
    summaryRequests.push(new URL(route.request().url()).pathname)
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    })
  })
  await page.goto("/catch-up/entry/501")
  await expect(page.locator(".article-title")).toContainText("Canal boats carry the early shift")
  return { ...opened, summaryRequests }
}

const sheet = (page) => page.getByRole("dialog", { name: "Summary" })

const settle = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    )
  })

const shoot = async (page, name) => {
  if (SCREENSHOTS) {
    await settle(page)
    await page.screenshot({ path: `test-results/anytime/${name}.png` })
  }
}

// The sheet the button opens is the hold's sheet: NewsFlux provenance, nothing sent before the
// reader asks (automatic summaries are off), and a tap on its own action is what sends.
const expectSummarySheet = async (page, summaryRequests) => {
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page)).toContainText("Summary · NewsFlux")
  await expect(sheet(page)).not.toContainText(/Apple Intelligence|on-device/i)
  await expect(sheet(page)).toContainText("Canal boats carry the early shift")
  await expect(sheet(page)).toContainText("Tapping sends this article's text to your AI model.")
  await page.waitForTimeout(1800)
  expect(summaryRequests).toEqual([])
}

const expectTarget = async (locator) => {
  const box = await locator.boundingBox()
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)
  return box
}

for (const theme of ["light", "dark"]) {
  test(`READER-SUMMARIZE-1-951-${theme}: the top bar's Summarize opens the summary sheet`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors, summaryRequests } = await openReader(openApp, mock, WIDE, { theme })
    const topBar = page.locator(".action-buttons")
    const button = topBar.getByRole("button", { name: "Summarize", exact: true })
    if (!AI_BUILD) {
      // Summaries are off in this build: no button, whatever the account.
      await expect(topBar.getByRole("button", { name: /^(Star|Unstar)$/ })).toBeVisible()
      await expect(button).toHaveCount(0)
      expect(errors).toEqual([])
      return
    }

    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute("aria-haspopup", "dialog")
    const box = await expectTarget(button)
    // Beside the other top-bar actions, before Star.
    const starBox = await topBar.getByRole("button", { name: /^(Star|Unstar)$/ }).boundingBox()
    expect(box.x).toBeLessThan(starBox.x)
    expect(Math.abs(box.y - starBox.y)).toBeLessThanOrEqual(1)
    await shoot(page, `reader-top-bar-951-${theme}`)

    await button.click()
    await expectSummarySheet(page, summaryRequests)
    await shoot(page, `summary-sheet-951-${theme}`)

    // Esc closes the sheet only: the reader stays on the article and focus returns to the button.
    await page.keyboard.press("Escape")
    await expect(sheet(page)).toBeHidden()
    await expect(page).toHaveURL(/\/catch-up\/entry\/501$/)
    await expect(button).toBeFocused()

    // The reader's own tap in the sheet is what sends the article.
    await button.click()
    await expect(sheet(page)).toBeVisible()
    await sheet(page).getByRole("button", { name: "Summarize with AI" }).click()
    await expect.poll(() => summaryRequests.length).toBeGreaterThan(0)
    await sheet(page).getByRole("button", { name: "Close summary" }).click()
    await expect(sheet(page)).toBeHidden()
    await expect(page).toHaveURL(/\/catch-up\/entry\/501$/)
    // With the sheet gone, Esc is the reader's again: back to Catch up.
    await page.keyboard.press("Escape")
    await expect(page).toHaveURL(/\/catch-up$/)
    expect(errors).toEqual([])
  })
}

test("READER-SUMMARIZE-2-466: the compact bar and the More sheet both offer Summarize", async ({
  mock,
  openApp,
}) => {
  const { page, errors, summaryRequests } = await openReader(openApp, mock, COMPACT, {
    theme: "dark",
  })
  const bar = page.getByTestId("reader-action-bar")
  await expect(bar).toBeVisible()
  const slots = bar.locator(".reader-action-bar__item")
  if (!AI_BUILD) {
    await expect(slots).toHaveCount(5)
    await expect(bar.locator('[data-action="summarize"]')).toHaveCount(0)
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const more = page.getByRole("dialog", { name: "More", exact: true })
    await expect(more.locator(".reader-action-sheet__item").first()).toHaveAttribute(
      "data-action",
      "text",
    )
    await expect(more.getByRole("button", { name: "Summarize", exact: true })).toHaveCount(0)
    expect(errors).toEqual([])
    return
  }

  // Six slots, Summarize before More, every one a full 44px target at 466px.
  await expect(slots).toHaveCount(6)
  expect(await slots.evaluateAll((nodes) => nodes.map((node) => node.dataset.action))).toEqual([
    "back",
    "previous",
    "next",
    "star",
    "summarize",
    "more",
  ])
  for (const slot of await slots.all()) {
    await expectTarget(slot)
  }
  const barButton = bar.getByRole("button", { name: "Summarize", exact: true })
  const labelClipped = await barButton
    .locator(".reader-action-bar__label")
    .evaluate((label) => label.scrollWidth > label.clientWidth + 0.5)
  expect(labelClipped).toBe(false)
  await shoot(page, "reader-bottom-bar-466-dark")

  await barButton.click()
  await expectSummarySheet(page, summaryRequests)
  await shoot(page, "summary-sheet-466-dark")
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()

  await bar.getByRole("button", { name: "More actions", exact: true }).click()
  const more = page.getByRole("dialog", { name: "More", exact: true })
  const first = more.locator(".reader-action-sheet__item").first()
  await expect(first).toHaveAttribute("data-action", "summarize")
  await expect(first).toHaveAccessibleName("Summarize")
  await expectTarget(first)
  await shoot(page, "reader-more-sheet-466-dark")
  await first.click()
  await expect(more).toBeHidden()
  await expectSummarySheet(page, summaryRequests)
  expect(errors).toEqual([])
})

test("READER-SUMMARIZE-3: no Summarize button where summarizing is not possible", async ({
  mock,
  openApp,
}) => {
  // An account without a provisioned API key cannot summarize, in any build.
  const wide = await openReader(openApp, mock, WIDE, { provisionedApiKey: false })
  await expect(
    wide.page.locator(".action-buttons").getByRole("button", { name: /^(Star|Unstar)$/ }),
  ).toBeVisible()
  await expect(
    wide.page.locator(".action-buttons").getByRole("button", { name: "Summarize", exact: true }),
  ).toHaveCount(0)
  expect(wide.errors).toEqual([])

  const compact = await openReader(openApp, mock, COMPACT, { provisionedApiKey: false })
  const bar = compact.page.getByTestId("reader-action-bar")
  await expect(bar.locator(".reader-action-bar__item")).toHaveCount(5)
  await expect(bar.locator('[data-action="summarize"]')).toHaveCount(0)
  await bar.getByRole("button", { name: "More actions", exact: true }).click()
  const more = compact.page.getByRole("dialog", { name: "More", exact: true })
  await expect(more.locator(".reader-action-sheet__item").first()).toHaveAttribute(
    "data-action",
    "text",
  )
  await expect(more.locator('[data-action="summarize"]')).toHaveCount(0)
  expect(compact.errors).toEqual([])
})
