import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import requestArticleSummary, { fetchModelCatalog } from "@/apis/article-intelligence"
import { confirmAiSource, saveDisplayedContent } from "@/hooks/useEntryActions"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { getDataSessionRevision } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import {
  acceptShortcutText,
  clearShortcutResult,
  shortcutResultsState,
} from "@/store/shortcutSummaryState"
import isArticleIntelligenceEnabled from "@/utils/article-intelligence-feature"
import {
  BASELINE_SUMMARY_LANGUAGES,
  buildSummaryProfile,
  markSummaryLanguageRefused,
  resolveSummaryRouting,
} from "@/utils/article-intelligence-profile"
import { isCurrentArticleSummaryRequest } from "@/utils/article-intelligence-summary"
import {
  peekCachedSummary,
  storeCachedSummary,
  SUMMARY_SETTING_KEYS,
  summaryCacheKey,
} from "@/utils/article-summary-cache"
import { automaticSummaryEnabled, maySendAutomaticSummary } from "@/utils/article-summary-consent"
import { requestErrorCode } from "@/utils/article-summary-errors"
import { getAuthSessionKey, hasProvisionedApiKey } from "@/utils/auth"
import {
  aiResultSource,
  displayedContentVersion,
  mustSaveBeforeAi,
  storedContentVersion,
} from "@/utils/fetched-content"
import {
  canRunShortcuts,
  launchShortcutSummary,
  shortcutDeviceKind,
  watchShortcutOpened,
} from "@/utils/shortcut-launch"
import { SUMMARY_ENGINE_SHORTCUT } from "@/utils/shortcut-summary"

// Opening an article summarizes it after this dwell time, so skimming quickly through
// several articles does not spend the model's rate limit.
const AUTO_SUMMARY_DELAY_MS = 1500

const idleState = (entryId, authSessionKey, sessionRevision) => ({
  entryId,
  authSessionKey,
  sessionRevision,
  status: "idle",
  summary: null,
})

