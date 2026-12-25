import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { fetchModelCatalog, requestArticleTask } from "@/apis/article-intelligence"
import { confirmAiSource, saveDisplayedContent } from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import useServerAiReady from "@/hooks/useServerAiReady"
import { translateOnDevice } from "@/platform/device-intelligence"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { deviceIntelligenceState } from "@/store/nativeAppState"
import { settingsState } from "@/store/settingsState"
import { setTranslationLanguage, translationLanguageState } from "@/store/translationLanguageState"
import { buildTranslationBody, validateTranslationResponse } from "@/utils/ai-task-contract"
import { advanceTranslationRun, isRunVersionStale, settleTaskState } from "@/utils/ai-task-state"
import {
  answeringModelLabel,
  MODEL_SETTING_KEYS,
  resolveTaskRouting,
  routingAfterAnswer,
} from "@/utils/article-intelligence-profile"
import { requestErrorCode } from "@/utils/article-summary-errors"
import {
  buildTranslationView,
  dropCachedTranslation,
  mergeTranslatedChunk,
  nextMissingChunk,
  peekCachedTranslation,
  storeCachedTranslation,
  TRANSLATION_CHUNKS_PER_TAP,
  translationCacheKey,
} from "@/utils/article-translation"
import { getAuthSessionKey } from "@/utils/auth"
import {
  displayedContentVersion,
  mustSaveBeforeAi,
  storedContentVersion,
} from "@/utils/fetched-content"
import { SUMMARY_ENGINE_DEVICE } from "@/utils/shortcut-summary"

const IDLE = { key: null, view: "original", status: "idle" }
const SETTING_KEYS = ["aiSummaryEngine", ...MODEL_SETTING_KEYS]

/**
 * On-tap AI translation of the open article. Nothing is sent until the reader chooses Translate;
 * then the server translates its own authorized Miniflux text one chunk per request (the article
 * is never fetched from its origin and no text leaves the browser). Translated chunks are kept in
 * memory, so "Show original" and back costs nothing; a failed chunk keeps what was translated.
 * One tap sends at most TRANSLATION_CHUNKS_PER_TAP requests; a longer article pauses there with
 * "Continue". Fetched full content is what is translated: Miniflux saves it first when needed,
 * unless the reader chooses the feed's short version Miniflux holds (the banner then says so).
 */
