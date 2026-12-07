import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import requestArticleSummary, { fetchModelCatalog } from "@/apis/article-intelligence"
import { confirmAiSource, saveDisplayedContent } from "@/hooks/useEntryActions"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { getDataSessionRevision } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import isArticleIntelligenceEnabled from "@/utils/article-intelligence-feature"
import { buildSummaryProfile, resolveSummaryRouting } from "@/utils/article-intelligence-profile"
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
import { displayedContentVersion, mustSaveBeforeAi } from "@/utils/fetched-content"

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
    keys: [...SUMMARY_SETTING_KEYS, "aiSummaryAutoOnOpen", "aiSummaryAutoConsent"],
  })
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

  const summarize = useCallback(
    async (automatic = false) => {
      if (!canSummarize) {
        return
      }
      // Fetched content Miniflux has not saved is summarized only on a tap, and only once the
      // reader chose how (see confirmAiSource).
      if (
        mustSaveBeforeAi(contentState.get(), entryId) &&
        (automatic === true || !(await confirmAiSource(entryId)))
      ) {
        return
      }
      requestRef.current?.controller.abort()
      const controller = new AbortController()
      const request = {
        authSessionKey,
        controller,
        entryId,
        automatic: automatic === true,
        phase: "catalog",
        requestId: globalThis.crypto?.randomUUID?.() ?? `request-${Date.now()}`,
        sessionRevision: getDataSessionRevision(),
        // The body on screen now: choosing the short version above shows the stored body again.
        contentVersion: displayedContentVersion(contentState.get().activeContent),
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
        // saved there first, exactly as shown, so the summary is of what is on screen.
        if (mustSaveBeforeAi(contentState.get(), entryId)) {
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
        const profile = buildSummaryProfile(settings)
        request.phase = "summary"
        setState((current) =>
          current.requestId === request.requestId
            ? { ...current, phase: request.phase, contentVersion: request.contentVersion }
            : current,
        )
        const result = await requestArticleSummary({
          entryId,
          signal: controller.signal,
          modelId: selection.modelId,
          fallbackModelId: selection.fallbackModelId,
          consent: selection.consent,
          profile,
        })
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
    [authSessionKey, canSummarize, entryId, keyFor, settings],
  )

  // Opening an article: show this tab's cached summary at once; otherwise, with automatic
  // summaries on, request one after a short dwell. Errors are never retried automatically.
  const autoOnOpen = automaticSummaryEnabled(settings)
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

  const stateIsCurrent =
    state.entryId === entryId &&
    state.authSessionKey === authSessionKey &&
    state.sessionRevision === sessionRevision &&
    (state.contentVersion === undefined || state.contentVersion === contentVersion)

  // A summary already created in this tab for the same entry and settings is shown at once,
  // until the user asks for a new one.
  const cached =
    canSummarize && (!stateIsCurrent || state.status === "idle")
      ? peekCachedSummary(cacheKey)
      : null
  const view = cached ?? (stateIsCurrent ? state : null)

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
  }
}

export default useArticleSummary
