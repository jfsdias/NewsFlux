import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import { fetchModelCatalog, requestArticleTask } from "@/apis/article-intelligence"
import { authState } from "@/store/authState"
import { settingsState } from "@/store/settingsState"
import { setTranslationLanguage, translationLanguageState } from "@/store/translationLanguageState"
import { buildTranslationBody, validateTranslationResponse } from "@/utils/ai-task-contract"
import isArticleIntelligenceEnabled from "@/utils/article-intelligence-feature"
import { resolveSummaryModel } from "@/utils/article-intelligence-profile"
import { requestErrorCode } from "@/utils/article-summary-errors"
import {
  buildTranslationView,
  mergeTranslatedChunk,
  nextMissingChunk,
  peekCachedTranslation,
  storeCachedTranslation,
  translationCacheKey,
} from "@/utils/article-translation"
import { getAuthSessionKey, hasProvisionedApiKey } from "@/utils/auth"

const IDLE = { key: null, view: "original", status: "idle" }

/**
 * On-tap AI translation of the open article. Nothing is sent until the reader chooses Translate;
 * then the server translates its own authorized Miniflux text one chunk per request (the article
 * is never fetched from its origin and no text leaves the browser). Translated chunks are kept in
 * memory, so "Show original" and back costs nothing; a failed chunk keeps what was translated.
 */
const useArticleTranslation = ({ activeContent, routeEntryId, sessionRevision }) => {
  const auth = useStore(authState)
  const { aiSummaryModel } = useStore(settingsState, { keys: ["aiSummaryModel"] })
  const targetLanguage = useStore(translationLanguageState)
  const authSessionKey = getAuthSessionKey(auth)
  const entryId = Number(activeContent?.id)
  const entryVersion = activeContent?.hash
  const canTranslate =
    isArticleIntelligenceEnabled() &&
    Number.isSafeInteger(entryId) &&
    entryId > 0 &&
    Number(routeEntryId) === entryId &&
    hasProvisionedApiKey(auth)
  const keyFor = useCallback(
    (language) =>
      translationCacheKey({
        authSessionKey,
        sessionRevision,
        entryId,
        entryVersion,
        targetLanguage: language,
        modelPreference: aiSummaryModel,
      }),
    [aiSummaryModel, authSessionKey, entryId, entryVersion, sessionRevision],
  )
  const key = keyFor(targetLanguage)
  const [state, setState] = useState(IDLE)
  const controllerRef = useRef(null)

  // Another article, session or sign-in cancels a translation in flight; the original shows.
  useEffect(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    return () => controllerRef.current?.abort()
  }, [entryId, authSessionKey, sessionRevision])

  const run = useCallback(
    async (language) => {
      const runKey = keyFor(language)
      if (!canTranslate || !runKey) {
        return
      }
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      const isCurrent = () => controllerRef.current === controller && !controller.signal.aborted
      const update = (next) => {
        if (isCurrent()) {
          setState((current) =>
            current.key === runKey ? { ...current, ...next } : { ...IDLE, key: runKey, ...next },
          )
        }
      }
      let progress = peekCachedTranslation(runKey)
      const stop = (next) => {
        update({ progress, ...next })
        if (isCurrent()) {
          controllerRef.current = null
        }
      }
      update({ view: "translated", status: "loading", progress, errorCode: null })
      try {
        const catalog = await fetchModelCatalog({ signal: controller.signal })
        if (!catalog || !isCurrent()) {
          return
        }
        // The saved summary model; an unavailable choice is an error, never another model.
        const selection = resolveSummaryModel(aiSummaryModel, catalog)
        if (!selection.modelId) {
          stop({ status: "model_unavailable" })
          return
        }
        for (let index = nextMissingChunk(progress); index !== null;) {
          const chunkIndex = index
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
          if (!result || !isCurrent()) {
            return
          }
          const partial = progress ? "partial" : "error"
          if (result.kind === "error") {
            stop(
              result.error.code.startsWith("MODEL_NOT_")
                ? { status: "model_unavailable" }
                : { status: partial, errorCode: result.error.code },
            )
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
            // The article changed between chunks: never mix two versions.
            stop({ status: partial, errorCode: "STALE_SNAPSHOT" })
            return
          }
          progress = { ...merged, modelLabel: selection.entry.label }
          storeCachedTranslation(runKey, progress)
          index = nextMissingChunk(progress)
          update({ progress, status: index === null ? "done" : "loading" })
        }
        if (isCurrent()) {
          controllerRef.current = null
        }
      } catch (error) {
        if (isCurrent()) {
          stop({ status: progress ? "partial" : "error", errorCode: requestErrorCode(error) })
        }
      }
    },
    [aiSummaryModel, canTranslate, entryId, keyFor],
  )

  const translate = useCallback(() => {
    const cached = peekCachedTranslation(key)
    if (cached && nextMissingChunk(cached) === null) {
      setState({ ...IDLE, key, view: "translated", status: "done", progress: cached })
      return
    }
    void run(targetLanguage)
  }, [key, run, targetLanguage])

  const showOriginal = useCallback(() => {
    // Stops any chunk still in flight; what was translated stays cached for this tab.
    controllerRef.current?.abort()
    controllerRef.current = null
    setState(IDLE)
  }, [])

  const changeLanguage = useCallback(
    (language) => {
      setTranslationLanguage(language)
      const nextKey = keyFor(language)
      const cached = peekCachedTranslation(nextKey)
      if (cached && nextMissingChunk(cached) === null) {
        controllerRef.current?.abort()
        controllerRef.current = null
        setState({ ...IDLE, key: nextKey, view: "translated", status: "done", progress: cached })
        return
      }
      void run(language)
    },
    [keyFor, run],
  )

  const current = canTranslate && state.key === key ? state : IDLE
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
    retry: () => void run(targetLanguage),
    showOriginal,
    changeLanguage,
  }
}

export default useArticleTranslation
