import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import { fetchModelCatalog, requestArticleTask } from "@/apis/article-intelligence"
import { authState } from "@/store/authState"
import { dataState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { buildBriefingBody, validateBriefingResponse } from "@/utils/ai-task-contract"
import { settleTaskState } from "@/utils/ai-task-state"
import isArticleIntelligenceEnabled from "@/utils/article-intelligence-feature"
import { buildSummaryProfile, resolveSummaryModel } from "@/utils/article-intelligence-profile"
import { requestErrorCode } from "@/utils/article-summary-errors"
import { getAuthSessionKey, hasProvisionedApiKey } from "@/utils/auth"
import {
  briefingSnapshotKey,
  peekCachedBriefing,
  selectBriefingEntries,
  storeCachedBriefing,
} from "@/utils/essentials-briefing"

// A cancelled briefing goes back to the closed "Brief me" control for its snapshot.
const idleFor = (key) => ({ key, visible: false, status: "idle" })

const SETTING_KEYS = [
  "aiSummaryModel",
  "aiSummaryLanguage",
  "aiSummaryLength",
  "aiSummaryFocus",
  "aiSummarySections",
]

/**
 * Optional AI briefing of the Home Essentials. Never runs on load or in the background: only
 * `brief()` (a tap) sends anything, and then only entry IDs and closed identifiers; the server
 * reads the titles and short excerpts itself. Hidden entirely while AI is off (kill switch) or
 * the session has no provisioned Miniflux key.
 */
const useEssentialsBriefing = (items) => {
  const auth = useStore(authState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const settings = useStore(settingsState, { keys: SETTING_KEYS })
  const authSessionKey = getAuthSessionKey(auth)
  const entries = selectBriefingEntries(items)
  const available =
    isArticleIntelligenceEnabled() && hasProvisionedApiKey(auth) && entries.length > 0
  const snapshotKey = briefingSnapshotKey({ authSessionKey, sessionRevision, entries, settings })
  const [state, setState] = useState({ key: null, status: "idle" })
  const controllerRef = useRef(null)

  // A new snapshot (other stories, session or choice) cancels a request in flight. Its state is
  // settled when read (see settleTaskState), so coming back never shows a stuck "loading".
  useEffect(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    return () => controllerRef.current?.abort()
  }, [snapshotKey])

  const brief = useCallback(async () => {
    if (!available || !snapshotKey) {
      return
    }
    if (peekCachedBriefing(snapshotKey)) {
      setState({ key: snapshotKey, visible: true, status: "cached" })
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const key = snapshotKey
    const isCurrent = () => controllerRef.current === controller && !controller.signal.aborted
    const finish = (next) => {
      if (isCurrent()) {
        controllerRef.current = null
        setState({ key, visible: true, ...next })
      }
    }
    // A session change answered with no result: cancel this run so its state settles.
    const cancel = () => {
      if (isCurrent()) {
        controller.abort()
        controllerRef.current = null
        setState((current) => settleTaskState(current, idleFor(current.key)))
      }
    }
    setState({ key, visible: true, status: "loading", controller })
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
      const selection = resolveSummaryModel(settings.aiSummaryModel, catalog)
      if (!selection.modelId) {
        finish({ status: "model_unavailable" })
        return
      }
      const entryIds = entries.map((entry) => Number(entry.id))
      // The briefing task only takes the baseline languages (contract v4).
      const { language } = buildSummaryProfile(settings)
      const result = await requestArticleTask({
        entryId: entryIds[0],
        signal: controller.signal,
        buildBody: (requestId) =>
          buildBriefingBody({ requestId, modelId: selection.modelId, entryIds, language }),
        validate: validateBriefingResponse,
        options: { entryIds, modelId: selection.modelId, language },
      })
      if (!result) {
        cancel()
        return
      }
      if (!isCurrent()) {
        return
      }
      if (result.kind === "error") {
        finish(
          result.error.code.startsWith("MODEL_NOT_")
            ? { status: "model_unavailable" }
            : { status: "error", errorCode: result.error.code },
        )
        return
      }
      if (result.kind !== "result") {
        finish({ status: "error", errorCode: "INVALID_RESPONSE" })
        return
      }
      const finished = {
        status: result.result.status,
        briefing: result.result,
        modelLabel: selection.entry.label,
      }
      storeCachedBriefing(key, { ...finished })
      finish(finished)
    } catch (error) {
      finish({ status: "error", errorCode: requestErrorCode(error) })
    }
  }, [available, entries, settings, snapshotKey])

  const hide = useCallback(() => {
    setState((current) => ({ ...current, visible: false }))
  }, [])

  const current = state.key === snapshotKey ? settleTaskState(state, idleFor(state.key)) : null
  const cached = peekCachedBriefing(snapshotKey)
  // A briefing already made for this snapshot is shown again at once, without a new request.
  const view = current?.status === "loading" ? current : (cached ?? current)
  return {
    available,
    brief,
    hide,
    visible: Boolean(current?.visible),
    status: view?.status ?? "idle",
    briefing: view?.briefing ?? null,
    modelLabel: view?.modelLabel ?? null,
    errorCode: view?.errorCode ?? null,
    hasCached: Boolean(cached),
  }
}

export default useEssentialsBriefing
