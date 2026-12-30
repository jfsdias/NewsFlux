import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * ON-DEVICE — summaries made on the reader's iPhone through an iOS Shortcut ("Use Model").
 * Settings › Summaries › Summary engine chooses the NewsFlux server (default) or the Shortcut.
 * Nothing here runs a Shortcut: the app's launch event is cancelled, so the test reads the
 * shortcuts:// URL without leaving the page, and the Shortcut's answer is simulated (pasted from
 * the clipboard, or arriving as an x-callback). iOS is simulated by the user agent.
 *
 * The tap on Summarize is the consent: on iPhone it opens the Shortcut from inside that tap, and the
 * server engine sends at once, with no second tap in the sheet.
 *
 * Summaries are a build-time choice: run against a build made with
 * VITE_ARTICLE_INTELLIGENCE_ENABLED=1 (and the same variable set for Playwright). Set
 * ON_DEVICE_SCREENSHOTS=1 to keep pictures under test-results/on-device.
 */

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const SCREENSHOTS = process.env.ON_DEVICE_SCREENSHOTS === "1"

const WIDE = { width: 951, height: 669 }
const COMPACT = { width: 466, height: 900 }
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1"
const TITLE = "Canal boats carry the early shift"
const NONCE_PATTERN = /^[0-9a-f]{32}$/u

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

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"

// Without this the runner's own user agent decides, and a Mac runner would count as Apple.
const pretendAndroid = (context) =>
  context.addInitScript((userAgent) => {
    Object.defineProperty(Navigator.prototype, "userAgent", { get: () => userAgent })
    Object.defineProperty(Navigator.prototype, "platform", { get: () => "Linux armv8l" })
    Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 5 })
  }, ANDROID_UA)

const pretendIPhone = (context) =>
  context.addInitScript((userAgent) => {
    Object.defineProperty(Navigator.prototype, "userAgent", { get: () => userAgent })
    Object.defineProperty(Navigator.prototype, "platform", { get: () => "iPhone" })
    Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 5 })
  }, IPHONE_UA)

// Records every shortcuts:// launch and cancels it: the page never leaves.
const interceptLaunches = (context) =>
  context.addInitScript(() => {
    globalThis.__shortcutLaunches = []
    globalThis.addEventListener("newsflux:shortcut-launch", (event) => {
      globalThis.__shortcutLaunches.push(event.detail.url)
      event.preventDefault()
    })
  })

const launches = (page) => page.evaluate(() => globalThis.__shortcutLaunches)

// Changes the stored auth the way another tab would (the persistent atom listens to storage
// events): the API key appears or disappears without the page touching its own state.
const setStoredApiKey = (page, apiKeyId) =>
  page.evaluate((keyId) => {
    const auth = JSON.parse(localStorage.getItem("auth"))
    const next = JSON.stringify({ ...auth, apiKeyId: keyId })
    localStorage.setItem("auth", next)
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "auth", newValue: next }))
  }, apiKeyId)

// Every AI request is recorded; the catalog answers, summaries are refused (503).
const recordAi = async (page) => {
  const requests = []
  await page.route("**/api/ai/**", (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    requests.push({ path, body: request.postData() })
    if (path.endsWith("/models")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(catalog),
      })
    }
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    })
  })
  return requests
}

const openReader = async (
  openApp,
  mock,
  { viewport = WIDE, iphone = true, settings = {} } = {},
) => {
  await mock.dataset("morning")
  const opened = await openApp({
    ...viewport,
    path: null,
    touch: true,
    provisionedApiKey: true,
    settings: {
      markReadBy: "manually",
      immersiveReader: false,
      themeMode: "dark",
      aiSummaryEngine: "shortcut",
      aiSummaryLanguage: "en",
      ...settings,
    },
  })
  await (iphone ? pretendIPhone : pretendAndroid)(opened.context)
  await interceptLaunches(opened.context)
  const requests = await recordAi(opened.page)
  await opened.page.goto("/catch-up/entry/501")
  await expect(opened.page.locator(".article-title")).toContainText(TITLE)
  return { ...opened, requests }
}

const sheet = (page) => page.getByRole("dialog", { name: "Summary" })

const openSheet = async (page) => {
  await page
    .locator(".action-buttons")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect(sheet(page)).toBeVisible()
}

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

const shoot = async (page, name, options = {}) => {
  if (SCREENSHOTS) {
    await settle(page)
    await page.screenshot({ path: `test-results/on-device/${name}.png`, ...options })
  }
}

