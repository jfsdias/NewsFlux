/* eslint-disable import/no-relative-parent-imports -- Shared synthetic article fixture. */
/* eslint-disable react-refresh/only-export-components -- Browser regression harness entrypoint. */
import "@arco-design/web-react/es/_util/react-19-adapter"
import "@arco-design/web-react/dist/css/arco.css"
import Polyglot from "node-polyglot"
import React, { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import pilotArticle from "../../tests/aux/pilot-e2e/article.json"

import ArticleDetail from "@/components/Article/ArticleDetail"
import { ContextProvider } from "@/components/Content/ContentContext"
import AppDataContext from "@/contexts/app-data-context"
import DesktopSidebarContext from "@/contexts/desktop-sidebar-context"
import ReaderCommandsContext from "@/contexts/reader-commands-context"
import { polyglotState } from "@/hooks/useLanguage"
import phrases from "@/locales/en-US.json"
import { authState } from "@/store/authState"
import { contentState, setActiveContent } from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { defaultIcon, feedIconsState } from "@/store/feedIconsState"
import { markReaderCoachSeen } from "@/store/readerCoachState"
import { settingsState } from "@/store/settingsState"
import "simplebar-react/dist/simplebar.min.css"
import "@/index.css"
import "@/theme.css"
import "@/liquid-glass.css"
import "@/App.css"
import "@/components/Article/ArticleDetail.css"
import "@/components/Article/ReaderStyles.css"
import "@/components/Article/littlefoot.css"
import "@/components/Content/Content.css"

const articleSummaryMode = new URLSearchParams(location.search).get("article_summary")
const autoSummary = new URLSearchParams(location.search).get("auto_summary") === "1"
// Summary language scenarios: `summary_language` is the Settings choice; `server_languages` is what the
// mock Summary API does with en/es: "old" (default: catalog without `summary_languages`, refuses en/es
// with 422), "new" (catalog lists them, accepts them) or "stale" (catalog lists them, server refuses).
const summaryLanguage = new URLSearchParams(location.search).get("summary_language")
const serverLanguages = new URLSearchParams(location.search).get("server_languages") ?? "old"
const polyglot = new Polyglot({ phrases, locale: "en-US" })
polyglotState.set({ polyglot })

const feed = {
  id: 12,
  title: "Synthetic feed",
  icon: { icon_id: 1 },
  site_url: "https://publisher.example",
  feed_url: "https://publisher.example/feed.xml",
  category: { id: 4, title: "Synthetic category" },
}
feedIconsState.setKey(1, defaultIcon)
const firstEntry = {
  id: 501,
  title: "Synthetic reader article",
  status: "unread",
  starred: true,
  feed,
  author: "Synthetic author",
  published_at: "2026-11-01T12:00:00.000Z",
  reading_time: 3,
  content:
    articleSummaryMode === "pilot-http"
      ? pilotArticle.content
      : "<p>Original Miniflux body stays visible on failure.</p>",
  url: "https://publisher.example/story-501",
  attachments: { items: [], primaryMedia: null },
}
const secondEntry = {
  ...firstEntry,
  id: 502,
  title: "Second synthetic article",
  content: "<p>Original body for entry 502.</p>",
  url: "https://publisher.example/story-502",
}

authState.set({
  server: "https://miniflux.example",
  token: "synthetic-user-api-key",
  apiKeyId: 9,
  username: "synthetic-user",
  password: "",
})
// Click-only by default so the explicit-action scenarios stay deterministic; ?auto_summary=1
// exercises automatic summaries on open.
settingsState.set({
  ...settingsState.get(),
  markReadBy: "manually",
  aiSummaryAutoOnOpen: autoSummary,
  aiSummaryAutoConsent: autoSummary,
  ...(summaryLanguage ? { aiSummaryLanguage: summaryLanguage } : {}),
})
// The immersive reader's first-run coach mark is a modal that would cover the Summarize action;
// these scenarios are about the summary, so the harness starts with it already seen.
markReaderCoachSeen()
dataState.set({ ...dataState.get(), sessionRevision: 4 })
contentState.set({
  ...contentState.get(),
  activeContent: firstEntry,
  entries: [firstEntry, secondEntry],
  infoFrom: "all",
  isArticleLoading: false,
})

let pendingSummaryResolve = null
let pendingCatalogResolve = null
let delayedCatalogUsed = false
const otherRequestLedger = []
const articleSummaryLedger = []
const syntheticModelCatalog = {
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
    {
      id: "mistral-small",
      label: "Mistral Small",
      provider: "LiteLLM",
      available: false,
      unavailable_reason: "PAID_NOT_AUTHORIZED",
      requires_paid_authorization: true,
      pricing: {
        status: "operator_declared_paid",
        input_usd_per_million: "0.15",
        output_usd_per_million: "0.6",
      },
      limits: {
        max_input_tokens: 4096,
        max_output_tokens: 512,
        requests_per_minute: 5,
        timeout_seconds: 15,
      },
      notices: ["ARTICLE_SENT_TO_MODEL_PROVIDER", "PRICE_DECLARED_BY_OPERATOR", "PAID_INFERENCE"],
    },
  ],
}

