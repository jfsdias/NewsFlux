import process from "node:process"

import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

/*
 * READER-SUMMARIZE — the reader's visible Summarize button (docs/design/morning-edition.md). It
 * opens the summary sheet, the reader's one summary surface (as hold-to-summarize does), so nobody
 * has to discover the hold. Wide windows carry it in the top bar (the immersive reader, in its
 * rail); the compact thumb bar gives it the slot before Text, and it is the first row of the More
 * sheet. It only exists while the article can be summarized.
 *
 * The tap on Summarize is the consent: it sends at once and the sheet shows the summary, with no
 * second tap. Opening an article sends nothing and shows no summary (READER-SUMMARIZE-4).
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

const SUMMARY_TEXT = "Two early boats carry the shift workers across the canal."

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

const point = (text) => [{ text, paragraph_ids: ["p1"] }]

// A grounded summary in the shape the Summary API answers (schema 1 or 2, as asked).
const summaryAnswer = (
  path,
  request,
  {
    contentFingerprint = "a".repeat(64),
    keyPoints = point("The first boat leaves before dawn."),
  } = {},
) => {
  const common = {
    request_id: request.request_id,
    entry_id: Number(path.match(/entries\/(\d+)/u)?.[1]),
    status: "complete",
    content_scope: "full",
    summary: SUMMARY_TEXT,
    summary_paragraph_ids: ["p1"],
    key_points: keyPoints,
    limitations: [],
  }
  if (request.schema_version === "2") {
    return {
      ...common,
      schema_version: "2",
      facts: [],
      implications: [],
      action_points: [],
      open_questions: [],
      profile: request.profile,
      provenance: {
        content_origin: "ORIGINAL_MINIFLUX",
        content_fingerprint: contentFingerprint,
        provider_id: "litellm",
        model_id: request.model_id,
        effective_model_id: "synthetic-s5-free",
        prompt_version: "editorial-summary-v2-profile-litellm",
        profile_version: "summary-profile-v1",
        fallback_used: false,
      },
    }
  }
  return {
    ...common,
    schema_version: "1",
    action_points: [],
    provenance: {
      content_origin: "miniflux",
      content_fingerprint: contentFingerprint,
      provider_id: "litellm",
      deployment_id: "s5-free",
      effective_model_id: "synthetic-s5-free",
      prompt_version: "summary-v1",
    },
  }
}

const openReader = async (
  openApp,
  mock,
  viewport,
  {
    provisionedApiKey = true,
    theme,
    immersive = false,
    answer = false,
    slow = false,
    noCredit = false,
    entryContent = null,
    contentFingerprint = null,
    keyPoints = null,
    fetchContent = null,
    settings = {},
  } = {},
) => {
  await mock.dataset("morning")
  const entry501 = entryContent === null ? null : await mock.json("/v1/entries/501")
  const opened = await openApp({
    ...viewport,
    touch: true,
    provisionedApiKey,
    settings: {
      markReadBy: "manually",
      immersiveReader: immersive,
      ...(theme ? { themeMode: theme } : {}),
      ...settings,
    },
  })
  const { page } = opened
  if (entryContent !== null) {
    await page.route("**/v1/entries/501", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...entry501, content: entryContent }),
      }),
    )
    await page.route("**/v1/entries?*", async (route) => {
      const response = await route.fetch()
      const payload = await response.json()
      if (Array.isArray(payload?.entries)) {
        payload.entries = payload.entries.map((item) =>
          item.id === 501 ? { ...item, content: entryContent } : item,
        )
      }
      return route.fulfill({ response, json: payload })
    })
  }
  if (fetchContent !== null) {
    await page.route("**/v1/entries/501/fetch-content*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ content: fetchContent }),
      }),
    )
  }
  // Every AI request (model catalog or summary) is recorded. By default each is refused: the test
  // proves when one is sent, never what a model says. With `answer`, the catalog and a summary
  // answer, so the sheet can be seen showing it.
  const summaryRequests = []
  await page.route("**/api/ai/**", (route) => {
    const path = new URL(route.request().url()).pathname
    summaryRequests.push(path)
    if (answer && path.endsWith("/models")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(catalog),
      })
    }
    if (slow && path.endsWith("/summary")) {
      return route.fulfill({
        status: 504,
        contentType: "application/json",
        body: JSON.stringify({
          schema_version: "1",
          request_id: JSON.parse(route.request().postData()).request_id,
          error: { code: "SUMMARY_BUSY", retryable: false },
        }),
      })
    }
    if (noCredit && path.endsWith("/summary")) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        headers: { "X-NewsFlux-Account-Failure": "NO_CREDIT" },
        body: JSON.stringify({
          ...summaryAnswer(path, JSON.parse(route.request().postData())),
          status: "unavailable",
          summary: "",
          summary_paragraph_ids: [],
          key_points: [],
        }),
      })
    }
    if (answer && path.endsWith("/summary")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          summaryAnswer(path, JSON.parse(route.request().postData()), {
            contentFingerprint: contentFingerprint ?? "a".repeat(64),
            ...(keyPoints ? { keyPoints } : {}),
          }),
        ),
      })
    }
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

