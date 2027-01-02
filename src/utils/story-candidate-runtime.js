// Node's direct contract tests require explicit sibling extensions.
/* eslint-disable import/extensions */
import { getStoryCandidates } from "./story-candidate-api.js"
import {
  createStoryCandidateGeneration,
  failStoryCandidateGeneration,
  invalidateStoryCandidateGeneration,
  resolveStoryCandidateGeneration,
} from "./story-candidate-generation.js"
import {
  createStoryCandidateRequest,
  STORY_CANDIDATE_ENTRY_LIMIT,
} from "./story-candidate-request.js"
/* eslint-enable import/extensions */

const noop = () => null

// A request can fail for a reason that passes: the phone drops the connections of an app left in the
// background, the queue is full, the ranker restarts. Unless the error is a refusal (`refused`, see
// story-candidate-api.js), the same list is asked for again after these waits, and then no more
// until the reader comes back to the app.
const RETRY_DELAYS_MS = [5000, 60_000]

/** Calls `listener` when the app or tab is visible again and when the connection is back. */
const listenForReturn = (listener) => {
  const handleVisibilityChange = () => {
    if (document.visibilityState !== "hidden") {
      listener()
    }
  }
  globalThis.document?.addEventListener("visibilitychange", handleVisibilityChange)
  globalThis.addEventListener?.("online", listener)
  return () => {
    globalThis.document?.removeEventListener("visibilitychange", handleVisibilityChange)
    globalThis.removeEventListener?.("online", listener)
  }
}

const generationContext = (current) => ({
  generationId: current.generationId,
  requestKey: current.requestKey,
  identityKey: current.identityKey,
  sessionRevision: current.sessionRevision,
  profile: current.profile,
})

// The window is whole Home pages (`pageSize` each), at least one, capped at
// STORY_CANDIDATE_ENTRY_LIMIT. Home loads one page and the rest only on scroll, so waiting for the
// cap would never rank a first page smaller than it; each further complete page widens the window
// (a new request), and a partly loaded page changes nothing.
const validTargetCount = (content, pageSize) => {
  const total = Number(content?.total)
  if (!Number.isSafeInteger(total) || total < 2) {
    return null
  }
  const loaded = Array.isArray(content?.entries) ? content.entries.length : 0
  const pages = Math.max(1, Math.floor(Math.min(loaded, STORY_CANDIDATE_ENTRY_LIMIT) / pageSize))
  return Math.min(STORY_CANDIDATE_ENTRY_LIMIT, pages * pageSize, total)
}

const validPageSize = (value) =>
  Number.isSafeInteger(value) && value >= 2 ? value : STORY_CANDIDATE_ENTRY_LIMIT

const isHomeSnapshotReady = (content) =>
  content?.infoFrom === "home" &&
  content?.isArticleListReady === true &&
  !content?.articleListError &&
  Array.isArray(content?.entries)

/**
 * @param {{ contentStore: Object, identityKey: string, sessionRevision: number, pageSize: number,
 *   profile?: string | null, getCandidates?: Function, onPending?: (state: Object) => void,
 *   onReady?: (state: Object) => void, onFailed?: (state: Object) => void,
 *   onDispose?: () => void, onReturn?: (listener: () => void) => () => void }} options
 */
