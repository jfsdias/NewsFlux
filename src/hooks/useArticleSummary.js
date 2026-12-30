import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import requestArticleSummary, { fetchModelCatalog } from "@/apis/article-intelligence"
import { confirmAiSource, saveDisplayedContent } from "@/hooks/useEntryActions"
import useServerAiReady from "@/hooks/useServerAiReady"
import { summarizeOnDevice } from "@/platform/device-intelligence"
import { isNative } from "@/platform/runtime"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { getDataSessionRevision } from "@/store/dataState"
import { deviceIntelligenceState } from "@/store/nativeAppState"
import { settingsState } from "@/store/settingsState"
import {
  acceptShortcutText,
  clearShortcutResult,
  shortcutResultsState,
  shortcutShownState,
  shortcutTapState,
} from "@/store/shortcutSummaryState"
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
import { opensSummaryOnShortcutReturn } from "@/utils/article-summary-consent"
import { requestErrorCode } from "@/utils/article-summary-errors"
import { getAuthSessionKey } from "@/utils/auth"
import {
  aiResultSource,
  displayedContentVersion,
  mustSaveBeforeAi,
  storedContentVersion,
} from "@/utils/fetched-content"
import {
  canRunShortcuts,
  launchShortcutSummary,
  offersShortcuts,
  shortcutDeviceKind,
  watchShortcutOpened,
} from "@/utils/shortcut-launch"
import {
  SUMMARY_ENGINE_DEVICE,
  SUMMARY_ENGINE_SERVER,
  SUMMARY_ENGINE_SHORTCUT,
} from "@/utils/shortcut-summary"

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
    keys: [...SUMMARY_SETTING_KEYS, "aiSummaryShortcutName"],
  })
  // The Shortcut engine runs only on iPhone and iPad; elsewhere the server answers, and says so.
  const shortcutChosen = settings.aiSummaryEngine === SUMMARY_ENGINE_SHORTCUT
  const shortcutEngine = !isNative && shortcutChosen && canRunShortcuts()
  const shortcutResults = useStore(shortcutResultsState)
  // When the reader last tapped Summarize to open the Shortcut in this session.
  const shortcutTappedAt = useStore(shortcutTapState)
  // Answers the summary sheet already opened by itself for (persisted, so a reload does not
  // open the sheet again for the same answer).
  const shortcutShown = useStore(shortcutShownState)
  // { entryId, code }: why this article's summary did not come from the chosen engine.
  const [engineNotice, setEngineNotice] = useState(null)
  const stopWatchingRef = useRef(null)
  const authSessionKey = getAuthSessionKey(auth)
  const [state, setState] = useState(() =>
    idleState(activeContent?.id ?? null, authSessionKey, sessionRevision),
  )
  const requestRef = useRef(null)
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
  const serverReady = useServerAiReady()
  // The phone app can summarize by itself: when the reader chose it, or without a server for it.
  const { name: deviceName, summarize: deviceReady } = useStore(deviceIntelligenceState)
  const deviceEngine =
    deviceReady && (settings.aiSummaryEngine === SUMMARY_ENGINE_DEVICE || !serverReady)
  const canSummarize =
    (serverReady || deviceEngine) &&
    Number.isSafeInteger(entryId) &&
    entryId > 0 &&
    Number(routeEntryId) === entryId
  // The body on screen (the entry hash and its content), not changed_at: changed_at also moves
  // when the article is marked read, which would look like a new article and hide its summary.
  // Fetched full content is a new version.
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

  // Aborts the in-flight request only when this hook really goes away: on unmount, or when the
  // article/session changes (React runs this cleanup before the next setup). The setup itself
  // must not abort: a summary started in a layout effect while mounting (the Morning Edition
  // sheet's own start-on-open) is already in requestRef by the time this effect first runs, and
  // aborting here would cancel it before it ever left.
  useEffect(() => {
    return () => {
      requestRef.current?.controller.abort()
      requestRef.current = null
    }
  }, [activeContent?.id, authSessionKey, routeEntryId, sessionRevision])

  // Every request starts from a tap on Summarize (the tap is the consent): nothing is sent, and no
  // other app is opened, on its own. `source` is "save" when the reader already chose to save the
  // fetched content on screen.
  const run = useCallback(
    async ({ source: chosenSource = null, engine = null } = {}) => {
      if (!canSummarize) {
        return
      }
      stopWatchingRef.current?.()
      stopWatchingRef.current = null
      if (deviceEngine ? engine !== SUMMARY_ENGINE_SERVER : engine === SUMMARY_ENGINE_DEVICE) {
        requestRef.current?.controller.abort()
        const controller = new AbortController()
        const requestId = globalThis.crypto?.randomUUID?.() ?? `request-${Date.now()}`
        requestRef.current = { controller, requestId }
        const entry = displayedEntry()
        const base = {
          entryId,
          authSessionKey,
          sessionRevision: getDataSessionRevision(),
          contentVersion: displayedContentVersion(entry),
          requestId,
          summary: null,
          engine: SUMMARY_ENGINE_DEVICE,
        }
        const isCurrent = () =>
          requestRef.current?.requestId === requestId && !controller.signal.aborted
        setEngineNotice(null)
        setState({ ...base, status: "loading", phase: "summary" })
        let next
        try {
          const text = await summarizeOnDevice(entry, {
            focus: settings.aiSummaryFocus,
            language: settings.aiSummaryLanguage,
            length: settings.aiSummaryLength,
            onText: (written) => {
              if (isCurrent()) {
                setState({ ...base, status: "loading", phase: "summary", deviceResult: written })
              }
            },
            requestId,
            signal: controller.signal,
          })
          next = text ? { status: "complete", deviceResult: text } : { status: "insufficient" }
        } catch (error) {
          next = {
            status: "error",
            retryable: true,
            errorCode: `DEVICE_${error?.code ?? "FAILED"}`,
          }
        }
        if (isCurrent()) {
          setState({ ...base, ...next })
        }
        return
      }
      const useShortcut =
        !isNative &&
        offersShortcuts() &&
        engine === null &&
        settings.aiSummaryEngine === SUMMARY_ENGINE_SHORTCUT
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
        source = chosenSource ?? (await confirmAiSource(entryId))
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
        phase: "catalog",
        requestId: globalThis.crypto?.randomUUID?.() ?? `request-${Date.now()}`,
        sessionRevision: getDataSessionRevision(),
        // The text the AI reads, which keys the result: the body on screen, or the short version.
        contentVersion: shortReadVersion ?? displayedContentVersion(displayedEntry()),
      }
      requestRef.current = request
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
            accountFailure: result.accountFailure ?? null,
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
    [authSessionKey, canSummarize, deviceEngine, displayedEntry, entryId, keyFor, settings],
  )
  useEffect(() => () => stopWatchingRef.current?.(), [])
  const summarize = useCallback(() => run(), [run])
  // "Use NewsFlux instead": this one summary from the server, whatever the chosen engine.
  const summarizeWithServer = useCallback(() => run({ engine: SUMMARY_ENGINE_SERVER }), [run])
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
  const redoWithFullText = useCallback(() => run({ source: "save" }), [run])

  const versions = { displayedVersion: contentVersion, shortVersion }
  const stateIsCurrent =
    state.entryId === entryId &&
    state.authSessionKey === authSessionKey &&
    state.sessionRevision === sessionRevision &&
    (state.contentVersion === undefined || aiResultSource(state.contentVersion, versions) !== null)

  // A summary already created in this tab for the same entry and settings is reused when the
  // reader asks again (it is shown only where they asked: the summary sheet), until they ask for a
  // new one: of the body on screen, else of the short version.
  const peekCached = () => {
    const displayed = peekCachedSummary(cacheKey)
    if (displayed || !shortVersion) {
      return displayed && { ...displayed, contentVersion }
    }
    const short = peekCachedSummary(keyFor(shortVersion))
    return short && { ...short, contentVersion: shortVersion }
  }
  const shortcutWaiting = stateIsCurrent && state.status === "shortcut_waiting"
  const deviceResult = canSummarize && stateIsCurrent ? (state.deviceResult ?? null) : null
  const shortcutResult =
    canSummarize && !isNative && shortcutChosen && !shortcutWaiting
      ? (shortcutResults[entryId] ?? null)
      : null
  // The Shortcut answer waiting to be shown for this article when it came back by x-callback
  // after a tap in this session: the reader's summary sheet opens by itself for it, at most once
  // per answer (ArticleDetail). Only an answer that already arrived is shown; nothing is sent
  // or launched.
  const pendingShortcutReturn =
    shortcutResult &&
    opensSummaryOnShortcutReturn({
      results: shortcutResults,
      entryId,
      tappedAt: shortcutTappedAt,
      shown: shortcutShown,
    })
      ? shortcutResult
      : null
  const cached =
    canSummarize && !shortcutResult && !deviceEngine && (!stateIsCurrent || state.status === "idle")
      ? peekCached()
      : null
  const view = shortcutResult
    ? { status: "complete", summary: null }
    : (cached ?? (stateIsCurrent ? state : null))

  // Who made what is on screen; before anything is asked, who will.
  const answered = stateIsCurrent && state.status !== "idle"
  const shownEngine = answered
    ? (state.engine ?? SUMMARY_ENGINE_SERVER)
    : deviceEngine
      ? SUMMARY_ENGINE_DEVICE
      : SUMMARY_ENGINE_SERVER
  // The phone app: the engine that did not make what is on screen can be asked for this one.
  const [otherEngine, otherEngineReady] =
    shownEngine === SUMMARY_ENGINE_DEVICE
      ? [SUMMARY_ENGINE_SERVER, serverReady]
      : [SUMMARY_ENGINE_DEVICE, deviceReady]

  return {
    canSummarize,
    summarize,
    status: view?.status ?? "idle",
    summary: view?.summary ?? null,
    retryable: Boolean(view?.retryable),
    errorCode: view?.errorCode ?? null,
    // Why no model result was available (closed codes from the API's provenance), when known.
    unavailableReason: view?.summary?.provenance?.fallback_reason ?? null,
    modelLabels: view?.modelLabels ?? null,
    modelLabel: view?.modelLabel ?? null,
    // The main model's account is why the fallback answered (closed codes), when known.
    accountFailure: view?.accountFailure ?? null,
    // The summary was made from the feed's short version, not the full text on screen.
    fromShortVersion:
      view?.contentVersion !== undefined &&
      aiResultSource(view.contentVersion, versions) === "short",
    redoWithFullText,
    // Engine: "shortcut" while the chosen Shortcut engine can run here, else "server".
    engine: shortcutEngine ? "shortcut" : deviceEngine ? "device" : "server",
    // Who made (or is about to make) what is on screen: a server answer, even one asked for with
    // "Use NewsFlux instead", is never labelled as the Shortcut's.
    provenance:
      shortcutResult ||
      (shortcutEngine && (view === null || view.status === "idle" || shortcutWaiting))
        ? "shortcut"
        : shownEngine,
    shortcutName: settings.aiSummaryShortcutName,
    shortcutDevice: shortcutEngine ? shortcutDeviceKind() : null,
    // The Shortcut's accepted answer for this article: { summary, truncated }.
    shortcutResult,
    // The phone's own summary for this article, also while it is being written.
    deviceResult,
    deviceName,
    // The answer that opens the sheet by itself on the x-callback return (null otherwise).
    pendingShortcutReturn,
    shortcutOpened: shortcutWaiting ? state.shortcutOpened : null,
    shortcutError: shortcutWaiting ? state.shortcutError : null,
    notice: engineNotice?.entryId === entryId ? engineNotice.code : null,
    summarizeWithServer,
    // Retry, or write it again: by the same engine that made what is on screen.
    summarizeAgain: () => run({ engine: isNative && answered ? shownEngine : null }),
    summarizeWithOther: () => run({ engine: otherEngine }),
    otherEngine: answered && state.status !== "loading" && otherEngineReady ? otherEngine : null,
    acceptShortcutResult,
  }
}

export default useArticleSummary
