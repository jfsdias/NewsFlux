import { Message, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { batch } from "nanostores"

import {
  getOriginalContent,
  saveEntryContent,
  saveToThirdPartyServices,
  setEntriesStarred,
  updateEntriesStatus,
} from "@/apis"
import confirmFetchedContentForAi from "@/components/Article/FetchedContentAiConfirm"
import { polyglotState } from "@/hooks/useLanguage"
import { haptic } from "@/platform/bridge"
import {
  acquireOriginalContentRequest,
  applyFetchedContent,
  contentState,
  isOriginalContentRequestCurrent,
  releaseOriginalContentRequest,
  setActiveContent,
  setEntries,
} from "@/store/contentState"
import {
  adjustUnreadInfo,
  setHistoryCount,
  setStarredCount,
  setUnreadStarredCount,
  setUnreadTodayCount,
} from "@/store/dataState"
import { recordReadingSignal } from "@/store/readingSignalsState"
import { getSettings } from "@/store/settingsState"
import { checkIsInLast24Hours } from "@/utils/date"
import {
  getEntryMutationSessionRevision,
  notifyEntryMutationIdle,
  recordEntryMutationIntent,
  recordEntryMutationRequestEnd,
  recordEntryMutationRequestStart,
  registerEntryMutationSessionReset,
} from "@/utils/entry-mutation-state"
import { publishEntryStatusMutationEvent } from "@/utils/entry-status-mutation-events"
import { fetchedContentAiPlan, patchEntries, storedContentVersion } from "@/utils/fetched-content"
import { copyTextToClipboard } from "@/utils/reader-action-bar"
import { tabPlaces } from "@/utils/tab-place"
import { openExternalUrl } from "@/utils/url"

/**
 * Fetches the full article through Miniflux and shows it in the open article. With "Auto-save
 * fetched content" on, Miniflux stores it (its own `update_content`), so its server-side readers
 * see it too. Resolves true once shown; false when another fetch is running or the reader moved
 * on. A failure throws only while this article is still open.
 */
const loadFetchedContent = async (entryId) => {
  const save = getSettings("updateContentOnFetch")
  const requestToken = acquireOriginalContentRequest(entryId)
  if (requestToken === null) {
    return false
  }
  const isCurrent = () =>
    isOriginalContentRequestCurrent(entryId, requestToken) &&
    contentState.get().activeContent?.id === entryId

  try {
    const response = await getOriginalContent(entryId, { save })
    return isCurrent() && applyFetchedContent(entryId, response, { saved: save })
  } catch (error) {
    if (isCurrent()) {
      throw error
    }
    return false
  } finally {
    releaseOriginalContentRequest(entryId, requestToken)
  }
}

/**
 * Saves the fetched content on screen as the entry's content in Miniflux, so its server-side
 * readers (the AI tools) read exactly that body. Nothing is fetched from the origin again. Resolves
 * true once saved; false when a fetch or save is already running or the reader moved on. A failure
 * throws only while this article is still open.
 *
 * @param {number} entryId
 */
export const saveDisplayedContent = async (entryId) => {
  const { activeContent } = contentState.get()
  if (activeContent?.id !== entryId || typeof activeContent.content !== "string") {
    return false
  }
  const requestToken = acquireOriginalContentRequest(entryId)
  if (requestToken === null) {
    return false
  }
  const { content } = activeContent
  const isCurrent = () =>
    isOriginalContentRequestCurrent(entryId, requestToken) &&
    contentState.get().activeContent?.id === entryId

  try {
    const stored = await saveEntryContent(entryId, content)
    // Miniflux sanitizes what it stores; show that, so the screen is what the AI reads.
    const storedContent =
      typeof stored?.content === "string" && stored.content ? stored.content : content
    return (
      isCurrent() &&
      applyFetchedContent(
        entryId,
        { content: storedContent, reading_time: stored?.reading_time },
        { saved: true },
      )
    )
  } catch (error) {
    if (isCurrent()) {
      throw error
    }
    return false
  } finally {
    releaseOriginalContentRequest(entryId, requestToken)
  }
}

/**
 * Before an AI tap reads the open article on the server. When it shows fetched content Miniflux
 * does not hold and fetched content is not saved automatically, the reader chooses: save it, or
 * let the AI read the feed's short version Miniflux holds (the full text stays on screen and the
 * result says so), or cancel. Resolves "direct", "save" or "short"; null on cancel.
 */
export const confirmAiSource = async (entryId) => {
  const state = contentState.get()
  const plan = fetchedContentAiPlan(state, entryId, {
    autoSave: getSettings("updateContentOnFetch"),
  })
  if (plan !== "ask") {
    return plan
  }
  const { polyglot } = polyglotState.get()
  const choice = await confirmFetchedContentForAi(polyglot, {
    allowShort: storedContentVersion(state, entryId) !== null,
  })
  if (choice === "cancel" || contentState.get().activeContent?.id !== entryId) {
    return null
  }
  return choice
}

const handleEntriesStatusUpdate = (entries, newStatus) => {
  const feedCountChanges = {}
  let unreadStarredCountChange = 0
  let unreadTodayCountChange = 0
  const filteredEntries = entries.filter((entry) => entry.status !== newStatus)
  if (filteredEntries.length === 0) {
    return
  }

  const statusDelta = newStatus === "read" ? -1 : 1
  for (const entry of filteredEntries) {
    const feedId = entry.feed.id
    const isRecent = checkIsInLast24Hours(entry.published_at)

    feedCountChanges[feedId] = (feedCountChanges[feedId] ?? 0) + statusDelta
    unreadStarredCountChange += entry.starred ? statusDelta : 0
    unreadTodayCountChange += isRecent ? statusDelta : 0
  }

  // Only the status: the open article may hold fetched content Miniflux does not store.
  const statusById = new Map(filteredEntries.map(({ id }) => [id, { status: newStatus }]))
  const { activeContent } = contentState.get()
  const hasActiveEntry = statusById.has(activeContent?.id)

  batch(() => {
    if (newStatus === "read") {
      setHistoryCount((prev) => prev + filteredEntries.length)
    } else {
      setHistoryCount((prev) => Math.max(0, prev - filteredEntries.length))
    }

    setUnreadStarredCount((prev) => Math.max(0, prev + unreadStarredCountChange))
    setUnreadTodayCount((prev) => Math.max(0, prev + unreadTodayCountChange))
    adjustUnreadInfo(feedCountChanges)

    if (hasActiveEntry && activeContent?.status !== newStatus) {
      setActiveContent({ ...activeContent, status: newStatus })
    }
    setEntries((prev) => patchEntries(prev, statusById))
  })
}

let nextStarMutationVersion = 0
let nextStatusMutationVersion = 0
const starMutationByEntryId = new Map()
const statusMutationByEntryId = new Map()

registerEntryMutationSessionReset(() => {
  starMutationByEntryId.clear()
  statusMutationByEntryId.clear()
})

const getCurrentEntry = (entryId, fallbackEntry, optimisticFields) => {
  const content = contentState.get()
  return (
    content.entries.find(({ id }) => id === entryId) ??
    (content.activeContent?.id === entryId
      ? content.activeContent
      : { ...fallbackEntry, ...optimisticFields })
  )
}

function startStatusMutationBatch(states, targetStatus) {
  const currentSessionRevision = getEntryMutationSessionRevision()
  const attempts = states
    .filter(
      (state) =>
        statusMutationByEntryId.get(state.entryId) === state &&
        state.sessionRevision === currentSessionRevision &&
        !state.inFlight &&
        state.desiredStatus === targetStatus &&
        state.confirmedStatus !== targetStatus,
    )
    .map((state) => {
      state.inFlight = true
      return { state, version: state.version }
    })

  if (attempts.length === 0) {
    return
  }

  const { sessionRevision } = attempts[0].state
  recordEntryMutationRequestStart(sessionRevision)
  void updateEntriesStatus(
    attempts.map(({ state }) => state.entryId),
    targetStatus,
  ).then(
    () => settleStatusMutationBatch(attempts, targetStatus, true),
    (error) => settleStatusMutationBatch(attempts, targetStatus, false, error),
  )
}

function settleStatusMutationBatch(attempts, targetStatus, succeeded, error) {
  const { sessionRevision } = attempts[0].state
  recordEntryMutationRequestEnd(sessionRevision)
  if (sessionRevision !== getEntryMutationSessionRevision()) {
    for (const { state } of attempts) {
      state.inFlight = false
    }
    notifyEntryMutationIdle(sessionRevision)
    return
  }

  const errorCallbacks = new Set()
  const nextStatesByStatus = new Map()
  const rollbackEntriesByStatus = new Map()
  const settledEntryIds = []
  const previousStatuses = {}

  for (const attempt of attempts) {
    const { state, version } = attempt
    if (statusMutationByEntryId.get(state.entryId) !== state || !state.inFlight) {
      continue
    }

    settledEntryIds.push(state.entryId)
    previousStatuses[state.entryId] = state.confirmedStatus
    state.inFlight = false
    if (succeeded) {
      state.confirmedStatus = targetStatus
    } else if (state.version === version) {
      const rollbackEntry = getCurrentEntry(state.entryId, state.fallbackEntry, {
        status: targetStatus,
      })
      if (rollbackEntry.status !== state.confirmedStatus) {
        const rollbackEntries = rollbackEntriesByStatus.get(state.confirmedStatus) ?? []
        rollbackEntries.push(rollbackEntry)
        rollbackEntriesByStatus.set(state.confirmedStatus, rollbackEntries)
      }
      if (state.onError) {
        errorCallbacks.add(state.onError)
      }
      state.desiredStatus = state.confirmedStatus
    }

    if (state.desiredStatus === state.confirmedStatus) {
      statusMutationByEntryId.delete(state.entryId)
    } else {
      const nextStates = nextStatesByStatus.get(state.desiredStatus) ?? []
      nextStates.push(state)
      nextStatesByStatus.set(state.desiredStatus, nextStates)
    }
  }

  for (const [rollbackStatus, rollbackEntries] of rollbackEntriesByStatus) {
    handleEntriesStatusUpdate(rollbackEntries, rollbackStatus)
  }
  publishEntryStatusMutationEvent(
    {
      entryIds: settledEntryIds,
      previousStatuses,
      targetStatus,
      outcome: succeeded ? "confirmed" : "rejected",
      pendingEntryIds: settledEntryIds.filter((id) => statusMutationByEntryId.has(id)),
      sessionRevision,
    },
    getEntryMutationSessionRevision(),
  )
  for (const onError of errorCallbacks) {
    onError(error)
  }
  for (const [nextStatus, nextStates] of nextStatesByStatus) {
    startStatusMutationBatch(nextStates, nextStatus)
  }
  notifyEntryMutationIdle(sessionRevision)
}

export const updateEntriesStatusOptimistically = (entries, newStatus, onError) => {
  const entriesById = new Map(
    entries.filter((entry) => entry.status !== newStatus).map((entry) => [entry.id, entry]),
  )
  const optimisticEntries = [...entriesById.values()]
  if (optimisticEntries.length === 0) {
    return
  }

  const sessionRevision = recordEntryMutationIntent()
  publishEntryStatusMutationEvent(
    {
      entryIds: optimisticEntries.map(({ id }) => id),
      previousStatuses: Object.fromEntries(optimisticEntries.map(({ id, status }) => [id, status])),
      targetStatus: newStatus,
      outcome: "intent",
      sessionRevision,
    },
    getEntryMutationSessionRevision(),
  )
  const version = ++nextStatusMutationVersion
  const statesToStart = []
  for (const entry of optimisticEntries) {
    let state = statusMutationByEntryId.get(entry.id)
    if (state) {
      state.desiredStatus = newStatus
      state.fallbackEntry = entry
      state.onError = onError
      state.version = version
    } else {
      state = {
        confirmedStatus: entry.status,
        desiredStatus: newStatus,
        entryId: entry.id,
        fallbackEntry: entry,
        inFlight: false,
        onError,
        sessionRevision,
        version,
      }
      statusMutationByEntryId.set(entry.id, state)
    }

    if (state.inFlight) {
      continue
    }
    if (state.desiredStatus === state.confirmedStatus) {
      statusMutationByEntryId.delete(state.entryId)
    } else {
      statesToStart.push(state)
    }
  }

  handleEntriesStatusUpdate(optimisticEntries, newStatus)
  startStatusMutationBatch(statesToStart, newStatus)
}

/**
 * A widget, notification or voice request of the phone app already changed these stories on the
 * server: counts, Home and the lists follow without another request.
 */
export const acceptEntriesStatus = (entries, newStatus) => {
  const changed = entries.filter(({ status }) => status !== newStatus)
  const sessionRevision = getEntryMutationSessionRevision()
  const event = {
    entryIds: changed.map(({ id }) => id),
    previousStatuses: Object.fromEntries(changed.map(({ id, status }) => [id, status])),
    targetStatus: newStatus,
    sessionRevision,
  }
  publishEntryStatusMutationEvent({ ...event, outcome: "intent" }, sessionRevision)
  handleEntriesStatusUpdate(changed, newStatus)
  publishEntryStatusMutationEvent(
    { ...event, outcome: "confirmed", pendingEntryIds: [] },
    sessionRevision,
  )
}

export const markEntriesAsRead = (entries) => {
  const requestedEntriesById = new Map(entries.map((entry) => [entry.id, entry]))
  const content = contentState.get()
  const currentEntriesById = new Map(content.entries.map((entry) => [entry.id, entry]))
  const unreadEntries = [...requestedEntriesById.values()]
    .map(
      (entry) =>
        currentEntriesById.get(entry.id) ??
        (content.activeContent?.id === entry.id ? content.activeContent : entry),
    )
    .filter(({ status }) => status === "unread")
  if (unreadEntries.length === 0) {
    return
  }

  void updateEntriesStatusOptimistically(unreadEntries, "read", () => {
    const { polyglot } = polyglotState.get()
    Message.error(polyglot.t("actions.mark_as_read_error"))
  })
}

export const handleOpenLinkExternally = (entry) => {
  const opened = openExternalUrl(entry.url)
  if (!opened) {
    const { polyglot } = polyglotState.get()
    Message.error(polyglot.t("actions.invalid_source_link"))
  }
  return opened
}

const handleEntryStarredUpdate = (entry, newStarred) => {
  const starredCountChange = newStarred ? 1 : -1
  setStarredCount((prev) => Math.max(0, prev + starredCountChange))

  if (entry.status === "unread") {
    setUnreadStarredCount((prev) => Math.max(0, prev + starredCountChange))
  }

  const currentActiveContent = contentState.get().activeContent
  if (currentActiveContent?.id === entry.id) {
    setActiveContent({ ...currentActiveContent, starred: newStarred })
  }
  // Only the star: the open article may hold fetched content Miniflux does not store.
  setEntries((prev) => patchEntries(prev, new Map([[entry.id, { starred: newStarred }]])))
  tabPlaces.change([entry.id], { starred: newStarred })
}

const removeUnstarredEntryFromStarredList = (entryId) => {
  if (contentState.get().infoFrom === "starred") {
    setEntries((prev) =>
      prev.filter((currentEntry) => currentEntry.id !== entryId || currentEntry.starred),
    )
  }
}

function startStarMutation(state) {
  const currentSessionRevision = getEntryMutationSessionRevision()
  if (
    starMutationByEntryId.get(state.entryId) !== state ||
    state.sessionRevision !== currentSessionRevision ||
    state.inFlight ||
    state.desiredStarred === state.confirmedStarred
  ) {
    return
  }

  const { desiredStarred: targetStarred, sessionRevision, version } = state
  state.inFlight = true
  recordEntryMutationRequestStart(sessionRevision)
  void setEntriesStarred([state.entryId], targetStarred).then(
    () => settleStarMutation(state, version, targetStarred, true),
    (error) => settleStarMutation(state, version, targetStarred, false, error),
  )
}

function settleStarMutation(state, version, targetStarred, succeeded, error) {
  recordEntryMutationRequestEnd(state.sessionRevision)
  if (state.sessionRevision !== getEntryMutationSessionRevision()) {
    state.inFlight = false
    notifyEntryMutationIdle(state.sessionRevision)
    return
  }
  if (starMutationByEntryId.get(state.entryId) !== state || !state.inFlight) {
    notifyEntryMutationIdle(state.sessionRevision)
    return
  }

  state.inFlight = false
  if (succeeded) {
    state.confirmedStarred = targetStarred
  } else if (state.version === version) {
    const rollbackEntry = getCurrentEntry(state.entryId, state.fallbackEntry, {
      starred: targetStarred,
    })
    if (rollbackEntry.starred !== state.confirmedStarred) {
      handleEntryStarredUpdate(rollbackEntry, state.confirmedStarred)
    }
    state.desiredStarred = state.confirmedStarred
    state.onError?.(error)
  }

  if (state.desiredStarred === state.confirmedStarred) {
    starMutationByEntryId.delete(state.entryId)
    if (!state.confirmedStarred) {
      removeUnstarredEntryFromStarredList(state.entryId)
    }
  } else {
    startStarMutation(state)
  }
  notifyEntryMutationIdle(state.sessionRevision)
}

const updateEntryStarredOptimistically = (entry, newStarred, onError) => {
  const sessionRevision = recordEntryMutationIntent()
  let state = starMutationByEntryId.get(entry.id)
  const version = ++nextStarMutationVersion
  if (state) {
    state.desiredStarred = newStarred
    state.fallbackEntry = entry
    state.onError = onError
    state.version = version
  } else {
    state = {
      confirmedStarred: entry.starred,
      desiredStarred: newStarred,
      entryId: entry.id,
      fallbackEntry: entry,
      inFlight: false,
      onError,
      sessionRevision,
      version,
    }
    starMutationByEntryId.set(entry.id, state)
  }

  handleEntryStarredUpdate(entry, newStarred)
  if (state.inFlight) {
    return
  }
  if (state.desiredStarred === state.confirmedStarred) {
    starMutationByEntryId.delete(state.entryId)
  } else {
    startStarMutation(state)
  }
}

const useEntryActions = () => {
  const { polyglot } = useStore(polyglotState)

  const handleToggleStatus = (entry) => {
    const newStatus = entry.status === "read" ? "unread" : "read"
    void updateEntriesStatusOptimistically([entry], newStatus, () => {
      Message.error(
        newStatus === "read"
          ? polyglot.t("actions.mark_as_read_error")
          : polyglot.t("actions.mark_as_unread_error"),
      )
    })
  }

  const handleToggleStarred = (entry) => {
    const newStarred = !entry.starred
    haptic(newStarred ? "success" : "light")
    if (newStarred) {
      void recordReadingSignal("stars", entry)
    }
    updateEntryStarredOptimistically(entry, newStarred, () => {
      Message.error(
        newStarred ? polyglot.t("actions.star_error") : polyglot.t("actions.unstar_error"),
      )
    })
  }

  const handleFetchContent = async () => {
    const { activeContent, isOriginalContentFetched } = contentState.get()
    if (!activeContent || isOriginalContentFetched) {
      return false
    }

    try {
      const fetched = await loadFetchedContent(activeContent.id)
      if (fetched) {
        Message.success(polyglot.t("actions.fetched_content_success"))
      }
      return fetched
    } catch (error) {
      console.error("Failed to fetch content:", error)
      Message.error(polyglot.t("actions.fetched_content_error"))
      return false
    }
  }

  const handleSaveToThirdPartyServices = async (entry) => {
    try {
      const response = await saveToThirdPartyServices(entry.id)
      if (response.status === 202) {
        Notification.success(
          /** @type {import("@arco-design/web-react").NotificationProps} */ ({
            title: polyglot.t("actions.saved_to_third-party_services_success"),
          }),
        )
      } else {
        Notification.error(
          /** @type {import("@arco-design/web-react").NotificationProps} */ ({
            title: polyglot.t("actions.saved_to_third-party_services_error"),
          }),
        )
      }
    } catch (error) {
      console.error("Failed to save to third-party services:", error)
      Notification.error(
        /** @type {import("@arco-design/web-react").NotificationProps} */ ({
          title: polyglot.t("actions.saved_to_third-party_services_error"),
        }),
      )
    }
  }

  const handleCopyLink = async (entry) => {
    const copied = await copyTextToClipboard(entry?.url)
    if (copied) {
      Message.success(polyglot.t("actions.link_copied"))
    } else {
      Message.error(polyglot.t("actions.copy_failed"))
    }
    return copied
  }

  return {
    handleCopyLink,
    handleFetchContent,
    handleOpenLinkExternally,
    handleSaveToThirdPartyServices,
    handleToggleStarred,
    handleToggleStatus,
  }
}

export default useEntryActions