const payloadOf = (url) => {
  const parsed = new URL(url)
  return { parsed, payload: JSON.parse(parsed.searchParams.get("text")) }
}

// Summaries are off in this build: no engine setting, no Summarize in the story, nothing launched or
// sent. On the open Duo the page of Catch up stands beside the story and keeps its own buttons.
const expectSummariesOff = async (page, errors, requests) => {
  await expect(page.locator(".article-title")).toContainText(TITLE)
  await expect(
    page.locator(".article-container").getByRole("button", { name: "Summarize", exact: true }),
  ).toHaveCount(0)
  await expect(page.getByTestId("article-intelligence-summary")).toHaveCount(0)
  expect(await launches(page)).toEqual([])
  expect(requests).toEqual([])
  expect(errors).toEqual([])
}

const expectTarget = async (locator, min = 44) => {
  const box = await locator.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(min)
  expect(box.width).toBeGreaterThanOrEqual(44)
}

test("ON-DEVICE-1: the Summary engine and language choices persist, with the setup guide", async ({
  mock,
  openApp,
}) => {
  for (const viewport of AI_BUILD ? [COMPACT, WIDE] : [WIDE]) {
    await mock.dataset("morning")
    const { page, context, errors } = await openApp({
      ...viewport,
      path: null,
      touch: viewport === COMPACT,
      provisionedApiKey: true,
    })
    await pretendIPhone(context)
    await recordAi(page)
    await page.goto("/settings")
    const dialog = page.getByRole("dialog", { name: "Settings" })
    const aiSummariesTab = page.locator('[data-settings-tab-key="ai-summaries"]')
    const setting = page.getByTestId("summary-engine-setting")
    if (!AI_BUILD) {
      // Without the AI build the AI & summaries tab is not registered at all (it would render
      // empty), so it must not appear — even with a provisioned API key. Settings mounts
      // asynchronously after the /settings redirect (the tabs load lazily), so wait for a
      // known tab and open Reading & gestures first: asserting absence on a page that has not
      // loaded yet would pass with zero tabs even in a build with AI.
      await expect(dialog).toBeVisible()
      await expect(page.locator('[data-settings-tab-key="general"]')).toBeVisible()
      await page.getByRole("tab", { name: "Reading & gestures", exact: true }).click()
      await expect(page.locator('[data-settings-panel-key="reading"]')).toBeVisible()
      await expect(aiSummariesTab).toHaveCount(0)
      await expect(setting).toHaveCount(0)
      expect(errors).toEqual([])
      return
    }
    await aiSummariesTab.click()
    await expect(setting).toBeVisible()
    if (viewport === COMPACT) {
      // The AI & summaries page exists only while the API key is provisioned. Removing the key
      // (a storage event, as another tab signing out sends) must take compact Settings back
      // to the category list — not leave the stale page selected — and Escape must then
      // close Settings in a single press.
      await setStoredApiKey(page, null)
      await expect(page.locator('[data-settings-tab-key="ai-summaries"]')).toHaveCount(0)
      await expect(page.locator('[data-settings-panel-key="ai-summaries"]')).toHaveCount(0)
      await expect(page.locator(".settings-compact")).toHaveAttribute("data-settings-page", "list")
      await expect(dialog.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible()
      // Restoring the key must not reopen the page by itself: the list stays.
      await setStoredApiKey(page, 9)
      await expect(page.locator('[data-settings-tab-key="ai-summaries"]')).toHaveCount(1)
      await expect(page.locator(".settings-compact")).toHaveAttribute("data-settings-page", "list")
      await expect(page.locator('[data-settings-panel-key="ai-summaries"]')).toHaveCount(0)
      // One Escape closes Settings from the list.
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      // Back in: Settings reopens on the list and the page is reachable again with one tap.
      await page.goto("/settings")
      await expect(dialog).toBeVisible()
      await expect(page.locator(".settings-compact")).toHaveAttribute("data-settings-page", "list")
      await page.locator('[data-settings-tab-key="ai-summaries"]').click()
      await expect(setting).toBeVisible()
    }
    const server = setting.getByRole("radio", { name: "NewsFlux server" })
    const shortcut = setting.getByRole("radio", { name: "On this iPhone (Shortcut)" })
    await expect(server).toBeChecked()
    await expect(setting.getByRole("textbox", { name: "Shortcut name" })).toHaveCount(0)

    await setting.getByText("On this iPhone (Shortcut)").click()
    await expect(shortcut).toBeChecked()
    const name = setting.getByRole("textbox", { name: "Shortcut name" })
    await expect(name).toHaveValue("NewsFlux Summary")
    await name.fill("Night Summary")
    await name.press("Enter")
    const row = page.locator(".setting-row", { has: setting })
    await row.evaluate((node) => node.scrollIntoView({ block: "start" }))
    await shoot(page, `settings-engine-${viewport.width}-dark`)

    // Summary language: English is offered.
    const language = page.locator(".ai-language-select")
    await language.scrollIntoViewIfNeeded()
    await language.click()
    await page.locator(".ai-language-select-popup").getByText("English", { exact: true }).click()
    await expect(language).toContainText("English")

    // A fresh load: the choices come back from storage.
    await page.goto("/")
    await page.goto("/settings")
    await page.locator('[data-settings-tab-key="ai-summaries"]').click()
    const again = page.getByTestId("summary-engine-setting")
    await expect(again.getByRole("radio", { name: "On this iPhone (Shortcut)" })).toBeChecked()
    await expect(again.getByRole("textbox", { name: "Shortcut name" })).toHaveValue("Night Summary")
    await expect(page.locator(".ai-language-select")).toContainText("English")
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("settings")))
    expect(stored).toMatchObject({
      aiSummaryEngine: "shortcut",
      aiSummaryShortcutName: "Night Summary",
      aiSummaryLanguage: "en",
    })

    // The setup guide: the steps name the Shortcut and the actions, and say how to test it.
    const toggle = again.getByRole("button", { name: "How to set up the Shortcut" })
    await expectTarget(toggle, viewport === COMPACT ? 48 : 44)
    await toggle.click()
    const guide = again.getByTestId("shortcut-setup-guide")
    await expect(guide).toBeVisible()
    await expect(guide.locator("ol > li")).toHaveCount(8)
    await expect(guide).toContainText("“Night Summary”")
    await expect(guide).toContainText("Use Model")
    await expect(guide).toContainText("On-Device")
    await expect(guide).toContainText("can't check which model")
    await expect(again.getByRole("button", { name: "Test the Shortcut" })).toBeVisible()
    // Readable: nothing in the guide overflows the window.
    const overflow = await guide.evaluate((node) => node.scrollWidth - node.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await guide.evaluate((node) => node.scrollIntoView({ block: "start" }))
    await shoot(page, `setup-guide-${viewport.width}-dark`)
    expect(errors).toEqual([])
    await context.close()
  }
})

