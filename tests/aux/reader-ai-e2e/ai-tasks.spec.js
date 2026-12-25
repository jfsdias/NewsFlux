import process from "node:process"

/* eslint import/extensions: off -- Shared E2E fixture is a native Node ESM module. */
/* eslint import/no-relative-parent-imports: off -- Keep AI scenarios outside the frozen product inventory while reusing its synthetic fixtures. */
import { expect, test } from "#e2e/support/fixtures.js"

// Brief me lives in Essentials, which the shared harness leaves off unless a spec opts in.
test.use({ essentials: true })

/*
 * On-tap AI tasks with the Summary API mocked (contract v4). The default-off run is covered in
 * the main suite by AI-TAP-1; these need the explicit build-time AI enablement.
 */
test.skip(
  process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED !== "1",
  "requires explicit build-time AI UI enablement",
)

const COMPACT = { width: 466, height: 678, touch: true }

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
      notices: ["ARTICLE_SENT_TO_MODEL_PROVIDER", "PRICE_DECLARED_BY_OPERATOR"],
    },
  ],
}

const provenance = (request, promptVersion) => ({
  content_origin: "ORIGINAL_MINIFLUX",
  content_fingerprint: "b".repeat(64),
  provider_id: "litellm",
  model_id: request.model_id,
  effective_model_id: "synthetic-model",
  prompt_version: promptVersion,
  task_version: "ai-task-v1",
  fallback_used: false,
})

const routeCatalog = (page) =>
  page.route("**/api/ai/v1/models", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(catalog) }),
  )

// The first page of a run compiles on the Vite dev server; allow for that cold start.
const COLD_START = { timeout: 30_000 }

const json = (route, status, body) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

const BRIEFING_HTTP = { partial: 200, insufficient: 422, unavailable: 503 }

// The server's answer to a briefing; each point cites the first of the stories it was asked about.
const answerBriefing =
  (status, points = []) =>
  (route) => {
    const request = route.request().postDataJSON()
    const [first] = request.entry_ids
    return json(route, BRIEFING_HTTP[status], {
      schema_version: "4",
      task: "briefing",
      request_id: request.request_id,
      entry_id: first,
      entry_ids: request.entry_ids,
      status,
      language: request.language,
      bullets: points.map((text) => ({ text, entry_ids: [first] })),
      limitations: [],
      provenance: provenance(request, "essentials-briefing-v1-litellm"),
    })
  }

const refuse = (code, status) => (route) =>
  json(route, status, {
    schema_version: "1",
    request_id: route.request().postDataJSON().request_id,
    error: { code, retryable: true },
  })

const block = (id, kind, text, extra = {}) => ({
  id,
  kind,
  level: null,
  list: null,
  continues: false,
  text,
  ...extra,
})