const useArticleSummary = ({ activeContent, routeEntryId, sessionRevision }) => {
  const auth = useStore(authState)
  const settings = useStore(settingsState, {
    keys: [
      ...SUMMARY_SETTING_KEYS,
      "aiSummaryAutoOnOpen",
      "aiSummaryAutoConsent",
      "aiSummaryShortcutName",
    ],
  })
  // The Shortcut engine runs only on iPhone and iPad; elsewhere the server answers, and says so.
  const shortcutChosen = settings.aiSummaryEngine === SUMMARY_ENGINE_SHORTCUT
  const shortcutEngine = shortcutChosen && canRunShortcuts()
  const shortcutResults = useStore(shortcutResultsState)
  // { entryId, code }: why this article's summary did not come from the chosen engine.
  const [engineNotice, setEngineNotice] = useState(null)
  const stopWatchingRef = useRef(null)
  const authSessionKey = getAuthSessionKey(auth)
  const [state, setState] = useState(() =>
    idleState(activeContent?.id ?? null, authSessionKey, sessionRevision),
  )
  const requestRef = useRef(null)
  // The cache key an automatic summary was last started for: at most one per article and settings.
  const autoStartedRef = useRef(null)
  const currentRef = useRef({
    activeEntryId: activeContent?.id ?? null,
    routeEntryId,
  })
  useLayoutEffect(() => {
    currentRef.current = {
      activeEntryId: activeContent?.id ?? null,
      routeEntryId,
    }
  }, [activeContent?.id, routeEntryId])

  const entryId = Number(activeContent?.id)
  // The entry being summarized. The reader passes the open article; the Morning Edition summary
  // sheet passes the story on its card, which is not the reader's open article.
  const entryRef = useRef(activeContent)
  useLayoutEffect(() => {
    entryRef.current = activeContent
  }, [activeContent])
  const displayedEntry = useCallback(() => {
    const stored = contentState.get().activeContent
    return stored?.id === entryRef.current?.id ? stored : entryRef.current
  }, [])
  const canSummarize =
    isArticleIntelligenceEnabled() &&
    Number.isSafeInteger(entryId) &&
    entryId > 0 &&
    Number(routeEntryId) === entryId &&
    hasProvisionedApiKey(auth)
  // The body on screen (the entry hash and its content), not changed_at: changed_at also moves
  // when the article is marked read, which would look like a new article, re-trigger the
  // automatic summary and cancel the one in flight. Fetched full content is a new version.
  const contentVersion = useMemo(
    () => displayedContentVersion({ hash: activeContent?.hash, content: activeContent?.content }),
    [activeContent?.hash, activeContent?.content],
  )
  const keyFor = useCallback(
    (entryVersion) =>
      summaryCacheKey({ authSessionKey, sessionRevision, entryId, entryVersion, settings }),
    [authSessionKey, entryId, sessionRevision, settings],
  )
  const cacheKey = keyFor(contentVersion)
  // The feed's short version Miniflux holds while unsaved fetched content is on screen: a summary
  // the reader asked of it is shown (and cached) as such, with the full text still on screen.
  const shortVersion = storedContentVersion(
    useStore(contentState, {
      keys: ["activeContent", "isOriginalContentFetched", "isFetchedContentSaved", "storedContent"],
    }),
    entryId,
  )

  useEffect(() => {
    requestRef.current?.controller.abort()
    requestRef.current = null
    return () => {
      requestRef.current?.controller.abort()
      requestRef.current = null
    }
  }, [activeContent?.id, authSessionKey, routeEntryId, sessionRevision])

  // Revoke an automatic request synchronously when consent changes while it is still
  // waiting for the catalog. Do not cancel manual requests or an already dispatched POST.
  useEffect(
    () =>
      settingsState.listen((nextSettings) => {
        if (automaticSummaryEnabled(nextSettings)) {
          return
        }
        const pending = requestRef.current
        if (pending?.automatic && pending.phase === "catalog") {
          pending.controller.abort()
          requestRef.current = null
        }
        setState((current) =>
          current.status === "loading" && current.automatic && current.phase === "catalog"
            ? idleState(current.entryId, current.authSessionKey, current.sessionRevision)
            : current,
        )
      }),
    [],
  )

  // `source` is "save" when the reader already chose to save the fetched content on screen.
  const run = useCallback(
    async ({ automatic, source: chosenSource = null, engine = null }) => {
      if (!canSummarize) {
        return
      }
      stopWatchingRef.current?.()
      stopWatchingRef.current = null
      const useShortcut = engine === null && settings.aiSummaryEngine === SUMMARY_ENGINE_SHORTCUT
      if (useShortcut && automatic) {
        // Leaving for another app is never automatic.
        return
      }
      if (useShortcut && canRunShortcuts()) {
        // Synchronous up to the launch: iOS opens another app only from inside the tap.
        requestRef.current?.controller.abort()
        requestRef.current = null
        setEngineNotice(null)
        clearShortcutResult(entryId)
        const requestId = globalThis.crypto?.randomUUID?.() ?? `request-${Date.now()}`
        launchShortcutSummary({
          entry: displayedEntry(),
          name: settings.aiSummaryShortcutName,
          language: settings.aiSummaryLanguage,
          length: settings.aiSummaryLength,
        })
        setState({
          entryId,
          authSessionKey,
          sessionRevision: getDataSessionRevision(),
          status: "shortcut_waiting",
          summary: null,
          requestId,
          shortcutOpened: null,
          shortcutError: null,
        })
        stopWatchingRef.current = watchShortcutOpened((opened) => {
          stopWatchingRef.current = null
          setState((current) =>
            current.requestId === requestId && current.status === "shortcut_waiting"
              ? { ...current, shortcutOpened: opened }
              : current,
          )
        })
        return
      }
      setEngineNotice(useShortcut ? { entryId, code: "shortcut_not_apple" } : null)
      // Fetched content Miniflux has not saved is summarized only on a tap, and only once the
      // reader chose how (see confirmAiSource): saved first, or from the feed's short version.
      let source = "direct"
      if (mustSaveBeforeAi(contentState.get(), entryId)) {
        source = automatic ? null : (chosenSource ?? (await confirmAiSource(entryId)))
        if (!source) {
          return
        }
      }
      const shortReadVersion =
        source === "short" ? storedContentVersion(contentState.get(), entryId) : null
      if (source === "short" && !shortReadVersion) {
        return
      }
      requestRef.current?.controller.abort()
      const controller = new AbortController()
      const request = {
        authSessionKey,
        controller,
        entryId,
        automatic,
        phase: "catalog",
        requestId: globalThis.crypto?.randomUUID?.() ?? `request-${Date.now()}`,
        sessionRevision: getDataSessionRevision(),
        // The text the AI reads, which keys the result: the body on screen, or the short version.
        contentVersion: shortReadVersion ?? displayedContentVersion(displayedEntry()),
      }
      requestRef.current = request
      // A tap already summarizes this version: no automatic request may replace it.
      if (!request.automatic) {
        autoStartedRef.current = keyFor(request.contentVersion)
      }
      const isCurrent = () => {
        const currentAuth = authState.get()
        const activeRequest = requestRef.current
        return (
          isCurrentArticleSummaryRequest(request, {
            requestId: activeRequest?.requestId,
            entryId,
            activeEntryId: currentRef.current.activeEntryId,
            routeEntryId: currentRef.current.routeEntryId,
            authSessionKey: getAuthSessionKey(currentAuth),
            sessionRevision: getDataSessionRevision(),
          }) && !controller.signal.aborted
        )
      }
      setState({
        entryId,
        authSessionKey,
        sessionRevision: request.sessionRevision,
        contentVersion: request.contentVersion,
        status: "loading",
        summary: null,
        requestId: request.requestId,
        automatic: request.automatic,
        phase: request.phase,
      })

      const setModelUnavailable = () =>
        setState({
          entryId,
          authSessionKey,
          sessionRevision: request.sessionRevision,
          contentVersion: request.contentVersion,
          status: "model_unavailable",
          summary: null,
          retryable: false,
        })

      try {
        // The catalog is revalidated on every explicit action; a stored choice is never
        // silently replaced by another model.
        const catalog = await fetchModelCatalog({ signal: controller.signal })
        if (!catalog || !isCurrent()) {
          return
        }
        if (!maySendAutomaticSummary(automatic === true, settingsState.get())) {
          requestRef.current = null
          setState(idleState(entryId, authSessionKey, request.sessionRevision))
          return
        }
        const selection = resolveSummaryRouting(settings, catalog)
        if (!selection.modelId) {
          setModelUnavailable()
          return
        }
        // The server reads the article from Miniflux. Fetched content it does not hold yet is
        // saved there first, exactly as shown, so the summary is of what is on screen (unless
        // the reader chose the short version Miniflux holds).
        if (source !== "short" && mustSaveBeforeAi(contentState.get(), entryId)) {
          const saved = await saveDisplayedContent(entryId).catch(() => false)
          if (!isCurrent()) {
            return
          }
          if (!saved) {
            setState({
              entryId,
              authSessionKey,
              sessionRevision: request.sessionRevision,
              contentVersion: request.contentVersion,
              status: "error",
              summary: null,
              retryable: true,
              errorCode: "MINIFLUX_UNAVAILABLE",
            })
            return
          }
          // Miniflux may store the body sanitized: this request now stands for that version (the
          // state below follows it, so the request stays on screen while it runs).
          request.contentVersion = displayedContentVersion(contentState.get().activeContent)
          // This request already summarizes the saved body: no automatic one on top of it.
          autoStartedRef.current = keyFor(request.contentVersion)
        }
        let profile = buildSummaryProfile(settings, catalog)
        request.phase = "summary"
        setState((current) =>
          current.requestId === request.requestId
            ? { ...current, phase: request.phase, contentVersion: request.contentVersion }
            : current,
        )
        const send = () =>
          requestArticleSummary({
            entryId,
            signal: controller.signal,
            modelId: selection.modelId,
            fallbackModelId: selection.fallbackModelId,
            consent: selection.consent,
            profile,
          })
        let result = await send()
        if (
          result?.kind === "error" &&
          result.error.code === "INVALID_REQUEST" &&
          !BASELINE_SUMMARY_LANGUAGES.includes(profile.language) &&
          isCurrent()
        ) {
          // A server older than its catalog said (or rolled back since): it refused this language.
          // Ask once for the article's own language and remember the refusal for this tab, so the
          // reader sees a summary, not an error.
          const refused = profile.language
          profile = { ...profile, language: "original" }
          result = await send()
          if (result?.kind !== "error" || result.error.code !== "INVALID_REQUEST") {
            markSummaryLanguageRefused(refused)
          }
        }
        if (!result || !isCurrent()) {
          return
        }
        if (result.kind === "error" && result.error.code.startsWith("MODEL_NOT_")) {
          setModelUnavailable()
          return
        }
        if (result.kind === "summary") {
          const finished = {
            status: result.summary.status,
            summary: result.summary,
            modelLabel: selection.entry.label,
            // Labels for verifiable primary/fallback provenance (catalog IDs -> display labels).
            modelLabels: Object.fromEntries(catalog.models.map((model) => [model.id, model.label])),
          }
          storeCachedSummary(keyFor(request.contentVersion), finished)
          setState({
            entryId,
            authSessionKey,
            sessionRevision: request.sessionRevision,
            contentVersion: request.contentVersion,
            ...finished,
          })
        } else if (result.kind === "error") {
          setState({
            entryId,
            authSessionKey,
            sessionRevision: request.sessionRevision,
            contentVersion: request.contentVersion,
            status: "error",
            summary: null,
            retryable: result.error.retryable,
            errorCode: result.error.code,
          })
        } else {
          setState({
            entryId,
            authSessionKey,
            sessionRevision: request.sessionRevision,
            contentVersion: request.contentVersion,
            status: "error",
            summary: null,
            retryable: false,
            errorCode: "INVALID_RESPONSE",
          })
        }
      } catch (error) {
        if (isCurrent()) {
          setState({
            entryId,
            authSessionKey,
            sessionRevision: request.sessionRevision,
            contentVersion: request.contentVersion,
            status: "error",
            summary: null,
            retryable: true,
            errorCode: requestErrorCode(error),
          })
        }
      }
    },
    [authSessionKey, canSummarize, displayedEntry, entryId, keyFor, settings],
  )
  useEffect(() => () => stopWatchingRef.current?.(), [])
  const summarize = useCallback((automatic) => run({ automatic: automatic === true }), [run])
  // "Use NewsFlux instead": this one summary from the server, whatever the chosen engine.
  const summarizeWithServer = useCallback(() => run({ automatic: false, engine: "server" }), [run])
  // The Shortcut's answer, pasted by the reader (from the clipboard, or typed into the field).
  // Returns the outcome; a refused text leaves the request waiting.
  const acceptShortcutResult = useCallback(
    (raw) => {
      const outcome = acceptShortcutText(raw, entryId)
      setState((current) => {
        if (current.entryId !== entryId || current.status !== "shortcut_waiting") {
          return current
        }
        return outcome.ok
          ? idleState(entryId, current.authSessionKey, current.sessionRevision)
          : { ...current, shortcutError: outcome.reason }
      })
      return outcome
    },
    [entryId],
  )
  // From a summary of the short version: save the full text on screen, then summarize it.
  const redoWithFullText = useCallback(() => run({ automatic: false, source: "save" }), [run])

  // Opening an article: show this tab's cached summary at once; otherwise, with automatic
  // summaries on, request one after a short dwell. Errors are never retried automatically.
  const autoOnOpen = automaticSummaryEnabled(settings) && !shortcutChosen
  useEffect(() => {
    if (!canSummarize) {
      return
    }
    if (peekCachedSummary(cacheKey)) {
      return
    }
    if (!autoOnOpen || autoStartedRef.current === cacheKey) {
      return
    }
    const timer = setTimeout(() => {
      autoStartedRef.current = cacheKey
      void summarize(true)
    }, AUTO_SUMMARY_DELAY_MS)
    return () => clearTimeout(timer)
  }, [authSessionKey, autoOnOpen, cacheKey, canSummarize, entryId, sessionRevision, summarize])

  const versions = { displayedVersion: contentVersion, shortVersion }
  const stateIsCurrent =
    state.entryId === entryId &&
    state.authSessionKey === authSessionKey &&
    state.sessionRevision === sessionRevision &&
    (state.contentVersion === undefined || aiResultSource(state.contentVersion, versions) !== null)

  // A summary already created in this tab for the same entry and settings is shown at once,
  // until the user asks for a new one: of the body on screen, else of the short version.
  const peekCached = () => {
    const displayed = peekCachedSummary(cacheKey)
    if (displayed || !shortVersion) {
      return displayed && { ...displayed, contentVersion }
    }
    const short = peekCachedSummary(keyFor(shortVersion))
    return short && { ...short, contentVersion: shortVersion }
  }
  const shortcutWaiting = stateIsCurrent && state.status === "shortcut_waiting"
  const shortcutResult =
    canSummarize && shortcutChosen && !shortcutWaiting ? (shortcutResults[entryId] ?? null) : null
  const cached =
    canSummarize && !shortcutResult && (!stateIsCurrent || state.status === "idle")
      ? peekCached()
      : null
  const view = shortcutResult
    ? { status: "complete", summary: null }
    : (cached ?? (stateIsCurrent ? state : null))

  return {
    canSummarize,
    summarize,
    status: view?.status ?? "idle",
    summary: view?.summary ?? null,
    retryable: Boolean(view?.retryable),
    errorCode: view?.errorCode ?? null,
    // Why no model result was available (closed codes from the API's provenance), when known.
    unavailableReason: view?.summary?.provenance?.fallback_reason ?? null,
    autoOnOpen: Boolean(autoOnOpen),
    modelLabels: view?.modelLabels ?? null,
    modelLabel: view?.modelLabel ?? null,
    // The summary was made from the feed's short version, not the full text on screen.
    fromShortVersion:
      view?.contentVersion !== undefined &&
      aiResultSource(view.contentVersion, versions) === "short",
    redoWithFullText,
    // Engine: "shortcut" while the chosen Shortcut engine can run here, else "server".
    engine: shortcutEngine ? "shortcut" : "server",
    // Who made (or is about to make) what is on screen: a server answer, even one asked for with
    // "Use NewsFlux instead", is never labelled as the Shortcut's.
    provenance:
      shortcutResult ||
      (shortcutEngine && (view === null || view.status === "idle" || shortcutWaiting))
        ? "shortcut"
        : "server",
    shortcutName: settings.aiSummaryShortcutName,
    shortcutDevice: shortcutEngine ? shortcutDeviceKind() : null,
    // The Shortcut's accepted answer for this article: { summary, truncated }.
    shortcutResult,
    shortcutOpened: shortcutWaiting ? state.shortcutOpened : null,
    shortcutError: shortcutWaiting ? state.shortcutError : null,
    notice: engineNotice?.entryId === entryId ? engineNotice.code : null,
    summarizeWithServer,
    acceptShortcutResult,
  }
}

export default useArticleSummary