const useArticleTranslation = ({ activeContent, routeEntryId, sessionRevision }) => {
  const auth = useStore(authState)
  const settings = useStore(settingsState, { keys: SETTING_KEYS })
  const targetLanguage = useStore(translationLanguageState)
  const authSessionKey = getAuthSessionKey(auth)
  const entryId = Number(activeContent?.id)
  // The body on screen: fetched full content is another version than the feed's teaser.
  const contentVersion = useMemo(
    () => displayedContentVersion({ hash: activeContent?.hash, content: activeContent?.content }),
    [activeContent?.hash, activeContent?.content],
  )
  const serverReady = useServerAiReady()
  // The phone app can translate by itself: when the reader chose it for AI, or without a server.
  const { translate: deviceReady } = useStore(deviceIntelligenceState)
  // The other engine, asked for one article only: `{ entryId, device }`.
  const [asked, setAsked] = useState(null)
  const prefersDevice =
    asked?.entryId === entryId ? asked.device : settings.aiSummaryEngine === SUMMARY_ENGINE_DEVICE
  const onDevice = deviceReady && (prefersDevice || !serverReady)
  const canTranslate =
    (serverReady || onDevice) &&
    Number.isSafeInteger(entryId) &&
    entryId > 0 &&
    Number(routeEntryId) === entryId
  const keyFor = useCallback(
    (language, entryVersion = contentVersion, device = onDevice) =>
      translationCacheKey({
        authSessionKey,
        sessionRevision,
        entryId,
        entryVersion,
        targetLanguage: language,
        modelPreference: device
          ? SUMMARY_ENGINE_DEVICE
          : MODEL_SETTING_KEYS.map((name) => settings[name] ?? null),
      }),
    [authSessionKey, contentVersion, entryId, onDevice, sessionRevision, settings],
  )
  const key = keyFor(targetLanguage)
  // The feed's short version Miniflux holds while unsaved fetched content is on screen.
  const shortVersion = storedContentVersion(
    useStore(contentState, {
      keys: ["activeContent", "isOriginalContentFetched", "isFetchedContentSaved", "storedContent"],
    }),
    entryId,
  )
  const [state, setState] = useState(IDLE)
  const controllerRef = useRef(null)
  // The body version the run in flight translates; null while that run saves fetched content in
  // Miniflux, which may change the version under it without making its chunks stale.
  const runVersionRef = useRef(null)

  // Another article, session or sign-in cancels a translation in flight; the original shows.
  // The cancelled state is settled when it is read (see settleTaskState), never left "loading".
  useEffect(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    return () => controllerRef.current?.abort()
  }, [entryId, authSessionKey, sessionRevision])

  // Content fetched under a translation in flight: its chunks are of the older text, so stop it.
  useEffect(() => {
    if (
      isRunVersionStale(runVersionRef.current, { displayedVersion: contentVersion, shortVersion })
    ) {
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [contentVersion, shortVersion])

  // `chosenSource` is "save" or "short" when the reader already chose what the AI reads.
  const run = useCallback(
    async (language, chosenSource = null, device = onDevice) => {
      if (!canTranslate) {
        return
      }
      if (device) {
        const deviceKey = keyFor(language, contentVersion, true)
        if (!deviceKey) {
          return
        }
        controllerRef.current?.abort()
        const controller = new AbortController()
        controllerRef.current = controller
        runVersionRef.current = contentVersion
        const settle = (next) => {
          if (controllerRef.current === controller && !controller.signal.aborted) {
            setState((current) => advanceTranslationRun(current, deviceKey, next, IDLE))
          }
        }
        settle({
          view: "translated",
          status: "loading",
          progress: null,
          errorCode: null,
          controller,
        })
        try {
          const progress = await translateOnDevice(contentState.get().activeContent, language)
          if (!progress) {
            settle({ status: "insufficient", controller: null })
            return
          }
          const { polyglot } = polyglotState.get()
          const finished = { ...progress, modelLabel: polyglot.t("ai_tasks.on_device") }
          storeCachedTranslation(deviceKey, finished)
          settle({ status: "done", progress: finished, controller: null })
        } catch (error) {
          settle({
            status: "error",
            errorCode: `DEVICE_${error?.code ?? "FAILED"}`,
            controller: null,
          })
        }
        return
      }
      // Fetched content Miniflux does not hold is translated only once the reader chose how:
      // saved first, or from the feed's short version.
      let source = "direct"
      if (mustSaveBeforeAi(contentState.get(), entryId)) {
        source = chosenSource ?? (await confirmAiSource(entryId))
        if (!source) {
          return
        }
      }
      // The text the AI reads, which keys the chunks: the body on screen, or the short version.
      let runVersion =
        source === "short"
          ? storedContentVersion(contentState.get(), entryId)
          : displayedContentVersion(contentState.get().activeContent)
      let runKey = runVersion && keyFor(language, runVersion, false)
      if (!runKey) {
        return
      }
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      runVersionRef.current = runVersion
      const isCurrent = () => controllerRef.current === controller && !controller.signal.aborted
      const update = (next) => {
        if (isCurrent()) {
          setState((current) => advanceTranslationRun(current, runKey, next, IDLE))
        }
      }
      let progress = peekCachedTranslation(runKey)
      const stop = (next) => {
        update({ progress, controller: null, ...next })
        if (isCurrent()) {
          controllerRef.current = null
        }
      }
      // A session change answered with no result: cancel this run so its state settles.
      const cancel = () => {
        if (isCurrent()) {
          controller.abort()
          controllerRef.current = null
          setState((current) => settleTaskState(current, IDLE))
        }
      }
      // The article changed under the translation: never reuse or mix the older chunks.
      const stale = () => {
        dropCachedTranslation(runKey)
        progress = null
        stop({ status: "error", errorCode: "STALE_SNAPSHOT" })
      }
      update({
        view: "translated",
        status: "loading",
        progress,
        errorCode: null,
        controller,
        fromShortVersion: source === "short",
      })
      try {
        const catalog = await fetchModelCatalog({ signal: controller.signal })
        if (!catalog) {
          cancel()
          return
        }
        if (!isCurrent()) {
          return
        }
        // The saved summary model and its backup; an unavailable choice is an error, never replaced.
        let routing = resolveTaskRouting(settings, catalog)
        if (!routing.modelId) {
          stop({ status: "model_unavailable" })
          return
        }
        // The server translates the Miniflux text; fetched content it does not hold is saved
        // there first, exactly as shown (unless the reader chose the short version it holds).
        if (source !== "short" && mustSaveBeforeAi(contentState.get(), entryId)) {
          runVersionRef.current = null
          const saved = await saveDisplayedContent(entryId).catch(() => false)
          if (!isCurrent()) {
            return
          }
          if (!saved) {
            runVersionRef.current = runVersion
            stop({ status: "error", errorCode: "MINIFLUX_UNAVAILABLE" })
            return
          }
          // Miniflux may store the body sanitized: translate and key that version.
          runVersion = displayedContentVersion(contentState.get().activeContent)
          runVersionRef.current = runVersion
          runKey = keyFor(language, runVersion, false)
          progress = peekCachedTranslation(runKey)
          update({ status: "loading", progress, errorCode: null, controller })
        }
        let sent = 0
        for (let index = nextMissingChunk(progress); index !== null;) {
          if (sent >= TRANSLATION_CHUNKS_PER_TAP) {
            stop({ status: "paused" })
            return
          }
          const chunkIndex = index
          const pair = routing
          sent += 1
          const result = await requestArticleTask({
            entryId,
            signal: controller.signal,
            buildBody: (requestId) =>
              buildTranslationBody({
                requestId,
                routing: pair,
                targetLanguage: language,
                chunkIndex,
              }),
            validate: validateTranslationResponse,
            options: { entryId, routing: pair, targetLanguage: language, chunkIndex },
          })
          if (!result) {
            cancel()
            return
          }
          if (!isCurrent()) {
            return
          }
          const partial = progress ? "partial" : "error"
          if (result.kind === "error") {
            if (result.error.code === "STALE_SNAPSHOT") {
              stale()
            } else if (result.error.code.startsWith("MODEL_NOT_")) {
              stop({ status: "model_unavailable" })
            } else {
              stop({ status: partial, errorCode: result.error.code })
            }
            return
          }
          if (result.kind !== "result") {
            stop({ status: partial, errorCode: "INVALID_RESPONSE" })
            return
          }
          if (result.result.status === "insufficient") {
            stop({ status: "insufficient" })
            return
          }
          if (result.result.status === "unavailable") {
            stop({ status: partial, errorCode: "UNAVAILABLE" })
            return
          }
          const merged = mergeTranslatedChunk(progress, result.result)
          if (!merged) {
            stale()
            return
          }
          // Every model that wrote a part is named under the translation.
          const labels = new Set([
            ...(progress?.modelLabels ?? []),
            answeringModelLabel(pair, result.result, catalog),
          ])
          progress = { ...merged, modelLabels: [...labels], modelLabel: [...labels].join(" + ") }
          routing = routingAfterAnswer(pair, result.result, catalog)
          storeCachedTranslation(runKey, progress)
          index = nextMissingChunk(progress)
          if (index === null) {
            stop({ status: "done" })
            return
          }
          update({ progress })
        }
      } catch (error) {
        if (isCurrent()) {
          stop({ status: progress ? "partial" : "error", errorCode: requestErrorCode(error) })
        }
      }
    },
    [canTranslate, contentVersion, entryId, keyFor, onDevice, settings],
  )

  const showCached = useCallback((nextKey, fromShortVersion = false) => {
    const cached = nextKey && peekCachedTranslation(nextKey)
    if (!cached || nextMissingChunk(cached) !== null) {
      return false
    }
    controllerRef.current?.abort()
    controllerRef.current = null
    setState({
      ...IDLE,
      key: nextKey,
      view: "translated",
      status: "done",
      progress: cached,
      fromShortVersion,
    })
    return true
  }, [])

  // The translation shown: of the body on screen, or of the short version Miniflux holds when the
  // reader chose it (a translation of the teaser made before fetching never hides the full text).
  const shortKey = shortVersion ? keyFor(targetLanguage, shortVersion) : null
  const fromShortVersion =
    canTranslate && state.fromShortVersion === true && shortKey !== null && state.key === shortKey
  const shown = canTranslate && (state.key === key || fromShortVersion)

  const translate = useCallback(() => {
    if (!showCached(key)) {
      void run(targetLanguage)
    }
  }, [key, run, showCached, targetLanguage])

  const showOriginal = useCallback(() => {
    // Stops any chunk still in flight; what was translated stays cached for this tab.
    controllerRef.current?.abort()
    controllerRef.current = null
    setState(IDLE)
  }, [])

  // Another language keeps the text the shown translation was made from.
  const changeLanguage = useCallback(
    (language) => {
      setTranslationLanguage(language)
      if (fromShortVersion) {
        if (!showCached(keyFor(language, shortVersion), true)) {
          void run(language, "short")
        }
      } else if (!showCached(keyFor(language))) {
        void run(language)
      }
    },
    [fromShortVersion, keyFor, run, shortVersion, showCached],
  )

  // The phone app: this article by the other engine, the phone or the server.
  const translateWithOther = () => {
    const device = !onDevice
    setAsked({ entryId, device })
    if (!showCached(keyFor(targetLanguage, contentVersion, device))) {
      void run(targetLanguage, null, device)
    }
  }

  const current = shown ? settleTaskState(state, IDLE) : IDLE
  const progress = current.progress ?? null
  return {
    canTranslate,
    active: current.view === "translated",
    status: current.status,
    errorCode: current.errorCode ?? null,
    targetLanguage,
    modelLabel: progress?.modelLabel ?? null,
    progress: progress
      ? { done: progress.chunks.filter(Boolean).length, total: progress.chunkCount }
      : null,
    view: buildTranslationView(progress),
    translate,
    // Try again after a failure, or Continue after a paused long article: both resume at the
    // first chunk still missing.
    retry: () => void run(targetLanguage, fromShortVersion ? "short" : null),
    showOriginal,
    changeLanguage,
    otherEngine: deviceReady && serverReady ? (onDevice ? "server" : SUMMARY_ENGINE_DEVICE) : null,
    translateWithOther,
    // The translation was made from the feed's short version, not the full text on screen.
    fromShortVersion,
    // Save the full text on screen, then translate it.
    redoWithFullText: () => void run(targetLanguage, "save"),
  }
}

export default useArticleTranslation