// The sheet the button opens is the hold's sheet, with NewsFlux provenance. The tap that opened it
// already sent the request: the sheet never asks for a second tap. (The refused request ends in a
// recoverable error here.)
const expectSentToSheet = async (page, summaryRequests, sentBefore) => {
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page).locator(".summary-sheet__summary")).toHaveAttribute(
    "data-engine",
    "server",
  )
  await expect(sheet(page).getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  await expect(sheet(page)).not.toContainText(/Apple Intelligence|on-device/i)
  await expect(
    sheet(page).getByRole("group", { name: "Canal boats carry the early shift" }),
  ).toBeVisible()
  const headline = sheet(page).locator(".summary-sheet__headline")
  await expect(headline).toContainText("Canal boats carry the early shift")
  await expect(headline).toHaveClass(/visually-hidden/)
  await expect.poll(() => summaryRequests.length).toBeGreaterThan(sentBefore)
  await expect(sheet(page).getByRole("button", { name: "Summarize with AI" })).toHaveCount(0)
  await expect(sheet(page)).not.toContainText("Tapping sends")
  await expect(sheet(page).getByRole("button", { name: "Try again" })).toBeVisible()
}

const expectTarget = async (locator) => {
  const box = await locator.boundingBox()
  // A 44px target can measure 43.99998 where its box starts at a fraction of a pixel.
  expect(box.width).toBeGreaterThanOrEqual(43.99)
  expect(box.height).toBeGreaterThanOrEqual(43.99)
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
      await expect(topBar.getByRole("button", { name: /^(Save|Remove from Saved)$/ })).toBeVisible()
      await expect(button).toHaveCount(0)
      expect(errors).toEqual([])
      return
    }

    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute("aria-haspopup", "dialog")
    const box = await expectTarget(button)
    // Beside the other top-bar actions, before Star.
    const starBox = await topBar
      .getByRole("button", { name: /^(Save|Remove from Saved)$/ })
      .boundingBox()
    expect(box.x).toBeLessThan(starBox.x)
    expect(Math.abs(box.y - starBox.y)).toBeLessThanOrEqual(1)
    await shoot(page, `reader-top-bar-951-${theme}`)

    // Nothing was sent by opening the article.
    expect(summaryRequests).toEqual([])
    await button.click()
    await expectSentToSheet(page, summaryRequests, 0)
    await shoot(page, `summary-sheet-951-${theme}`)

    // Esc closes the sheet only: the reader stays on the article and focus returns to the button.
    await page.keyboard.press("Escape")
    await expect(sheet(page)).toBeHidden()
    await expect(page).toHaveURL(/\/catch-up\/entry\/501$/)
    await expect(button).toBeFocused()

    // After an error, Summarize again is a new tap: it sends again.
    const sent = summaryRequests.length
    await button.click()
    await expectSentToSheet(page, summaryRequests, sent)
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
    await expect(slots).toHaveCount(6)
    await expect(bar.locator('[data-action="summarize"]')).toHaveCount(0)
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const more = page.getByRole("dialog", { name: "More", exact: true })
    await expect(more.locator('[data-action="text"]')).toHaveCount(0)
    await expect(more.getByRole("button", { name: "Summarize", exact: true })).toHaveCount(0)
    expect(errors).toEqual([])
    return
  }

  // Seven slots, Summarize before Text, every one a full 44px target at 466px.
  await expect(slots).toHaveCount(7)
  expect(await slots.evaluateAll((nodes) => nodes.map((node) => node.dataset.action))).toEqual([
    "back",
    "previous",
    "next",
    "star",
    "summarize",
    "text",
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

  expect(summaryRequests).toEqual([])
  await barButton.click()
  await expectSentToSheet(page, summaryRequests, 0)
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
  const sent = summaryRequests.length
  await first.click()
  await expect(more).toBeHidden()
  await expectSentToSheet(page, summaryRequests, sent)
  expect(errors).toEqual([])
})