test("ON-DEVICE-2: Summarize opens the Shortcut with the article and language, and a pasted answer shows under the Shortcut label", async ({
  mock,
  openApp,
}) => {
  const { page, context, errors, requests } = await openReader(openApp, mock)
  if (!AI_BUILD) {
    await expectSummariesOff(page, errors, requests)
    return
  }
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  expect(await launches(page)).toEqual([])
  // The tap on Summarize opens the Shortcut itself: no second tap in the sheet.
  await openSheet(page)
  await expect(sheet(page).getByTestId("shortcut-summary-waiting")).toContainText(
    "Your Shortcut “NewsFlux Summary” is running.",
  )
  await expect.poll(() => launches(page)).toHaveLength(1)
  await expect(sheet(page).getByRole("button", { name: "Summarize with AI" })).toHaveCount(0)
  const [url] = await launches(page)
  // A Safari tab (not the installed app): x-callback back to this origin, in the fragment.
  expect(url.startsWith("shortcuts://x-callback-url/run-shortcut?")).toBe(true)
  const { parsed, payload } = payloadOf(url)
  expect(parsed.searchParams.get("name")).toBe("NewsFlux Summary")
  expect(parsed.searchParams.get("input")).toBe("text")
  const { origin } = new URL(page.url())
  expect(parsed.searchParams.get("x-success")).toBe(`${origin}/#nf-shortcut=success`)
  expect(Object.keys(payload).toSorted()).toEqual(["nonce", "prompt", "v"])
  expect(payload.nonce).toMatch(NONCE_PATTERN)
  expect(payload.prompt).toContain("Write the summary in English.")
  expect(payload.prompt).toContain(`Title: ${TITLE}`)
  expect(payload.prompt).not.toMatch(/<[a-z]/u)
  // Nothing went to the Summary API, not even the model catalog.
  expect(requests).toEqual([])

  const waiting = sheet(page).getByTestId("shortcut-summary-waiting")
  await expect(waiting).toContainText("Your Shortcut “NewsFlux Summary” is running.")
  // Chromium never leaves for Shortcuts: the app says so after a moment.
  await expect(waiting).toContainText("Shortcuts didn't open.", { timeout: 8000 })
  for (const button of await waiting.getByRole("button").all()) {
    await expectTarget(button, 48)
  }

  // A forged answer (another nonce) is refused and nothing is shown.
  const forged = `NFS1 ${"f".repeat(32)}\nForged text for another request.`
  await page.evaluate((text) => navigator.clipboard.writeText(text), forged)
  await waiting.getByRole("button", { name: "Paste summary" }).click()
  await expect(waiting).toContainText("belongs to a different request")
  await expect(page.getByText("Forged text for another request.")).toHaveCount(0)

  // Text without the NFS1 header is refused too.
  await page.evaluate(() => navigator.clipboard.writeText("Just some copied text"))
  await waiting.getByRole("button", { name: "Paste summary" }).click()
  await expect(waiting).toContainText("isn't a NewsFlux Shortcut result")

  const answer = `NFS1 ${payload.nonce}\nThe early canal boats run on time.\n- <b>Two</b> boats run before dawn.`
  await page.evaluate((text) => navigator.clipboard.writeText(text), answer)
  await waiting.getByRole("button", { name: "Paste summary" }).click()
  const result = sheet(page).getByTestId("shortcut-summary-result")
  await expect(result).toBeVisible()
  await expect(sheet(page).locator(".article-intelligence-summary__meta")).toHaveText(
    "Made by your Shortcut “NewsFlux Summary” on this iPhone.",
  )
  await expect(
    sheet(page).getByText("Summary · on this iPhone (Shortcut)", { exact: true }),
  ).toHaveCount(0)
  await expect(result).toContainText("The early canal boats run on time.")
  // Plain text: the markup is shown as written, never rendered.
  await expect(result).toContainText("<b>Two</b> boats run before dawn.")
  await expect(result.locator("b")).toHaveCount(0)
  await expect(
    result.getByText("Made by your Shortcut “NewsFlux Summary” on this iPhone.", { exact: true }),
  ).toHaveCount(1)
  await expect(result).not.toContainText(/Apple Intelligence|private/iu)
  await shoot(page, "shortcut-summary-951-dark")
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test("ON-DEVICE-3: an x-callback answer lands on its own article; one with a wrong nonce is ignored", async ({
  mock,
  openApp,
}) => {
  const { page, errors, requests } = await openReader(openApp, mock, { viewport: COMPACT })
  if (!AI_BUILD) {
    await expectSummariesOff(page, errors, requests)
    return
  }
  await expect(page.getByTestId("article-intelligence-summary")).toHaveCount(0)
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect.poll(() => launches(page)).toHaveLength(1)
  const [url] = await launches(page)
  const { payload } = payloadOf(url)

  // A callback with another nonce: removed from the address, nothing attached anywhere.
  const forged = encodeURIComponent(`NFS1 ${"0".repeat(32)}\nForged callback text.`)
  await page.goto(`/#nf-shortcut=success?result=${forged}`)
  await expect.poll(() => new URL(page.url()).hash).toBe("")
  expect(page.url()).not.toContain("result")
  await page.goto("/catch-up/entry/501")
  await expect(page.locator(".article-title")).toContainText(TITLE)
  await expect(page.getByText("Forged callback text.")).toHaveCount(0)
  await expect(page.getByTestId("shortcut-summary-result")).toHaveCount(0)

  // The real answer, as Shortcuts appends it (to the query here): back on article 501, shown under
  // the Shortcut label, and the address no longer carries it.
  const result = encodeURIComponent(`NFS1 ${payload.nonce}\nBoats leave the harbour before dawn.`)
  await page.goto(`/?result=${result}#nf-shortcut=success`)
  await expect(page).toHaveURL(/\/catch-up\/entry\/501$/u)
  expect(page.url()).not.toContain("result")
  // The return opens the sheet by itself, with the answer already in it.
  const answer = sheet(page).getByTestId("shortcut-summary-result")
  await expect(sheet(page)).toBeVisible()
  await expect(answer).toContainText("Boats leave the harbour before dawn.")
  await expect(answer).toContainText("Made by your Shortcut “NewsFlux Summary” on this iPhone.")
  // The return only shows the answer: nothing is launched or sent again.
  expect(await launches(page)).toEqual([])
  await answer.scrollIntoViewIfNeeded()
  await shoot(page, "shortcut-summary-466-dark")

  // Used once: the same callback again is refused, and another article opens without a sheet.
  await page.goto(`/?result=${result}#nf-shortcut=success`)
  await expect(page).not.toHaveURL(/entry\/501/u)
  await page.goto("/catch-up/entry/502")
  await expect(page.getByTestId("shortcut-summary-result")).toHaveCount(0)
  await expect(sheet(page)).toHaveCount(0)
  expect(requests).toEqual([])

  // "Use NewsFlux instead" while the Shortcut waits: the server is asked, and the sheet no longer
  // claims the Shortcut.
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect(sheet(page).getByTestId("shortcut-summary-waiting")).toContainText(
    "Your Shortcut “NewsFlux Summary” is running.",
  )
  await expect.poll(() => launches(page)).toHaveLength(1)
  await sheet(page).getByRole("button", { name: "Use NewsFlux instead" }).click()
  await expect.poll(() => requests.filter(({ path }) => path.endsWith("/summary")).length).toBe(1)
  await expect(sheet(page).locator(".summary-sheet__summary")).toHaveAttribute(
    "data-engine",
    "server",
  )
  await expect(sheet(page).getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  await expect(sheet(page).getByTestId("shortcut-summary-waiting")).toHaveCount(0)
  expect(errors).toEqual([])
})

test("ON-DEVICE-4: on Android the server answers, nothing offers a Shortcut, and the stored choice stays", async ({
  mock,
  openApp,
}) => {
  const { page, errors, requests } = await openReader(openApp, mock, { iphone: false })
  if (!AI_BUILD) {
    await expectSummariesOff(page, errors, requests)
    return
  }
  await openSheet(page)
  await expect(sheet(page).locator(".summary-sheet__summary")).toHaveAttribute(
    "data-engine",
    "server",
  )
  await expect(sheet(page).getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  await expect(sheet(page)).not.toContainText(/Shortcut|on this iPhone/u)
  await expect.poll(() => requests.filter(({ path }) => path.endsWith("/summary")).length).toBe(1)
  expect(await launches(page)).toEqual([])
  const summary = requests.find(({ path }) => path.endsWith("/summary"))
  // English is not in the server contract: the server is asked for the article's language.
  expect(JSON.parse(summary.body).profile.language).toBe("original")
  await expect(sheet(page).getByRole("button", { name: "Try again" })).toBeVisible()
  await page.goto("/settings")
  await page.locator('[data-settings-tab-key="ai-summaries"]').click()
  await expect(page.getByRole("radio", { name: "NewsFlux server" })).toBeChecked()
  await expect(page.getByRole("radio", { name: /Shortcut/u })).toHaveCount(0)
  await expect(page.getByTestId("summary-engine-setting")).not.toContainText(/Shortcut/u)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("settings")))
  expect(stored.aiSummaryEngine).toBe("shortcut")
  expect(errors).toEqual([])
})

test("ON-DEVICE-5: with the server engine, Summarize never opens Shortcuts and sends the chosen language", async ({
  mock,
  openApp,
}) => {
  const { page, errors, requests } = await openReader(openApp, mock, {
    settings: { aiSummaryEngine: "server", aiSummaryLanguage: "pt-BR" },
  })
  if (!AI_BUILD) {
    await expectSummariesOff(page, errors, requests)
    return
  }
  await openSheet(page)
  await expect(sheet(page).locator(".summary-sheet__summary")).toHaveAttribute(
    "data-engine",
    "server",
  )
  await expect(sheet(page).getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  await expect.poll(() => requests.filter(({ path }) => path.endsWith("/summary")).length).toBe(1)
  const summary = requests.find(({ path }) => path.endsWith("/summary"))
  expect(JSON.parse(summary.body).profile.language).toBe("pt-BR")
  expect(await launches(page)).toEqual([])
  await expect(sheet(page)).not.toContainText(/Shortcut/u)
  expect(errors).toEqual([])
})

test("ON-DEVICE-6: the x-callback answer opens the sheet by itself, but only after a tap this session", async ({
  mock,
  openApp,
}) => {
  const { page, errors, requests } = await openReader(openApp, mock, { viewport: COMPACT })
  if (!AI_BUILD) {
    await expectSummariesOff(page, errors, requests)
    return
  }
  // The tap on Summarize opens the Shortcut (and is recorded as this session's tap).
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect.poll(() => launches(page)).toHaveLength(1)
  const [url] = await launches(page)
  const { payload } = payloadOf(url)

  // An answer that arrives with no tap in this session (the tap marker is gone) does not open the
  // sheet by itself; Summarize still shows it, without launching or sending anything.
  await page.evaluate(() => sessionStorage.removeItem("newsflux.shortcutSummary.tapAt"))
  const untapped = encodeURIComponent(`NFS1 ${payload.nonce}\nAnswer without a tap this session.`)
  await page.goto(`/?result=${untapped}#nf-shortcut=success`)
  await expect(page).toHaveURL(/\/catch-up\/entry\/501$/u)
  await expect(page.locator(".article-title")).toContainText(TITLE)
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByTestId("shortcut-summary-result")).toHaveCount(0)
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect(sheet(page).getByTestId("shortcut-summary-result")).toContainText(
    "Answer without a tap this session.",
  )
  expect(await launches(page)).toEqual([])

  // Another article, a fresh tap and a fresh answer: on the return the sheet opens by itself.
  await page.goto("/catch-up/entry/502")
  await expect(page.locator(".article-title")).toContainText("A bakery that opens at four")
  // 501's answer does not open 502's sheet.
  await expect(sheet(page)).toHaveCount(0)
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect.poll(() => launches(page)).toHaveLength(1)
  const [secondUrl] = await launches(page)
  const { payload: secondPayload } = payloadOf(secondUrl)
  const returned = encodeURIComponent(
    `NFS1 ${secondPayload.nonce}\nThe bakery queue answer came back by itself.`,
  )
  await page.goto(`/?result=${returned}#nf-shortcut=success`)
  await expect(page).toHaveURL(/\/catch-up\/entry\/502$/u)
  await expect(page.locator(".article-title")).toContainText("A bakery that opens at four")
  // The sheet opened by itself, with the answer, and nothing was launched or sent on the return.
  const answer = sheet(page).getByTestId("shortcut-summary-result")
  await expect(sheet(page)).toBeVisible()
  await expect(answer).toContainText("The bakery queue answer came back by itself.")
  await expect(sheet(page).locator(".article-intelligence-summary__meta")).toHaveText(
    "Made by your Shortcut “NewsFlux Summary” on this iPhone.",
  )
  await expect(
    sheet(page).getByText("Summary · on this iPhone (Shortcut)", { exact: true }),
  ).toHaveCount(0)
  expect(await launches(page)).toEqual([])
  expect(requests).toEqual([])

  // At most once per answer, even after a reload: the shown marker persisted with the answer, so
  // the reloaded page does not open the sheet by itself — Summarize still shows the answer.
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await page.reload()
  await expect(page.locator(".article-title")).toContainText("A bakery that opens at four")
  await expect(sheet(page)).toHaveCount(0)
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "Summarize", exact: true })
    .click()
  await expect(sheet(page).getByTestId("shortcut-summary-result")).toContainText(
    "The bakery queue answer came back by itself.",
  )
  expect(await launches(page)).toEqual([])
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

// LEFTOVERS-AI-CIRCLES: the checkbox circles of Focus and Structure sit on the line of their first text.
test("LEFTOVERS-AI-CIRCLES: each Focus and Structure circle is centred on the first line of its text", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({ ...WIDE, path: null, provisionedApiKey: true })
  await page.goto("/settings")
  if (!AI_BUILD) {
    // Without the AI build the tab is not registered (see ON-DEVICE-1).
    await expect(page.locator('[data-settings-tab-key="ai-summaries"]')).toHaveCount(0)
    expect(errors).toEqual([])
    return
  }
  await page.locator('[data-settings-tab-key="ai-summaries"]').click()
  const groups = page.locator(".ai-checkbox-list")
  await expect(groups.first()).toBeVisible()
  const count = await groups.count()
  expect(count).toBeGreaterThanOrEqual(1)
  for (let group = 0; group < count; group += 1) {
    const rows = groups.nth(group).locator(".arco-checkbox")
    for (let row = 0; row < (await rows.count()); row += 1) {
      const centres = await rows.nth(row).evaluate((label) => {
        const icon = label.querySelector(".arco-checkbox-mask")
        const text = label.querySelector(".arco-checkbox-text")
        const range = document.createRange()
        range.selectNodeContents(text)
        const [line] = [...range.getClientRects()]
        const iconBox = icon.getBoundingClientRect()
        return { icon: (iconBox.top + iconBox.bottom) / 2, line: (line.top + line.bottom) / 2 }
      })
      // One pixel at most between the circle and the middle of its first line.
      expect(Math.abs(centres.icon - centres.line), `row ${group}.${row}`).toBeLessThanOrEqual(1)
    }
  }
  expect(errors).toEqual([])
})