const startHomeStoryCandidateRuntime = ({
  contentStore,
  identityKey,
  sessionRevision,
  pageSize,
  profile = null,
  getCandidates = getStoryCandidates,
  onPending = noop,
  onReady = noop,
  onFailed = noop,
  onDispose = noop,
  onReturn = listenForReturn,
}) => {
  const windowSize = validPageSize(pageSize)
  let disposed = false
  let generation = null
  let generationSequence = 0
  let completedRequestKey = null
  let abortController = null
  let unanswered = false
  let retries = 0
  let retryTimer = null
  let retryDue = false

  const cancelRetry = () => {
    clearTimeout(retryTimer)
    retryTimer = null
    retryDue = false
  }

  const scheduleRetry = () => {
    cancelRetry()
    if (retries < RETRY_DELAYS_MS.length) {
      retryTimer = setTimeout(() => {
        retryDue = true
        refresh()
      }, RETRY_DELAYS_MS[retries])
      retries += 1
    }
  }

  const invalidatePending = () => {
    if (generation?.status === "pending") {
      generation = invalidateStoryCandidateGeneration(generation)
    }
    abortController?.abort()
    abortController = null
  }

  const refresh = (content = contentStore.get()) => {
    if (disposed || !isHomeSnapshotReady(content)) {
      return
    }

    const targetCount = validTargetCount(content, windowSize)
    if (targetCount === null || content.entries.length < targetCount) {
      return
    }

    // The profile is part of the request key: switching profiles starts a new request instead of
    // reusing the cached candidates (the local cache of candidates/grouping is thereby invalidated).
    const request = createStoryCandidateRequest(content.entries, targetCount, profile)
    if (request.entries.length < targetCount) {
      return
    }
    const windowIds = new Set(request.entries.map((entry) => entry.id))
    const windowEntries = content.entries.filter((entry) => windowIds.has(Number(entry?.id)))
    const sameList = generation?.requestKey === request.requestKey
    if (request.requestKey === completedRequestKey || (sameList && !retryDue)) {
      return
    }

    if (!sameList) {
      retries = 0
    }
    unanswered = false
    cancelRetry()
    invalidatePending()
    const nextGeneration = createStoryCandidateGeneration({
      generationId: `story-${sessionRevision}-${++generationSequence}`,
      requestKey: request.requestKey,
      identityKey,
      sessionRevision,
      profile,
    })
    generation = nextGeneration
    abortController = new AbortController()
    onPending({ requestKey: request.requestKey, identityKey, sessionRevision, profile })

    Promise.resolve(
      getCandidates(windowEntries, {
        signal: abortController.signal,
        profile,
      }),
    )
      .then((response) => {
        if (disposed || generation?.generationId !== nextGeneration.generationId) {
          return null
        }
        const resolved = resolveStoryCandidateGeneration(generation, {
          ...generationContext(nextGeneration),
          candidates: response.candidates,
        })
        if (resolved === generation && resolved.status !== "ready") {
          return null
        }
        generation = resolved
        completedRequestKey = nextGeneration.requestKey
        abortController = null
        onReady({
          requestKey: nextGeneration.requestKey,
          identityKey,
          sessionRevision,
          profile,
          candidates: response.candidates,
          model: response.model,
          responseProfile: response.profile,
          thresholds: response.thresholds,
          profileFallback: response.profileFallback === true,
        })
        return null
      })
      .catch((error) => {
        // Our own aborts come with a new generation or the disposal; any other is a lost request.
        if (disposed || generation?.generationId !== nextGeneration.generationId) {
          return null
        }
        const failed = failStoryCandidateGeneration(generation, generationContext(nextGeneration))
        if (failed === generation && failed.status !== "failed") {
          return null
        }
        generation = failed
        unanswered = error?.refused !== true
        completedRequestKey = unanswered ? null : nextGeneration.requestKey
        abortController = null
        onFailed({ requestKey: nextGeneration.requestKey, identityKey, sessionRevision, profile })
        if (unanswered) {
          scheduleRetry()
        }
        return null
      })
  }

  const unsubscribe = contentStore.listen(refresh)
  const stopListeningForReturn = onReturn(() => {
    retries = 0
    if (unanswered && !retryDue) {
      scheduleRetry()
    }
  })
  queueMicrotask(() => refresh())

  return {
    dispose: () => {
      if (disposed) {
        return
      }
      disposed = true
      unsubscribe()
      stopListeningForReturn()
      cancelRetry()
      invalidatePending()
      onDispose()
    },
  }
}

export default startHomeStoryCandidateRuntime