test("READER-SUMMARIZE-3: no Summarize button where summarizing is not possible", async ({
  mock,
  openApp,
}) => {
  // An account without a provisioned API key cannot summarize, in any build.
  const wide = await openReader(openApp, mock, WIDE, { provisionedApiKey: false })
  await expect(
    wide.page
      .locator(".action-buttons")
      .getByRole("button", { name: /^(Save|Remove from Saved)$/ }),
  ).toBeVisible()
  await expect(
    wide.page.locator(".action-buttons").getByRole("button", { name: "Summarize", exact: true }),
  ).toHaveCount(0)
  expect(wide.errors).toEqual([])

  const compact = await openReader(openApp, mock, COMPACT, { provisionedApiKey: false })
  const bar = compact.page.getByTestId("reader-action-bar")
  await expect(bar.locator(".reader-action-bar__item")).toHaveCount(6)
  await expect(bar.locator('[data-action="summarize"]')).toHaveCount(0)
  await bar.getByRole("button", { name: "More actions", exact: true }).click()
  const more = compact.page.getByRole("dialog", { name: "More", exact: true })
  await expect(more.locator('[data-action="text"]')).toHaveCount(0)
  await expect(more.locator('[data-action="summarize"]')).toHaveCount(0)
  expect(compact.errors).toEqual([])
})

// Opening an article never summarizes it, sends anything or shows a summary, even for a reader whose
// stored settings still carry the removed "summarize automatically" choice.
for (const immersive of [false, true]) {
  test(`READER-SUMMARIZE-4-${immersive ? "immersive" : "classic"}: opening an article sends nothing and shows no summary`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors, summaryRequests } = await openReader(openApp, mock, WIDE, {
      theme: "dark",
      immersive,
      answer: true,
      settings: { aiSummaryAutoOnOpen: true, aiSummaryAutoConsent: true },
    })
    // Well past the 1.5 s the removed automatic summary waited before sending.
    await page.waitForTimeout(3000)
    expect(summaryRequests).toEqual([])
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.getByText(SUMMARY_TEXT)).toHaveCount(0)
    await expect(page.getByTestId("article-intelligence-summary")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Summarize with AI" })).toHaveCount(0)
    // Moving to the next article sends nothing either.
    await page.goto("/catch-up/entry/502")
    await expect(page.locator(".article-title")).toBeVisible()
    await page.waitForTimeout(2000)
    expect(summaryRequests).toEqual([])
    expect(errors).toEqual([])
  })
}

