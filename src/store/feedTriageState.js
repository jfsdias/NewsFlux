import { atom, computed } from "nanostores"

import { authState } from "./authState"
import {
  activeContentIdState,
  contentState,
  displayedEntriesState,
  duplicateProjectionState,
} from "./contentState"
import { dataState } from "./dataState"
import { settingsState } from "./settingsState"

import { getNearDuplicates, nearDuplicatesEndpoint } from "@/utils/feed-triage/api"
import { CLICKBAIT_MODEL, feedClickbaitThreshold } from "@/utils/feed-triage/clickbait"
import { getTriageReview, triageReviewEndpoint } from "@/utils/feed-triage/review"
import {
  applyReviewVerdicts,
  isLargeView,
  projectRepeatedGroups,
  triageView,
  uncertainReviewItems,
} from "@/utils/feed-triage/triage"

// Local "not clickbait" feedback, per feed, never sent to the server. Each 3 dismissals raise that
// feed's threshold by +0.1 (ceiling 0.95) — see clickbait.js.
const dismissKey = (feedId) => `feed-triage:dismissed:${feedId}`

const readDismissCount = (feedId) => {
  try {
    const value = Number(globalThis.localStorage?.getItem(dismissKey(feedId)))
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  } catch {
    return 0
  }
}

export const feedTriageDismissalsState = atom({})

// Entry ids the user marked "not clickbait" (local only); they lose the badge immediately and
// their feed's counter rises (3 dismissals -> +0.1 threshold, ceiling 0.95).
export const dismissedClickbaitEntriesState = atom(new Set())

const ENTRIES_KEY = "feed-triage:not-clickbait-entries"

const loadDismissedEntries = () => {
  try {
    const raw = globalThis.localStorage?.getItem(ENTRIES_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) {
      dismissedClickbaitEntriesState.set(
        new Set(parsed.map(Number).filter((value) => Number.isFinite(value))),
      )
    }
  } catch {
    // No storage (SSR/tests): nothing dismissed yet.
  }
}
loadDismissedEntries()

const loadDismissals = () => {
  const counts = {}
  try {
    for (let index = 0; index < globalThis.localStorage.length; index += 1) {
      const key = globalThis.localStorage.key(index)
      if (key?.startsWith("feed-triage:dismissed:")) {
        counts[key.slice("feed-triage:dismissed:".length)] = readDismissCount(
          key.slice("feed-triage:dismissed:".length),
        )
      }
    }
  } catch {
    // No storage (SSR/tests): no feedback yet.
  }
  feedTriageDismissalsState.set(counts)
}
loadDismissals()

export const dismissClickbaitEntry = (entryId, feedId) => {
  const id = String(feedId)
  const next = { ...feedTriageDismissalsState.get(), [id]: readDismissCount(id) + 1 }
  try {
    globalThis.localStorage?.setItem(dismissKey(id), String(next[id]))
  } catch {
    // Feedback is best-effort local state.
  }
  feedTriageDismissalsState.set(next)
  const entries = new Set(dismissedClickbaitEntriesState.get())
  entries.add(Number(entryId))
  try {
    globalThis.localStorage?.setItem(ENTRIES_KEY, JSON.stringify([...entries]))
  } catch {
    // Best-effort local state.
  }
  dismissedClickbaitEntriesState.set(entries)
  return next[id]
}

// The L2 answer of the last triage run (fail-open: empty when the flag is off or the server is
// down). `nearDupMinCosine` is the cosine floor the active similarity profile used, echoed by the
// sidecar; null when the sidecar does not send it (older deployment -> the frozen constant).
export const nearDupPairsState = atom({ requestKey: null, pairs: [], nearDupMinCosine: null })

// The last triage result, scoped to the view that produced it.
export const feedTriageResultState = atom({
  scope: null,
  largeView: false,
  groups: [],
  clickbait: {},
})

// The last LLM review (POST /v1/triage-review), scoped to the view that produced it. Fail-open:
// when the endpoint is unavailable or fails, verdicts are empty and the marks stay unchanged.
export const triageReviewState = atom({
  scope: null,
  available: false,
  reasonCode: null,
  verdicts: [],
  pairById: new Map(),
})

// Opt-in (OFF by default): keep the LLM verdicts locally as distillation candidates. Local
// storage only — nothing is ever sent anywhere else.
const CANDIDATES_KEY = "feed-triage:llm-candidates"
const CANDIDATES_CAP = 500

