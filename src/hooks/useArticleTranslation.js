import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { fetchModelCatalog, requestArticleTask } from "@/apis/article-intelligence"
import { confirmAiSource, saveDisplayedContent } from "@/hooks/useEntryActions"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"
import { setTranslationLanguage, translationLanguageState } from "@/store/translationLanguageState"
import { buildTranslationBody, validateTranslationResponse } from "@/utils/ai-task-contract"
import { advanceTranslationRun, isRunVersionStale, settleTaskState } from "@/utils/ai-task-state"
import isArticleIntelligenceEnabled from "@/utils/article-intelligence-feature"
import { resolveSummaryModel } from "@/utils/article-intelligence-profile"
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
import { getAuthSessionKey, hasProvisionedApiKey } from "@/utils/auth"
import { displayedContentVersion, mustSaveBeforeAi } from "@/utils/fetched-content"

const IDLE = { key: null, view: "original", status: "idle" }

/**
 * On-tap AI translation of the open article. Nothing is sent until the reader chooses Translate;
 * then the server translates its own authorized Miniflux text one chunk per request (the article
 * is never fetched from its origin and no text leaves the browser). Translated chunks are kept in
 * memory, so "Show original" and back costs nothing; a failed chunk keeps what was translated.
 * One tap sends at most TRANSLATION_CHUNKS_PER_TAP requests; a longer article pauses there with
 * "Continue". Fetched full content is what is translated: Miniflux saves it first when needed.
 */
const useArticleTranslation = ({ activeContent, routeEntryId, sessionRevision }) => {
  const auth = useStore(authState)
  const { aiSummaryModel } = useStore(settingsState, { keys: ["aiSummaryModel"] })
  const targetLanguage = useStore(translationLanguageState)
  const authSessionKey = getAuthSessionKey(auth)
  const entryId = Number(activeContent?.id)
  // The body on screen: fetched full content is another version than the feed's teaser.
  const contentVersion = useMemo(
    () => displayedContentVersion({ hash: activeContent?.hash, content: activeContent?.content }),
    [activeContent?.hash, activeContent?.content],
  )
  const canTranslate =
    isArticleIntelligenceEnabled() &&
    Number.isSafeInteger(entryId) &&
    entryId > 0 &&
    Number(routeEntryId) === entryId &&
    hasProvisionedApiKey(auth)
  const keyFor = useCallback(
    (language, entryVersion = contentVersion) =>
      translationCacheKey({
        authSessionKey,
        sessionRevision,
        entryId,
        entryVersion,
        targetLanguage: language,
        modelPreference: aiSummaryModel,
      }),
    [aiSummaryModel, authSessionKey, contentVersion, entryId, sessionRevision],
  )
  const key = keyFor(targetLanguage)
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
    if (isRunVersionStale(runVersionRef.current, contentVersion)) {
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [contentVersion])

  const run = useCallback(
    async (language) => {
      if (!canTranslate) {
        return
      }
      // Fetched content Miniflux does not hold is translated only once the reader chose how.
      if (mustSaveBeforeAi(contentState.get(), entryId) && !(await confirmAiSource(entryId))) {
        return
      }
      // The body on screen now: choosing the short version above shows the stored body again.
      let runVersion = displayedContentVersion(contentState.get().activeContent)
      let runKey = keyFor(language, runVersion)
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
      update({ view: "translated", status: "loading", progress, errorCode: null, controller })
      try {
        const catalog = await fetchModelCatalog({ signal: controller.signal })
        if (!catalog) {
          cancel()
          return
        }
        if (!isCurrent()) {
          return
        }
        // The saved summary model; an unavailable choice is an error, never another model.
        const selection = resolveSummaryModel(aiSummaryModel, catalog)
        if (!selection.modelId) {
          stop({ status: "model_unavailable" })
          return
        }
        // The server translates the Miniflux text; fetched content it does not hold is saved
        // there first, exactly as shown.
        if (mustSaveBeforeAi(contentState.get(), entryId)) {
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
          runKey = keyFor(language, runVersion)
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
          sent += 1
          const result = await requestArticleTask({
            entryId,
            signal: controller.signal,
            buildBody: (requestId) =>
              buildTranslationBody({
                requestId,
                modelId: selection.modelId,
                targetLanguage: language,
                chunkIndex,
              }),
            validate: validateTranslationResponse,
            options: { entryId, modelId: selection.modelId, targetLanguage: language, chunkIndex },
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
          progress = { ...merged, modelLabel: selection.entry.label }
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
    [aiSummaryModel, canTranslate, entryId, keyFor],
  )

  const showCached = useCallback((nextKey) => {
    const cached = peekCachedTranslation(nextKey)
    if (!cached || nextMissingChunk(cached) !== null) {
      return false
    }
    controllerRef.current?.abort()
    controllerRef.current = null
    setState({ ...IDLE, key: nextKey, view: "translated", status: "done", progress: cached })
    return true
  }, [])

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

  const changeLanguage = useCallback(
    (language) => {
      setTranslationLanguage(language)
      if (!showCached(keyFor(language))) {
        void run(language)
      }
    },
    [keyFor, run, showCached],
  )

  const current = canTranslate && state.key === key ? settleTaskState(state, IDLE) : IDLE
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
    retry: () => void run(targetLanguage),
    showOriginal,
    changeLanguage,
  }
}

export default useArticleTranslation