test("READER-SUMMARIZE-5: one tap on the rail's Summarize sends and the sheet shows the summary", async ({
  mock,
  openApp,
}) => {
  const longStory = Array.from({ length: 18 }, (_, index) => {
    const number = index + 1
    if (number === 8) {
      return "<p>Eighth harbour paragraph: the lantern signal turns amber when the lock gate opens for the canal shift.</p>"
    }
    return `<p>Paragraph ${number} of the harbour shift report describes how the morning crews prepare the ropes, check the tide tables, and load supplies onto the canal boats before daylight reaches the pier.</p>`
  }).join("")
  const longPoints = [
    {
      text: "The first boat leaves before dawn with supplies, carrying early shift workers from the eastern pier across the canal.",
      paragraph_ids: ["p1"],
    },
    {
      text: "Crews inspect the ropes and mooring bollards along the eastern pier before loading cargo and checking the lanterns.",
      paragraph_ids: ["p3"],
    },
    {
      text: "Tide tables and harbourmaster dispatches decide the exact departure order for barges entering the main channel.",
      paragraph_ids: ["p5"],
    },
    {
      text: "The lantern signal turns amber when the lock gate opens.",
      paragraph_ids: ["p8"],
    },
    {
      text: "Later shifts take over after the mid-morning crossing once the passenger ferries clear the inner basin.",
      paragraph_ids: ["p10"],
    },
    {
      text: "Evening tallies and fuel logs are recorded at the harbourmaster desk after the final boats tie up for the night.",
      paragraph_ids: ["p12"],
    },
  ]
  const fetchedStory = `<p>Full text fetched later replaces the short story.</p>${Array.from(
    { length: 17 },
    (_, index) =>
      `<p>Fetched paragraph ${index + 2} continues the harbour report with expanded details from the original page.</p>`,
  ).join("")}`

  // Python ContentSnapshotResolver fingerprint for entry 501 with `longStory`.
  const longStoryFingerprint = "e827314d2dc1bc9978fa7ad65c40c169b3f8c4a09875f9765410bf12dd26427e"

  const { page, errors, summaryRequests } = await openReader(openApp, mock, WIDE, {
    theme: "dark",
    immersive: true,
    answer: true,
    entryContent: longStory,
    contentFingerprint: longStoryFingerprint,
    keyPoints: longPoints,
    fetchContent: fetchedStory,
  })
  await page.waitForTimeout(500)
  expect(summaryRequests).toEqual([])
  // Led by the word under it ("Summary") where the rail has its words.
  const button = page.getByTestId("reader-rail").getByRole("button", { name: /Summarize$/u })
  if (!AI_BUILD) {
    // Summaries are off in this build: the rail has no Summarize, whatever the account — nothing
    // is sent and no sheet opens (the scenario still runs and passes, the contract rejects
    // SKIPPED).
    await expect(button).toHaveCount(0)
    await expect(sheet(page)).toHaveCount(0)
    expect(summaryRequests).toEqual([])
    expect(errors).toEqual([])
    return
  }
  await expect(button).toBeVisible()
  await button.click()
  // One tap: the request goes out and the summary appears in the sheet, nothing else to tap.
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page)).toContainText(SUMMARY_TEXT)
  await expect(sheet(page)).toContainText("The first boat leaves before dawn with supplies,")
  await expect(sheet(page).getByRole("button", { name: "Summarize with AI" })).toHaveCount(0)
  expect(summaryRequests.filter((path) => path.endsWith("/summary"))).toEqual([
    "/api/ai/v1/entries/501/summary",
  ])
  // The summary appears only in the sheet: nothing was added to the article itself.
  await expect(page.locator(".article-body").getByText(SUMMARY_TEXT)).toHaveCount(0)

  // Every point with a matching paragraph ends with a 44x44 arrow button.
  const jumpButtons = sheet(page).locator(".article-intelligence-summary__jump")
  await expect(jumpButtons).toHaveCount(6)
  for (const jumpButton of await jumpButtons.all()) {
    await expectTarget(jumpButton)
  }
  await shoot(page, "summary-sheet-rail-951-dark")

  // Scroll the summary sheet before jumping so reopening restores the same scroll place.
  const sheetBody = sheet(page).locator(".summary-sheet__body")
  const targetPointButton = sheet(page).getByRole("button", {
    name: "Go to this part of the story: The lantern signal turns amber when the lock gate opens.",
  })
  await sheetBody.evaluate((node) => {
    node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight)
  })
  const scrolledBeforeJump = await sheetBody.evaluate((node) => node.scrollTop)
  expect(scrolledBeforeJump).toBeGreaterThan(0)

  // Tapping the arrow closes the sheet, scrolls p8 to ~1/4 from the top, tints and focuses it.
  await targetPointButton.click()
  await expect(sheet(page)).toBeHidden()
  const targetParagraph = page
    .locator(".article-body p")
    .filter({ hasText: "Eighth harbour paragraph:" })
  await expect(targetParagraph).toBeFocused()
  await expect(targetParagraph).toHaveAttribute("data-summary-target", "true")
  await expect
    .poll(async () => {
      const box = await targetParagraph.boundingBox()
      return box?.y ?? -1
    })
    .toBeGreaterThan(WIDE.height * 0.15)
  const jumpedBox = await targetParagraph.boundingBox()
  expect(jumpedBox.y).toBeLessThan(WIDE.height * 0.4)

  // The reading place is saved after the jump.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem("reading-continuity-v1") ?? "null")
        return (
          stored?.records?.find((record) => record.kind === "reader" && record.entryId === 501)
            ?.offset ?? 0
        )
      }),
    )
    .toBeGreaterThan(0)

  // Opening the summary again shows it at once, in the same scroll place.
  await button.click()
  await expect(sheet(page)).toContainText(SUMMARY_TEXT)
  expect(summaryRequests.filter((path) => path.endsWith("/summary"))).toHaveLength(1)
  await expect
    .poll(() =>
      sheet(page)
        .locator(".summary-sheet__body")
        .evaluate((node) => node.scrollTop),
    )
    .toBeGreaterThan(scrolledBeforeJump - 4)

  // Close the sheet, fetch full text so the story on screen changes, then reopen: no links.
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  const railFetch = page.getByTestId("reader-rail").locator('[data-action="fetch"]')
  if ((await railFetch.count()) > 0) {
    await railFetch.click()
  } else {
    await page.getByTestId("reader-rail").locator('[data-action="more"]').click()
    await page
      .getByRole("dialog", { name: "More", exact: true })
      .getByRole("button", { name: /Get full text/i })
      .click()
  }
  await expect(page.locator(".article-body")).toContainText("Full text fetched later")
  await button.click()
  await expect(sheet(page)).toContainText(SUMMARY_TEXT)
  await expect(sheet(page).locator(".article-intelligence-summary__jump")).toHaveCount(0)
  expect(errors).toEqual([])

  // A story with a repeated sentence inside an aside: no arrow on that point, others keep theirs.
  const asideStory =
    "<p>Intro paragraph for the aside check.</p>" +
    "<aside><p>We will not stop.</p></aside>" +
    "<p>Body paragraph between repeats.</p>" +
    "<p>We will not stop.</p>"
  // Python ContentSnapshotResolver fingerprint for entry 501 with `asideStory`.
  const asideFingerprint = "7e841f1fbb6a2c4c1d4832920ae529fa9f1ce86c6e8bc785acfe7d85df663301"
  const asidePoints = [
    { text: "Intro point from the first paragraph.", paragraph_ids: ["p1"] },
    { text: "Body point from the middle paragraph.", paragraph_ids: ["p2"] },
    { text: "Repeated line that also appears in an aside.", paragraph_ids: ["p3"] },
  ]
  const asideReader = await openReader(openApp, mock, WIDE, {
    theme: "dark",
    immersive: true,
    answer: true,
    entryContent: asideStory,
    contentFingerprint: asideFingerprint,
    keyPoints: asidePoints,
  })
  await asideReader.page
    .getByTestId("reader-rail")
    .getByRole("button", { name: /Summarize$/u })
    .click()
  await expect(sheet(asideReader.page)).toContainText(SUMMARY_TEXT)
  await expect(sheet(asideReader.page).locator(".article-intelligence-summary__jump")).toHaveCount(
    2,
  )
  await expect(
    sheet(asideReader.page).getByRole("button", {
      name: "Go to this part of the story: Intro point from the first paragraph.",
    }),
  ).toBeVisible()
  await expect(
    sheet(asideReader.page).getByRole("button", {
      name: "Go to this part of the story: Body point from the middle paragraph.",
    }),
  ).toBeVisible()
  await expect(
    sheet(asideReader.page).getByRole("button", {
      name: /Repeated line that also appears in an aside\./u,
    }),
  ).toHaveCount(0)
  expect(asideReader.errors).toEqual([])
})