const keepReviewCandidatesLocally = (items, verdicts) => {
  try {
    const byKey = new Map(items.map((item) => [`${item.kind}:${item.id}`, item]))
    const raw = globalThis.localStorage?.getItem(CANDIDATES_KEY)
    const existing = raw ? JSON.parse(raw) : []
    const rows = Array.isArray(existing) ? existing : []
    for (const verdict of verdicts) {
      const item = byKey.get(`${verdict?.kind}:${verdict?.id}`)
      if (!item) {
        continue
      }
      rows.push({
        id: item.id,
        kind: item.kind,
        title: item.title,
        ...(item.pair_title ? { pair_title: item.pair_title } : {}),
        verdict: verdict.verdict,
        signals: verdict.signals ?? [],
      })
    }
    globalThis.localStorage?.setItem(CANDIDATES_KEY, JSON.stringify(rows.slice(-CANDIDATES_CAP)))
  } catch {
    // Best-effort local state.
  }
}

// Expanded repeated groups, like the duplicate view state.
export const feedTriageViewState = atom({ scope: null, ids: new Set() })

const TRIAGE_ENTRY_CAP = 200

// The L2 near-duplicates call and the triage-review call only UPGRADE the published result; each is
// bounded by its own AbortController timeout so a hung sidecar can never keep the local L1+L3
// marks from appearing.
const L2_UPGRADE_TIMEOUT_MS = 8000

// Reason codes that mean "the sidecar is busy / out of budget / not allowed": treated exactly
// like unavailable, and never retried for the same view in this session (no retry storm).
const REVIEW_NO_RETRY_REASON_CODES = new Set(["BUSY", "DAILY_CAP", "HOSTED_NOT_ALLOWED"])
// Scopes (views) that already got a BUSY/DAILY_CAP/HOSTED_NOT_ALLOWED answer this session;
// in memory only.
const reviewNoRetryScopes = new Set()

const boundedAbortController = (timeoutMs) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (typeof timer === "object" && typeof timer.unref === "function") {
    timer.unref() // Node tests: do not hold the event loop open for the timeout
  }
  return { controller, clear: () => clearTimeout(timer) }
}

const stableScopeHash = (entries) => {
  const input = JSON.stringify(
    entries.map((entry) => [entry?.id, entry?.title]).toSorted(([a], [b]) => a - b),
  )
  let hash = 0xcb_f2_9c_e4_84_22_23_25n
  for (const character of input) {
    hash ^= BigInt(character.codePointAt(0))
    hash = BigInt.asUintN(64, hash * 0x00_00_01_00_00_00_01_b3n)
  }
  return hash.toString(16).padStart(16, "0")
}

const runTriageInWorker = (payload, timeoutMs = 4000) =>
  new Promise((resolve, reject) => {
    if (typeof Worker === "undefined") {
      // Node/SSR: run the same pure function on this thread.
      try {
        resolve(triageView(payload.entries, payload))
      } catch (error) {
        reject(error)
      }
      return
    }
    let worker
    try {
      worker = new Worker(new URL("../workers/feed-triage.worker.js", import.meta.url), {
        type: "module",
      })
    } catch (error) {
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      worker.terminate()
      reject(new Error("TIMEOUT"))
    }, timeoutMs)
    worker.addEventListener("message", (event) => {
      const { data } = event
      if (data?.requestId !== payload.requestId) {
        return
      }
      clearTimeout(timer)
      worker.terminate()
      if (data.type === "FEED_TRIAGE_RESULT") {
        resolve({ largeView: data.largeView, groups: data.groups, clickbait: data.clickbait })
      } else {
        reject(new Error(data.error || "worker error"))
      }
    })
    worker.addEventListener("error", (event) => {
      clearTimeout(timer)
      worker.terminate()
      reject(new Error(event?.message || "worker error"))
    })
    worker.postMessage({ type: "RUN_FEED_TRIAGE", ...payload })
  })

let runtimeStarted = false

/**
 * Starts the feed-triage runtime once: watches the current view, publishes the L1+L3 triage
 * immediately, then upgrades with the L2 pairs (bounded, fail-open) and finally with the LLM
 * review (also bounded, never gating anything). The list reads `feedTriageProjectionState`;
 * nothing here marks anything read or persists server state.
 */