test("AI_TASKS_BRIEFING: Brief me runs only on tap and cites the Essentials it used", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openApp({
    path: "/",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  await routeCatalog(page)
  const requests = []
  await page.route("**/api/ai/v1/entries/*/summary", async (route) => {
    const request = JSON.parse(route.request().postData() ?? "{}")
    requests.push({ path: new URL(route.request().url()).pathname, body: request })
    const [first, second, third = second] = request.entry_ids
    await json(route, 200, {
      schema_version: "4",
      task: "briefing",
      request_id: request.request_id,
      entry_id: first,
      entry_ids: request.entry_ids,
      status: "partial",
      language: request.language,
      bullets: [
        { text: "Synthetic briefing point one.", entry_ids: [first, second] },
        { text: "Synthetic briefing point two.", entry_ids: [third] },
        { text: "Synthetic briefing point three.", entry_ids: [second] },
      ],
      limitations: ["Built only from titles and short excerpts."],
      provenance: provenance(request, "essentials-briefing-v1-litellm"),
    })
  })

  const essentials = page.getByRole("region", { name: "Essentials", exact: true })
  await expect(essentials).toBeVisible(COLD_START)
  const brief = page.getByRole("button", { name: "Brief me" })
  await expect(brief).toBeVisible()
  const box = await brief.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(43.5)
  expect(requests).toEqual([])

  await brief.click()
  const panel = page.getByRole("region", { name: "AI briefing" })
  await expect(panel.getByText("Synthetic briefing point one.")).toBeVisible()
  await expect(panel.getByText("Synthetic briefing point three.")).toBeVisible()
  expect(requests).toHaveLength(1)
  const [{ path, body }] = requests
  expect(Object.keys(body).toSorted()).toEqual([
    "entry_ids",
    "language",
    "model_id",
    "request_id",
    "schema_version",
    "task",
  ])
  expect(body.task).toBe("briefing")
  expect(body.entry_ids.length).toBeGreaterThanOrEqual(2)
  expect(body.entry_ids.length).toBeLessThanOrEqual(8)
  expect(path).toBe(`/api/ai/v1/entries/${body.entry_ids[0]}/summary`)

  // Hide and show again: served from the in-memory cache, no second request.
  await panel.getByRole("button", { name: "Hide" }).click()
  await page.getByRole("button", { name: "Show briefing" }).click()
  await expect(panel.getByText("Synthetic briefing point one.")).toBeVisible()
  expect(requests).toHaveLength(1)

  const cite = panel.getByRole("link", { name: /^Open story 1:/u }).first()
  const citeBox = await cite.boundingBox()
  expect(citeBox.height).toBeGreaterThanOrEqual(43.5)
  await cite.click()
  await expect(page).toHaveURL(new RegExp(`/entry/${body.entry_ids[0]}$`, "u"))
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("AI_TASKS_BRIEFING_FAILS: whatever goes wrong is said in the panel, can be asked again, and the Essentials stay as they are", async ({
  openApp,
  mock,
}) => {
  test.slow()
  const { page, errors } = await openApp({
    path: "/",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  const catalogs = {
    down: (route) => json(route, 503, {}),
    "without the model": (route) =>
      json(route, 200, {
        ...catalog,
        models: [
          { ...catalog.models[0], available: false, unavailable_reason: "RUNTIME_UNAVAILABLE" },
          { ...catalog.models[0], id: "mistral-small", label: "Another" },
        ],
      }),
    up: (route) => json(route, 200, catalog),
  }
  let answerCatalog = catalogs.up
  let answerSummary = answerBriefing("partial", ["Synthetic briefing point one."])
  let asked = 0
  await page.route("**/api/ai/v1/models", (route) => answerCatalog(route))
  await page.route("**/api/ai/v1/entries/*/summary", (route) => {
    asked += 1
    return answerSummary(route)
  })

  const stories = page.locator("li.home-essentials-item")
  await expect(stories.first()).toBeVisible(COLD_START)
  // Without the icons: they load at their own time.
  const titles = stories.locator(".home-essentials-title")
  const before = await titles.allTextContents()
  expect(before.length).toBeGreaterThan(1)
  const panel = page.getByRole("region", { name: "AI briefing" })
  const retry = panel.getByRole("button", { name: "Try again" })
  const start = page.getByRole("button", { name: "Brief me" })

  await test.step("the list of models cannot be read", async () => {
    answerCatalog = catalogs.down
    await start.click()
    await expect(panel.getByRole("status")).toContainText("CATALOG_UNAVAILABLE")
    expect(asked).toBe(0)
  })

  await test.step("the server is busy, then has no network, then answers nonsense", async () => {
    answerCatalog = catalogs.up
    answerSummary = refuse("SUMMARY_BUSY", 429)
    await retry.click()
    await expect(panel.getByRole("status")).toContainText("is busy. Try again in a moment.")
    answerSummary = (route) => route.abort()
    await retry.click()
    await expect(panel.getByRole("status")).toContainText("NETWORK")
    answerSummary = (route) => json(route, 200, { bullets: ["Not from the contract."] })
    await retry.click()
    await expect(panel.getByRole("status")).toContainText("INVALID_RESPONSE")
    await expect(page.getByText("Not from the contract.")).toHaveCount(0)
    expect(asked).toBe(3)
  })

  await test.step("the model has nothing to give", async () => {
    answerSummary = answerBriefing("unavailable")
    await retry.click()
    await expect(panel.getByRole("status")).toHaveText("A briefing is not available right now.")
    answerSummary = answerBriefing("insufficient")
    await retry.click()
    await expect(panel.getByRole("status")).toHaveText(
      "There is not enough text in these stories for a briefing.",
    )
  })

  await test.step("the chosen model is off and another is not: said so, and no other is asked", async () => {
    await panel.getByRole("button", { name: "Hide" }).click()
    answerCatalog = catalogs["without the model"]
    asked = 0
    await start.click()
    await expect(panel.getByRole("status")).toContainText("No other model was used.")
    expect(asked).toBe(0)
  })

  await test.step("nothing else on Home changed, and it works again when the server does", async () => {
    expect(await titles.allTextContents()).toEqual(before)
    await panel.getByRole("button", { name: "Hide" }).click()
    answerCatalog = catalogs.up
    answerSummary = answerBriefing("partial", ["Synthetic briefing point one."])
    await start.click()
    await expect(panel.getByText("Synthetic briefing point one.")).toBeVisible()
  })
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("AI_TASKS_BRIEFING_WAIT: a story can be read while the briefing is written, and it is there on the way back", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  await routeCatalog(page)
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  let asked = 0
  await page.route("**/api/ai/v1/entries/*/summary", async (route) => {
    asked += 1
    await held
    await answerBriefing("partial", ["Synthetic briefing point one."])(route)
  })
  const start = page.getByRole("button", { name: "Brief me" })
  await expect(start).toBeVisible(COLD_START)
  await start.click()
  const panel = page.getByRole("region", { name: "AI briefing" })
  await expect(panel.getByRole("status")).toHaveText("Writing the briefing…")

  await page.locator("li.home-essentials-item a").first().click()
  await expect(page).toHaveURL(/\/entry\/\d+$/u)
  await expect(page.locator(".article-body")).toBeVisible()
  release()
  await page.goBack()
  await expect(panel.getByText("Synthetic briefing point one.")).toBeVisible()
  expect(asked).toBe(1)
  expect(errors).toEqual([])
})

// The rail auto-hides while reading down (scrolling to a banner button counts), and a user brings it
// back by scrolling up. Do the same, then wait for the rail to actually be back before clicking it.
async function openRailMore(page, rail) {
  await expect(async () => {
    if ((await rail.getAttribute("data-chrome-state")) !== "VISIBLE") {
      await page.mouse.move(200, 300)
      await page.mouse.wheel(0, -60)
    }
    await expect(rail).toHaveAttribute("data-chrome-state", "VISIBLE", { timeout: 500 })
  }).toPass()
  await rail.getByRole("button", { name: "More actions", exact: true }).click()
}

test("AI_TASKS_TRANSLATE: Translate shows the article in place, keeps code, retries a failed chunk and restores the original", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/1",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page.getByRole("heading", { name: "Subtítulo" })).toBeVisible(COLD_START)
  await routeCatalog(page)
  const requests = []
  let refusals = 0
  await page.route("**/api/ai/v1/entries/1/summary", async (route) => {
    const request = JSON.parse(route.request().postData() ?? "{}")
    requests.push(request)
    if (request.chunk_index === 1 && refusals === 0) {
      refusals += 1
      await json(route, 429, {
        schema_version: "1",
        request_id: request.request_id,
        error: { code: "SUMMARY_BUSY", retryable: true },
      })
      return
    }
    const base = {
      schema_version: "4",
      task: "translate",
      request_id: request.request_id,
      entry_id: 1,
      status: "partial",
      target_language: request.target_language,
      chunk_index: request.chunk_index,
      chunk_count: 2,
      limitations: [],
      provenance: provenance(request, "article-translation-v1-litellm"),
    }
    if (request.chunk_index === 1 && refusals === 1) {
      refusals += 1
      await route.fulfill({
        status: 503,
        headers: { "X-NewsFlux-Account-Failure": "NO_CREDIT" },
        json: { ...base, status: "unavailable", blocks: [] },
      })
      return
    }
    await json(route, 200, {
      ...base,
      blocks:
        request.chunk_index === 0
          ? [
              block("b1", "heading", "Synthetic translated subtitle", { level: 2 }),
              block("b2", "paragraph", "Synthetic translated paragraph."),
            ]
          : [block("b3", "code", "const x = 1")],
    })
  })

  // The immersive reader's rail (the default) reaches the same More sheet as the classic bar.
  const bar = page.getByTestId("reader-rail")
  await openRailMore(page, bar)
  const sheet = page.getByRole("dialog", { name: "More", exact: true })
  await sheet.getByRole("button", { name: "Translate with AI" }).click()

  const banner = page.getByTestId("article-translation-banner")
  await expect(banner).toBeVisible()
  await expect(page.getByRole("heading", { name: "Synthetic translated subtitle" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Subtítulo" })).toHaveCount(0)
  await expect(banner.getByText(/part of the article could not be translated/u)).toBeVisible()
  await expect(page.getByText(/The rest of the article is not translated yet/u)).toBeVisible()
  await expect(banner).not.toContainText("has no credit")
  // The model's account runs out half way: the banner says so, and that another model is needed.
  await banner.getByRole("button", { name: "Try again" }).click()
  await expect(banner).toContainText("has no credit or active plan")
  await expect(banner.getByText(/part of the article could not be translated/u)).toBeVisible()
  await banner.getByRole("button", { name: "Try again" }).click()
  await expect(banner.getByText("Translated by AI", { exact: true })).toBeVisible()
  await expect(page.locator(".article-body pre code")).toHaveText("const x = 1")
  expect(requests.map((request) => request.chunk_index)).toEqual([0, 1, 1, 1])
  for (const request of requests) {
    expect(Object.keys(request).toSorted()).toEqual([
      "chunk_index",
      "model_id",
      "request_id",
      "schema_version",
      "target_language",
      "task",
    ])
    expect(request.target_language).toBe("en")
  }

  await banner.getByRole("button", { name: "Show original" }).click()
  await expect(banner).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Subtítulo" })).toBeVisible()

  // Back to the translation: kept in memory, no new request.
  await openRailMore(page, bar)
  await sheet.getByRole("button", { name: "Translate with AI" }).click()
  await expect(page.getByRole("heading", { name: "Synthetic translated subtitle" })).toBeVisible()
  expect(requests).toHaveLength(4)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

// "Automatic" on the server: a main model and its backup.
const serverModel = (id, label, provider) => ({
  id,
  label,
  provider,
  status: "AVAILABLE",
  available: true,
  unavailable_reason: null,
  requires_paid_authorization: false,
  checks: {
    discovered: true,
    compatible: true,
    operator_approved: true,
    pricing_verified: false,
    paid_authorized: false,
    transfer_authorized: true,
  },
  pricing: {
    status: "gateway_governed",
    input_usd_per_million: null,
    output_usd_per_million: null,
  },
  limits: {
    max_input_tokens: 16_000,
    max_output_tokens: 2048,
    requests_per_minute: 5,
    timeout_seconds: 40,
  },
  notices: ["ARTICLE_SENT_TO_MODEL_PROVIDER"],
})
const catalogWithBackup = {
  schema_version: "2",
  default_model_id: "gw-main",
  default_fallback_model_id: "gw-backup",
  task_fallback: true,
  profile_version: "summary-profile-v1",
  default_profile: {},
  discovery: { status: "OK" },
  policy: { status: "KEY_AUTHORITY" },
  models: [
    serverModel("gw-main", "Main model", "main-provider"),
    serverModel("gw-backup", "Backup model", "backup-provider"),
  ],
}
const askedModels = ({ model_id, fallback_model_id = null }) => [model_id, fallback_model_id]

// One part of three; `backupAnswers` says which model wrote it.
const answerPart = (route, backupAnswers) => {
  const request = route.request().postDataJSON()
  const number = request.chunk_index + 1
  return json(route, 200, {
    schema_version: "4",
    task: "translate",
    request_id: request.request_id,
    entry_id: 1,
    status: "partial",
    target_language: request.target_language,
    chunk_index: request.chunk_index,
    chunk_count: 3,
    blocks: [block(`b${number}`, "paragraph", `Synthetic translated part ${number}.`)],
    limitations: [],
    provenance: {
      ...provenance(request, "article-translation-v1-litellm"),
      fallback_used: backupAnswers,
    },
  })
}

test("AI_TASKS_TRANSLATE_BACKUP: when the main model is down its backup translates, is asked first from then on, and is named", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/1",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page.getByRole("heading", { name: "Subtítulo" })).toBeVisible(COLD_START)
  await page.route("**/api/ai/v1/models", (route) => json(route, 200, catalogWithBackup))
  const requests = []
  await page.route("**/api/ai/v1/entries/1/summary", (route) => {
    const request = route.request().postDataJSON()
    requests.push(request)
    // The main model never answers here: only a request that asks it first needs the backup.
    return answerPart(route, request.model_id === "gw-main")
  })
  const rail = page.getByTestId("reader-rail")
  await openRailMore(page, rail)
  const sheet = page.getByRole("dialog", { name: "More", exact: true })
  await sheet.getByRole("button", { name: "Translate with AI" }).click()

  const banner = page.getByTestId("article-translation-banner")
  await expect(banner.getByText("Translated by AI", { exact: true })).toBeVisible()
  await expect(page.getByText("Synthetic translated part 3.")).toBeVisible()
  await expect(banner.getByText(/^Model: Backup model ·/u)).toBeVisible()
  expect(requests.map((request) => askedModels(request))).toEqual([
    ["gw-main", "gw-backup"],
    ["gw-backup", "gw-main"],
    ["gw-backup", "gw-main"],
  ])
  expect(requests[0].fallback_consent).toEqual({ paid: false, cross_provider: true })
  expect(errors).toEqual([])
})

test("AI_SUMMARY_BACKUP_REASON: the note under a summary says why the main model did not write it", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/1",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page.getByRole("heading", { name: "Subtítulo" })).toBeVisible(COLD_START)
  await page.route("**/api/ai/v1/models", (route) => json(route, 200, catalogWithBackup))
  await page.route("**/api/ai/v1/entries/1/summary", (route) => {
    const request = route.request().postDataJSON()
    expect([request.primary_model_id, request.fallback_model_id]).toEqual(["gw-main", "gw-backup"])
    return route.fulfill({
      headers: { "X-NewsFlux-Account-Failure": "KEY_REFUSED" },
      json: {
        schema_version: "3",
        request_id: request.request_id,
        entry_id: 1,
        status: "partial",
        content_scope: "partial",
        summary: "Synthetic summary of the backup.",
        summary_paragraph_ids: ["p1"],
        key_points: [{ text: "Synthetic point.", paragraph_ids: ["p1"] }],
        facts: [],
        implications: [],
        action_points: [],
        open_questions: [],
        limitations: [],
        profile: request.profile,
        provenance: {
          content_origin: "ORIGINAL_MINIFLUX",
          content_fingerprint: "b".repeat(64),
          provider_id: "litellm",
          requested_model_id: "gw-main",
          primary_model_id: "gw-main",
          fallback_model_id: "gw-backup",
          effective_model_id: "gw-backup",
          effective_model_alias: "synthetic-backup",
          fallback_used: true,
          // What an installed app knows; the header names the real reason.
          fallback_reason: "PRIMARY_UPSTREAM_UNAVAILABLE",
          fallback_outcome: "USED",
          attempts: 2,
          pricing_class: "free",
          prompt_version: "editorial-summary-v2-profile-litellm",
          profile_version: "summary-profile-v1",
        },
      },
    })
  })
  await page.getByTestId("reader-rail").getByRole("button", { name: "Summarize" }).click()
  const summary = page.getByRole("dialog", { name: "Summary" })
  await expect(summary).toContainText("Synthetic summary of the backup.")
  await expect(summary).toContainText(
    "The provider of Main model refused the server's key; the fallback model Backup model answered",
  )
  await expect(summary).not.toContainText("temporarily unavailable")
  expect(errors).toEqual([])
})

test("AI_TASKS_BRIEFING_BACKUP: the briefing names the model that wrote it, and a server from before this is never sent a backup", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/",
    ...COMPACT,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  let answeredCatalog = { ...catalogWithBackup, task_fallback: undefined }
  await page.route("**/api/ai/v1/models", (route) => json(route, 200, answeredCatalog))
  const requests = []
  await page.route("**/api/ai/v1/entries/*/summary", (route) => {
    const request = route.request().postDataJSON()
    requests.push(request)
    if (!request.fallback_model_id) {
      return answerBriefing("unavailable")(route)
    }
    const [first] = request.entry_ids
    return json(route, 200, {
      schema_version: "4",
      task: "briefing",
      request_id: request.request_id,
      entry_id: first,
      entry_ids: request.entry_ids,
      status: "partial",
      language: request.language,
      bullets: [{ text: "Synthetic point of the backup.", entry_ids: [first] }],
      limitations: [],
      provenance: {
        ...provenance(request, "essentials-briefing-v1-litellm"),
        fallback_used: true,
      },
    })
  })
  const start = page.getByRole("button", { name: "Brief me" })
  await expect(start).toBeVisible(COLD_START)
  await start.click()
  const panel = page.getByRole("region", { name: "AI briefing" })
  await expect(panel.getByRole("status")).toHaveText("A briefing is not available right now.")
  expect(Object.keys(requests[0])).not.toContain("fallback_consent")

  answeredCatalog = catalogWithBackup
  await panel.getByRole("button", { name: "Try again" }).click()
  await expect(panel.getByText("Synthetic point of the backup.")).toBeVisible()
  await expect(panel.getByText(/Written by AI \(Backup model\)/u)).toBeVisible()
  expect(requests.map((request) => askedModels(request))).toEqual([
    ["gw-main", null],
    ["gw-main", "gw-backup"],
  ])
  expect(errors).toEqual([])
})