test("READER-SUMMARIZE-6: a slow model says so and offers another try or another model", async ({
  mock,
  openApp,
}) => {
  const { page, summaryRequests } = await openReader(openApp, mock, COMPACT, {
    theme: "dark",
    answer: true,
    slow: true,
  })
  const button = page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
  if (!AI_BUILD) {
    await expect(button).toHaveCount(0)
    return
  }
  await button.click()
  await expect(sheet(page)).toContainText("The model took too long or the server is busy.")
  const asked = () => summaryRequests.filter((path) => path.endsWith("/summary")).length
  expect(asked()).toBe(1)
  await sheet(page).getByRole("button", { name: "Try again" }).click()
  await expect.poll(asked).toBe(2)
  const choose = sheet(page).getByRole("button", { name: "Choose a model" })
  await expectTarget(choose)
  await shoot(page, "summary-sheet-slow-466-dark")
  await choose.click()
  await expect(sheet(page)).toBeHidden()
  await expect(page.getByRole("dialog", { name: "Settings" })).toContainText("AI model")
})

test("READER-SUMMARIZE-7: a model whose account has no credit says so, and leads to another model", async ({
  mock,
  openApp,
}) => {
  const { page, summaryRequests } = await openReader(openApp, mock, COMPACT, {
    theme: "dark",
    answer: true,
    noCredit: true,
  })
  const button = page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
  if (!AI_BUILD) {
    await expect(button).toHaveCount(0)
    return
  }
  await button.click()
  await expect(sheet(page)).toContainText("has no credit or active plan at its provider")
  // Asking the same model again cannot help, so the sheet does not offer it.
  await expect(sheet(page).getByRole("button", { name: "Try again" })).toHaveCount(0)
  await shoot(page, "summary-sheet-no-credit-466-dark")
  await sheet(page).getByRole("button", { name: "Choose a model" }).click()
  const settings = page.getByRole("dialog", { name: "Settings" })
  await expect(settings).toContainText("AI model")
  // Back in the story, Summarize asks again: the choice made in Settings is not a dead end.
  await page.keyboard.press("Escape")
  await expect(settings.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(settings).toBeHidden()
  const asked = () => summaryRequests.filter((path) => path.endsWith("/summary")).length
  expect(asked()).toBe(1)
  await button.click()
  await expect.poll(asked).toBe(2)
})