export const startFeedTriageRuntime = ({
  getPairs = getNearDuplicates,
  getReview = getTriageReview,
  nearDuplicatesEnabled = () => nearDuplicatesEndpoint() !== null,
  triageReviewEnabled = () => triageReviewEndpoint() !== null,
} = {}) => {
  if (runtimeStarted) {
    return () => {}
  }
  runtimeStarted = true
  let disposed = false
  let sequence = 0
  let abortController = null
  let reviewAbortController = null
  // The scope of the newest refresh: async continuations of an older refresh must not publish.
  let latestScope = null

  const refresh = async () => {
    if (disposed) {
      return
    }
    const content = contentState.get()
    const settings = settingsState.get()
    const data = dataState.get()
    const { entries } = duplicateProjectionState.get()
    // The selected similarity profile is part of the scope: switching profiles on the same list
    // recomputes the L2 pairs and every scoped state instead of keeping stale L2 results.
    const profileId =
      typeof settings.similarityProfile === "string" && settings.similarityProfile
        ? settings.similarityProfile
        : "server-default"
    const windowEntries = entries.slice(0, TRIAGE_ENTRY_CAP)
    const scope = `${data.sessionRevision}:${content.infoFrom}:${content.infoId}:${content.articleListRevision}:${profileId}:${stableScopeHash(windowEntries)}:${Boolean(settings.feedTriage)}`
    if (scope === latestScope) {
      return
    }
    const generation = ++sequence
    latestScope = scope
    const stillCurrent = () => !disposed && generation === sequence

    const clearStates = () => {
      feedTriageResultState.set({ scope, largeView: false, groups: [], clickbait: {} })
      nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
      triageReviewState.set({
        scope,
        available: false,
        reasonCode: null,
        verdicts: [],
        pairById: new Map(),
      })
    }

    if (!settings.feedTriage || !Array.isArray(entries) || entries.length < 2) {
      clearStates()
      return
    }

    const requestId = `feed-triage-${generation}`
    const largeView = isLargeView(windowEntries)

    const runAndPublish = async (pairs, nearDupMinCosine) => {
      let result = null
      try {
        result = await runTriageInWorker({
          requestId,
          entries: windowEntries,
          nearDupPairs: pairs,
          nearDupMinCosine,
          dismissCounts: feedTriageDismissalsState.get(),
          nowMs: Date.now(),
        })
      } catch {
        // Worker failure is fail-open too: keep L1+L3 by running on this thread once.
        try {
          result = triageView(windowEntries, {
            nearDupPairs: pairs,
            nearDupMinCosine,
            dismissCounts: feedTriageDismissalsState.get(),
            nowMs: Date.now(),
          })
        } catch {
          return null
        }
      }
      if (!stillCurrent()) {
        return null
      }
      feedTriageResultState.set({ scope, ...result })
      return result
    }

    // The LLM review of the uncertain band upgrades the published result later and never gates
    // anything: on any failure (or BUSY/DAILY_CAP) the marks stay as they are, silently.
    const maybeReview = async (result, pairs, nearDupMinCosine) => {
      if (!triageReviewEnabled()) {
        return
      }
      if (globalThis.document !== undefined && globalThis.document.visibilityState !== "visible") {
        return
      }
      if (reviewNoRetryScopes.has(scope)) {
        return
      }
      const { items, pairById } = uncertainReviewItems(windowEntries, {
        clickbait: result.clickbait,
        nearDupPairs: pairs,
        nearDupMinCosine,
      })
      if (items.length === 0) {
        if (stillCurrent()) {
          triageReviewState.set({
            scope,
            available: false,
            reasonCode: null,
            verdicts: [],
            pairById: new Map(),
          })
        }
        return
      }
      reviewAbortController?.abort()
      const { controller, clear } = boundedAbortController(L2_UPGRADE_TIMEOUT_MS)
      reviewAbortController = controller
      try {
        const review = await getReview(items, {
          signal: controller.signal,
          auth: authState.get(),
        })
        if (!stillCurrent()) {
          return
        }
        triageReviewState.set({
          scope,
          available: review.available,
          reasonCode: review.reasonCode,
          verdicts: review.verdicts,
          pairById,
        })
        if (!review.available) {
          // BUSY / DAILY_CAP are treated like unavailable, and this view is not asked again this
          // session: no toast, no retry storm.
          if (REVIEW_NO_RETRY_REASON_CODES.has(review.reasonCode)) {
            reviewNoRetryScopes.add(scope)
          }
          return
        }
        if (review.verdicts.length === 0) {
          return
        }
        const merged = applyReviewVerdicts(result, windowEntries, review.verdicts, {
          pairById,
          nearDupPairs: pairs,
          nearDupMinCosine,
          dismissedIds: dismissedClickbaitEntriesState.get(),
          nowMs: Date.now(),
        })
        feedTriageResultState.set({ scope, ...merged })
        if (settings.triageReviewKeepCandidates) {
          keepReviewCandidatesLocally(items, review.verdicts)
        }
      } catch {
        // Endpoint unavailable or call failed: marks unchanged, no error surface.
        if (stillCurrent()) {
          triageReviewState.set({
            scope,
            available: false,
            reasonCode: null,
            verdicts: [],
            pairById: new Map(),
          })
        }
      } finally {
        clear()
      }
    }

    // L1+L3 publish immediately; the L2 pairs only upgrade the result when they arrive.
    const initial = await runAndPublish([], null)
    if (!initial || !stillCurrent()) {
      return
    }

    // L2 (fail-open): flag off, no auth or any error -> empty pairs, the L1+L3 result stays. The
    // selected similarity profile travels with the request, so the sidecar reads
    // near_dup_min_cosine from it. Bounded by its own AbortController timeout: a hung
    // near-duplicates request never keeps the local marks from appearing.
    let pairs = []
    let nearDupMinCosine = null
    if (largeView && nearDuplicatesEnabled()) {
      abortController?.abort()
      const { controller, clear } = boundedAbortController(L2_UPGRADE_TIMEOUT_MS)
      abortController = controller
      try {
        const response = await getPairs(windowEntries, {
          signal: controller.signal,
          auth: authState.get(),
          profile: settings.similarityProfile ?? null,
        })
        if (stillCurrent()) {
          pairs = response.pairs
          nearDupMinCosine = response.nearDupMinCosine ?? null
          nearDupPairsState.set({ requestKey: scope, pairs, nearDupMinCosine })
        }
      } catch {
        pairs = []
        if (!disposed) {
          nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
        }
      } finally {
        clear()
      }
      if (!stillCurrent()) {
        return
      }
      const upgraded = await runAndPublish(pairs, nearDupMinCosine)
      if (!upgraded) {
        return
      }
      void maybeReview(upgraded, pairs, nearDupMinCosine)
    } else {
      nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
      void maybeReview(initial, [], null)
    }
  }

  // This projection already observes content, settings, session and duplicate expansion.
  const unsubscribeProjection = duplicateProjectionState.listen(refresh)
  queueMicrotask(refresh)

  return () => {
    disposed = true
    runtimeStarted = false
    unsubscribeProjection()
    abortController?.abort()
    reviewAbortController?.abort()
  }
}

