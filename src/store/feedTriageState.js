import { atom, computed } from "nanostores"

import { authState } from "./authState"
import {
  activeContentIdState,
  contentState,
  displayedEntriesState,
  duplicateProjectionState,
} from "./contentState"
import { dataState } from "./dataState"
import { asideItemsState, isAsideOpenState } from "./notNewsState"
import { settingsState } from "./settingsState"

import { getNearDuplicates, nearDuplicatesEndpoint } from "@/utils/feed-triage/api"
import { getTriageReview, triageReviewEndpoint } from "@/utils/feed-triage/review"
import {
  applyReviewVerdicts,
  isLargeView,
  keepListed,
  projectRepeatedGroups,
  triageView,
  uncertainReviewItems,
} from "@/utils/feed-triage/triage"

// The L2 answer of the last triage run (fail-open: empty when the flag is off or the server is
// down). `nearDupMinCosine` is the cosine floor the active similarity profile used, echoed by the
// sidecar; null when the sidecar does not send it (older deployment -> the frozen constant).
export const nearDupPairsState = atom({ requestKey: null, pairs: [], nearDupMinCosine: null })

// The last triage result, scoped to the view that produced it.
export const feedTriageResultState = atom({
  scope: null,
  largeView: false,
  groups: [],
})

// The last LLM review (POST /v1/triage-review), scoped to the view that produced it. Fail-open:
// when the endpoint is unavailable or fails, verdicts are empty and the groups stay unchanged.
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

const TRIAGE_ENTRY_CAP = 200

// The L2 near-duplicates call and the triage-review call only UPGRADE the published result; each is
// bounded by its own AbortController timeout so a hung sidecar can never keep the local L1
// groups from appearing.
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
        resolve({ largeView: data.largeView, groups: data.groups })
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

// The server sends only the closest pairs of a list, so its word on a longer one adds to what it
// said before, and does not replace it.
const joinPairs = (pairs, before) => {
  const byKey = new Map(
    [...pairs, ...before].map((pair) => [
      [pair.entryAId, pair.entryBId].toSorted((a, b) => a - b).join(":"),
      pair,
    ]),
  )
  return [...byKey.values()]
}

const NOTHING_KNOWN = {
  view: null,
  pairs: [],
  nearDupMinCosine: null,
  verdicts: [],
  pairById: new Map(),
}

/**
 * Starts the feed-triage runtime once: watches the current view, publishes the L1 triage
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
  // What the server and the review have said so far about the stories of this view. A refresh starts
  // from it: when more stories load, those already folded must not come back until it answers again.
  let known = NOTHING_KNOWN
  // The stories of the last published result, and the list they were in.
  let last = { list: null, entries: [] }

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
      feedTriageResultState.set({ scope, largeView: false, groups: [] })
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
    const view = `${data.sessionRevision}:${content.infoFrom}:${content.infoId}:${profileId}`
    if (known.view !== view) {
      known = { ...NOTHING_KNOWN, view }
    }
    const list = `${view}:${content.articleListRevision}`

    const publish = (result) => {
      const { nearDupMinCosine, pairById, pairs, verdicts } = known
      const reviewed = applyReviewVerdicts(result, windowEntries, verdicts, {
        pairById,
        nearDupPairs: pairs,
        nearDupMinCosine,
        nowMs: Date.now(),
      })
      const { entries: before } = projectRepeatedGroups(
        last.list === list ? last.entries : [],
        feedTriageResultState.get().groups,
      )
      last = { list, entries: windowEntries }
      const listed = new Set(before.map(({ id }) => Number(id)))
      const groups = keepListed(reviewed.groups, listed)
      feedTriageResultState.set({ scope, ...reviewed, groups })
    }

    const runAndPublish = async () => {
      const { nearDupMinCosine, pairs } = known
      let result = null
      try {
        result = await runTriageInWorker({
          requestId,
          entries: windowEntries,
          nearDupPairs: pairs,
          nearDupMinCosine,
          nowMs: Date.now(),
        })
      } catch {
        // Worker failure is fail-open too: keep L1 by running on this thread once.
        try {
          result = triageView(windowEntries, {
            nearDupPairs: pairs,
            nearDupMinCosine,
            nowMs: Date.now(),
          })
        } catch {
          return null
        }
      }
      if (!stillCurrent()) {
        return null
      }
      publish(result)
      return result
    }

    // The LLM review of the uncertain band upgrades the published result later and never gates
    // anything: on any failure (or BUSY/DAILY_CAP) the groups stay as they are, silently.
    const maybeReview = async (result) => {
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
        nearDupPairs: known.pairs,
        nearDupMinCosine: known.nearDupMinCosine,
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
        const answered = new Set(review.verdicts.map(({ id }) => id))
        known = {
          ...known,
          verdicts: [...known.verdicts.filter(({ id }) => !answered.has(id)), ...review.verdicts],
          pairById: new Map([...known.pairById, ...pairById]),
        }
        publish(result)
        if (settings.triageReviewKeepCandidates) {
          keepReviewCandidatesLocally(items, review.verdicts)
        }
      } catch {
        // Endpoint unavailable or call failed: groups unchanged, no error surface.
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

    // L1 publishes immediately; the L2 pairs only upgrade the result when they arrive.
    const initial = await runAndPublish()
    if (!initial || !stillCurrent()) {
      return
    }

    // L2 (fail-open): flag off, no auth or any error -> no new pairs, the L1 result stays. The
    // selected similarity profile travels with the request, so the sidecar reads
    // near_dup_min_cosine from it. Bounded by its own AbortController timeout: a hung
    // near-duplicates request never keeps the local groups from appearing.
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
          const pairs = joinPairs(response.pairs, known.pairs)
          const nearDupMinCosine = response.nearDupMinCosine ?? null
          known = { ...known, pairs, nearDupMinCosine }
          nearDupPairsState.set({ requestKey: scope, pairs, nearDupMinCosine })
        }
      } catch {
        if (!disposed) {
          nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
        }
      } finally {
        clear()
      }
      if (!stillCurrent()) {
        return
      }
      const upgraded = await runAndPublish()
      if (!upgraded) {
        return
      }
      void maybeReview(upgraded)
    } else {
      nearDupPairsState.set({ requestKey: scope, pairs: [], nearDupMinCosine: null })
      void maybeReview(initial)
    }
  }

  // This projection already observes content, settings and session.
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

/** @type {Set<number>} */
const NO_IDS = new Set()

// View-only projection: repeated groups collapsed under their representative, canonical order
// untouched.
export const feedTriageProjectionState = computed(
  [displayedEntriesState, feedTriageResultState, settingsState],
  (entries, result, settings) => {
    const triageOn = Boolean(settings.feedTriage) && result.scope !== null && result.largeView
    const projected = triageOn ? projectRepeatedGroups(entries, result.groups) : null
    return {
      scope: result.scope,
      entries: projected ? projected.entries : entries,
      hiddenIds: projected ? projected.hiddenIds : NO_IDS,
      membersByRep: projected ? projected.membersByRep : new Map(),
    }
  },
)

// Every story on the screen, in order: the list, then what the open row at its end holds.
export const visibleEntriesState = computed(
  [feedTriageProjectionState, asideItemsState, isAsideOpenState],
  ({ entries }, asideItems, isAsideOpen) =>
    isAsideOpen ? [...entries, ...asideItems.map(({ entry }) => entry)] : entries,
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