const syntheticCatalogV2 = {
  schema_version: "2",
  default_model_id: "s5-free",
  profile_version: "summary-profile-v1",
  default_profile: {},
  summary_languages: ["pt-BR", "original", "en", "es"],
  discovery: { status: "DISABLED" },
  policy: { status: "LEGACY" },
  models: [
    {
      id: "s5-free",
      label: "S5",
      provider: "LiteLLM",
      status: "AVAILABLE",
      available: true,
      unavailable_reason: null,
      requires_paid_authorization: false,
      checks: {
        discovered: null,
        compatible: true,
        operator_approved: true,
        pricing_verified: true,
        paid_authorized: false,
        transfer_authorized: true,
      },
      pricing: { status: "verified_zero", input_usd_per_million: "0", output_usd_per_million: "0" },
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
const modelCatalog = () =>
  ["new", "stale"].includes(serverLanguages) ? syntheticCatalogV2 : syntheticModelCatalog
// What a server from before en/es answers to them.
const refusesLanguage = (requestBody) =>
  serverLanguages !== "new" && ["en", "es"].includes(requestBody.profile?.language)

const syntheticPoint = (text) => [{ text, paragraph_ids: ["p1"] }]
const syntheticV2Summary = (requestUrl, requestBody) => {
  const { sections } = requestBody.profile
  const point = syntheticPoint
  return {
    schema_version: "2",
    request_id: requestBody.request_id,
    entry_id: Number(requestUrl.match(/entries\/(\d+)/)?.[1]),
    status: "partial",
    content_scope: "unknown",
    summary: "Synthetic AI summary for the current article.",
    summary_paragraph_ids: ["p1"],
    key_points: sections.includes("key_points") ? point("Synthetic grounded key point.") : [],
    facts: sections.includes("facts") ? point("Synthetic grounded fact.") : [],
    implications: [],
    action_points: sections.includes("actions") ? point("Synthetic grounded action.") : [],
    open_questions: sections.includes("limitations") ? point("Synthetic open question.") : [],
    limitations: ["Only the available Miniflux text was summarized."],
    profile: requestBody.profile,
    provenance: {
      content_origin: "ORIGINAL_MINIFLUX",
      content_fingerprint: "a".repeat(64),
      provider_id: "litellm",
      model_id: requestBody.model_id,
      effective_model_id: "synthetic-s5-free",
      prompt_version: "editorial-summary-v2-profile-litellm",
      profile_version: "summary-profile-v1",
      fallback_used: false,
    },
  }
}

const nativeFetch = globalThis.fetch
globalThis.fetch = async (url, options = {}) => {
  const requestUrl = String(url)
  if (requestUrl.endsWith("/api/ai/v1/models")) {
    if (articleSummaryMode === "pilot-http") {
      return nativeFetch(url, options)
    }
    if (articleSummaryMode === "catalog-paused" && !delayedCatalogUsed) {
      delayedCatalogUsed = true
      return new Promise((resolve) => {
        pendingCatalogResolve = () => resolve(Response.json(modelCatalog()))
      })
    }
    return Response.json(modelCatalog())
  }
  if (requestUrl.includes("/api/ai/v1/entries/")) {
    articleSummaryLedger.push({
      path: requestUrl,
      method: String(options.method ?? "GET").toUpperCase(),
      headerNames: Object.keys(options.headers ?? {}).toSorted(),
      bodyKeys: Object.keys(JSON.parse(options.body ?? "{}")).toSorted(),
      language: JSON.parse(options.body ?? "{}").profile?.language ?? null,
    })
    report()
    if (articleSummaryMode === "pilot-http") {
      return nativeFetch(url, options)
    }
    const requestBody = JSON.parse(options.body)
    const requestId = requestBody.request_id
    if (refusesLanguage(requestBody)) {
      return Response.json(
        {
          schema_version: "1",
          request_id: requestId,
          error: { code: "INVALID_REQUEST", retryable: false },
        },
        { status: 422 },
      )
    }
    const payload =
      requestBody.schema_version === "2"
        ? syntheticV2Summary(requestUrl, requestBody)
        : {
            schema_version: "1",
            request_id: requestId,
            entry_id: Number(requestUrl.match(/entries\/(\d+)/)?.[1]),
            status: "partial",
            content_scope: "unknown",
            summary: "Synthetic AI summary for the current article.",
            summary_paragraph_ids: ["p1"],
            key_points: [{ text: "Synthetic grounded key point.", paragraph_ids: ["p1"] }],
            action_points: [{ text: "Synthetic grounded action.", paragraph_ids: ["p1"] }],
            limitations: ["Only the available Miniflux text was summarized."],
            provenance: {
              content_origin: "miniflux",
              content_fingerprint: "a".repeat(64),
              provider_id: "litellm",
              deployment_id: "s5-free",
              effective_model_id: "synthetic-s5-free",
              prompt_version: "summary-v1",
            },
          }
    if (articleSummaryMode === "retry" && articleSummaryLedger.length === 1) {
      return Response.json(
        {
          schema_version: "1",
          request_id: requestId,
          error: { code: "SUMMARY_BUSY", retryable: true },
        },
        { status: 429 },
      )
    }
    if (["stale", "loading"].includes(articleSummaryMode)) {
      return new Promise((resolve) => {
        pendingSummaryResolve = () => resolve(Response.json(payload, { status: 200 }))
      })
    }
    return Response.json(payload, { status: 200 })
  }
  otherRequestLedger.push({
    url: requestUrl,
    method: String(options.method ?? "GET").toUpperCase(),
  })
  return Response.json({})
}

const results = {}
const report = () => {
  const output = document.querySelector("[data-testid='reader-harness-report']")
  const minifluxWrites = otherRequestLedger.filter((request) =>
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.method),
  ).length
  output.textContent = JSON.stringify({
    results,
    articleSummaryRequestCount: articleSummaryLedger.length,
    minifluxWrites,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
  })
  performance.mark("reader-report-published")
  output.dataset.status = Object.values(results).every(Boolean) ? "pass" : "fail"
  globalThis.__readerHarnessReport = {
    results: { ...results },
    articleSummaryRequests: articleSummaryLedger.map((request) => ({ ...request })),
    minifluxWrites,
  }
}

const waitFor = async (predicate, timeoutMs = 3000) => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}

const driveChecks = async () => {
  performance.mark("reader-checks-started")
  await waitFor(() => {
    const originalReady = document.body.textContent.includes(
      "Original Miniflux body stays visible on failure.",
    )
    const actionReady = articleSummaryMode
      ? document.querySelector(".article-intelligence-summary__action")
      : true
    return originalReady && actionReady
  })
  if (document.body.textContent.includes("Original Miniflux body stays visible on failure.")) {
    performance.mark("reader-original-visible")
  }
  const originalVisible = document.body.textContent.includes(
    "Original Miniflux body stays visible on failure.",
  )
  results.NO_HORIZONTAL_OVERFLOW = document.documentElement.scrollWidth <= window.innerWidth
  results.READ_STAR_STATE_PRESERVED =
    contentState.get().activeContent?.status === "unread" &&
    contentState.get().activeContent?.starred === true
  if (articleSummaryMode) {
    const summaryAction = document.querySelector(".article-intelligence-summary__action")
    results.ORIGINAL_CONTENT_VISIBLE = originalVisible
    results.SUMMARY_ACTION_PRESENT = Boolean(summaryAction)
    results.SUMMARY_ACTION_ACCESSIBLE =
      summaryAction?.tagName === "BUTTON" &&
      summaryAction.textContent.trim() === "Summarize with AI"
    results.NO_SUMMARY_BEFORE_ACTIVATION = autoSummary || articleSummaryLedger.length === 0
    results.NO_HORIZONTAL_OVERFLOW = document.documentElement.scrollWidth <= window.innerWidth
    results.READ_STAR_STATE_PRESERVED =
      contentState.get().activeContent?.status === "unread" &&
      contentState.get().activeContent?.starred === true
    globalThis.__articleIntelligenceHarness?.ready?.()
    report()
    return
  }
  results.ORIGINAL_CONTENT_VISIBLE = originalVisible
  report()
}

const NavigateControls = () => {
  const navigate = useNavigate()
  useEffect(() => {
    globalThis.__articleIntelligenceHarness = {
      ready: () => {},
      navigateToOther: () => {
        setActiveContent(secondEntry)
        navigate("/all/entry/502")
      },
      resolvePendingSummary: () => pendingSummaryResolve?.(),
      catalogPending: () => pendingCatalogResolve !== null,
      revokeAutoSummary: () => {
        settingsState.set({
          ...settingsState.get(),
          aiSummaryAutoOnOpen: false,
          aiSummaryAutoConsent: false,
        })
      },
      resolvePendingCatalog: () => {
        const resolve = pendingCatalogResolve
        pendingCatalogResolve = null
        resolve?.()
      },
      changeSession: () => {
        dataState.set({ ...dataState.get(), sessionRevision: 5 })
        authState.set({ ...authState.get(), token: "synthetic-rotated-user-api-key" })
      },
      summaryRequests: () => articleSummaryLedger.map((request) => ({ ...request })),
    }
    return () => {
      delete globalThis.__articleIntelligenceHarness
    }
  }, [navigate])
  return (
    <button
      hidden
      data-testid="navigate-other"
      type="button"
      onClick={() => {
        setActiveContent(secondEntry)
        navigate("/all/entry/502")
      }}
    >
      Navigate
    </button>
  )
}

const readerCommands = {
  canNavigateNext: true,
  canNavigatePrevious: true,
  exitDetailView: () => {},
  isResolving: false,
  navigateToNextArticle: () => {},
  navigateToPreviousArticle: () => {},
}

const ControlledArticle = () => {
  const [ready, setReady] = useState(() => !globalThis.__readerMountGate)
  useEffect(() => {
    performance.mark("reader-fixture-mounted")
    globalThis.__readerMountGate?.then(() => setReady(true))
  }, [])
  return ready ? <ArticleDetail /> : null
}

const HarnessPage = () => (
  <AppDataContext.Provider
    value={{ refreshCounts: async () => ({}), refreshFeedData: async () => ({}) }}
  >
    <DesktopSidebarContext.Provider value={{ detailCloseButtonRef: { current: null } }}>
      <ReaderCommandsContext.Provider value={readerCommands}>
        <ContextProvider>
          <NavigateControls />
          <div className="article-container article-container-full-size content-wrapper">
            <ControlledArticle />
          </div>
          <aside hidden aria-label="Reader harness report">
            <h2>Reader harness</h2>
            <output data-testid="reader-harness-report">RUNNING</output>
          </aside>
        </ContextProvider>
      </ReaderCommandsContext.Provider>
    </DesktopSidebarContext.Provider>
  </AppDataContext.Provider>
)

createRoot(document.querySelector("#root")).render(
  <MemoryRouter initialEntries={["/all/entry/501"]}>
    <Routes>
      <Route element={<HarnessPage />} path="/all/entry/:entryId" />
    </Routes>
  </MemoryRouter>,
)

await driveChecks()