// View-only projection: repeated groups collapsed under their representative, clickbait entries
// hidden when the user asked for it (reversible), canonical order untouched.
export const feedTriageProjectionState = computed(
  [
    displayedEntriesState,
    feedTriageResultState,
    feedTriageViewState,
    settingsState,
    dismissedClickbaitEntriesState,
    feedTriageDismissalsState,
  ],
  (entries, result, view, settings, dismissed, dismissCounts) => {
    if (!settings.feedTriage || result.scope === null || !result.largeView) {
      return {
        scope: result.scope,
        entries,
        counts: new Map(),
        membersByRep: new Map(),
        clickbaitById: {},
        hiddenClickbait: false,
        ids: new Set(),
      }
    }
    const ids = view.scope === result.scope ? view.ids : new Set()
    const projected = projectRepeatedGroups(entries, result.groups, ids)
    // Local "not clickbait" feedback removes the badge for that entry right away.
    const clickbaitById = {}
    // Reapply a raised local threshold to cached scores without rerunning the worker or LLM.
    for (const entry of entries) {
      const id = Number(entry.id)
      const value = result.clickbait?.[id]
      if (!value) {
        continue
      }
      const count = dismissCounts[entry.feed_id ?? entry.feed?.id] ?? 0
      const threshold = feedClickbaitThreshold(CLICKBAIT_MODEL.threshold, count)
      const belowRaisedThreshold =
        threshold > value.threshold && value.score < threshold && !value.signals?.includes("llm")
      clickbaitById[id] =
        dismissed.has(id) || belowRaisedThreshold
          ? { ...value, threshold, isClickbait: false }
          : value
    }
    const visible = settings.hideClickbait
      ? projected.entries.filter((entry) => !clickbaitById[Number(entry?.id)]?.isClickbait)
      : projected.entries
    return {
      scope: result.scope,
      entries: visible,
      counts: projected.counts,
      membersByRep: projected.membersByRep,
      clickbaitById,
      hiddenClickbait: Boolean(settings.hideClickbait),
      ids,
    }
  },
)

export const toggleRepeatedGroup = (id) => {
  const { scope, ids } = feedTriageViewState.get()
  const current = feedTriageResultState.get()
  const next = new Set(ids)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  feedTriageViewState.set({ scope: scope ?? current.scope, ids: next })
}

export const visibleEntriesState = computed(
  feedTriageProjectionState,
  (projection) => projection.entries,
)

export const activeEntryIndexState = computed(
  [activeContentIdState, visibleEntriesState],
  (activeContentId, filteredEntries) => {
    if (activeContentId === null) {
      return -1
    }
    return filteredEntries.findIndex((entry) => entry.id === activeContentId)
  },
)

export const prevContentState = computed(
  [activeEntryIndexState, visibleEntriesState],
  (activeEntryIndex, filteredEntries) => {
    return filteredEntries[activeEntryIndex - 1]
  },
)

export const nextContentState = computed(
  [activeEntryIndexState, visibleEntriesState],
  (activeEntryIndex, filteredEntries) => {
    return filteredEntries[activeEntryIndex + 1]
  },
)
