import { atom, computed } from "nanostores"

import { authState } from "./authState"
import { contentState, duplicateProjectionState } from "./contentState"
import { dataState } from "./dataState"
import { settingsState } from "./settingsState"

import { getNearDuplicates, nearDuplicatesEndpoint } from "@/utils/feed-triage/api"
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

const stableScopeHash = (entries) => {
  const input = JSON.stringify(
    entries.map((entry) => [entry?.id, entry?.title, entry?.published_at, entry?.url]),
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
 * Starts the feed-triage runtime once: watches the current view, asks the sidecar for L2 pairs
 * (fail-open), runs the triage (worker when available) and publishes the scoped result. The list
 * reads `feedTriageProjectionState`; nothing here marks anything read or persists server state.
 */
export const startFeedTriageRuntime = ({ getPairs = getNearDuplicates } = {}) => {
  if (runtimeStarted) {
    return () => {}
  }
  runtimeStarted = true
  let disposed = false
  let sequence = 0
  let abortController = null

  const refresh = async () => {
    if (disposed) {
      return
    }
    const content = contentState.get()
    const settings = settingsState.get()
    const data = dataState.get()
    const { entries } = duplicateProjectionState.get()
    const scope = `${data.sessionRevision}:${content.infoFrom}:${content.infoId}:${content.articleListRevision}:${stableScopeHash(entries)}`

    if (!settings.feedTriage || !Array.isArray(entries) || entries.length < 2) {
      feedTriageResultState.set({ scope, largeView: false, groups: [], clickbait: {} })
      nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
      triageReviewState.set({
        scope,
        available: false,
        reasonCode: null,
        verdicts: [],
        pairById: new Map(),
      })
      return
    }

    const requestId = `feed-triage-${++sequence}`
    const windowEntries = entries.slice(0, TRIAGE_ENTRY_CAP)
    const largeView = isLargeView(windowEntries)

    // L2 (fail-open): flag off, no auth or any error -> empty pairs, L1+L3 still run. The selected
    // similarity profile travels with the request, so the sidecar reads near_dup_min_cosine from it.
    let pairs = []
    let nearDupMinCosine = null
    if (largeView && nearDuplicatesEndpoint()) {
      abortController?.abort()
      abortController = new AbortController()
      try {
        const response = await getPairs(windowEntries, {
          signal: abortController.signal,
          auth: authState.get(),
          profile: settings.similarityProfile ?? null,
        })
        if (!disposed && feedTriageResultState.get().scope !== scope) {
          pairs = response.pairs
          nearDupMinCosine = response.nearDupMinCosine ?? null
          nearDupPairsState.set({ requestKey: scope, pairs, nearDupMinCosine })
        }
      } catch {
        pairs = []
        if (!disposed) {
          nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
        }
      }
    }

    if (disposed) {
      return
    }

    // The LLM review of the uncertain band runs after the triage is published, only while the
    // view is visible, never blocking render: on any failure the marks stay as they are.
    const maybeReview = async (result) => {
      if (!triageReviewEndpoint()) {
        return
      }
      if (globalThis.document !== undefined && globalThis.document.visibilityState !== "visible") {
        return
      }
      const { items, pairById } = uncertainReviewItems(windowEntries, {
        clickbait: result.clickbait,
        nearDupPairs: pairs,
        nearDupMinCosine,
      })
      if (items.length === 0) {
        if (!disposed && feedTriageResultState.get().scope === scope) {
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
      try {
        const review = await getTriageReview(items, {
          signal: abortController?.signal,
          auth: authState.get(),
        })
        if (disposed || feedTriageResultState.get().scope !== scope) {
          return
        }
        triageReviewState.set({
          scope,
          available: review.available,
          reasonCode: review.reasonCode,
          verdicts: review.verdicts,
          pairById,
        })
        if (!review.available || review.verdicts.length === 0) {
          return
        }
        const merged = applyReviewVerdicts(result, windowEntries, review.verdicts, {
          pairById,
          nearDupPairs: pairs,
          nearDupMinCosine,
          dismissedIds: dismissedClickbaitEntriesState.get(),
        })
        feedTriageResultState.set({ scope, ...merged })
        if (settings.triageReviewKeepCandidates) {
          keepReviewCandidatesLocally(items, review.verdicts)
        }
      } catch {
        // Endpoint unavailable or call failed: marks unchanged, no error surface.
        if (!disposed && feedTriageResultState.get().scope === scope) {
          triageReviewState.set({
            scope,
            available: false,
            reasonCode: null,
            verdicts: [],
            pairById: new Map(),
          })
        }
      }
    }

    try {
      const result = await runTriageInWorker({
        requestId,
        entries: windowEntries,
        nearDupPairs: pairs,
        nearDupMinCosine,
        dismissCounts: feedTriageDismissalsState.get(),
        nowMs: Date.now(),
      })
      if (!disposed && feedTriageResultState.get().scope !== scope) {
        feedTriageResultState.set({ scope, ...result })
        void maybeReview(result)
      }
    } catch {
      // Worker failure is fail-open too: keep L1+L3 by running on this thread once.
      try {
        const result = triageView(windowEntries, {
          nearDupPairs: pairs,
          nearDupMinCosine,
          dismissCounts: feedTriageDismissalsState.get(),
          nowMs: Date.now(),
        })
        if (!disposed && feedTriageResultState.get().scope !== scope) {
          feedTriageResultState.set({ scope, ...result })
          void maybeReview(result)
        }
      } catch {
        // Never break the list.
      }
    }
  }

  const unsubscribeContent = contentState.listen(refresh)
  const unsubscribeSettings = settingsState.listen(refresh)
  const unsubscribeDismissals = feedTriageDismissalsState.listen(refresh)
  queueMicrotask(refresh)

  return () => {
    disposed = true
    runtimeStarted = false
    unsubscribeContent()
    unsubscribeSettings()
    unsubscribeDismissals()
    abortController?.abort()
  }
}

// View-only projection: repeated groups collapsed under their representative, clickbait entries
// hidden when the user asked for it (reversible), canonical order untouched.
export const feedTriageProjectionState = computed(
  [
    duplicateProjectionState,
    feedTriageResultState,
    feedTriageViewState,
    settingsState,
    dismissedClickbaitEntriesState,
  ],
  (projection, result, view, settings, dismissed) => {
    const entries = projection?.entries ?? []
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
    for (const [id, value] of Object.entries(result.clickbait ?? {})) {
      clickbaitById[id] = dismissed.has(Number(id)) ? { ...value, isClickbait: false } : value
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
