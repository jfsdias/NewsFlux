/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
// Phase 2b: the story ranker's title-embedding affinity reinforces the phase-1 affinity —
// affinity = max(phase-1 affinity, server affinity), so the server can only raise it. Same
// endpoint family and build flag as phase 2a (storyCandidateRankingEndpoint /
// VITE_STORY_CANDIDATE_RANKING; endpoint null means phase 1 only and no request is ever made).
// The request carries titles only: {candidates: [{id, title}], history: [{id?, title}]} — a history
// row carries an `id` only when it is a real Miniflux entry id (starred entries); read-to-end titles
// have no entry id and are sent without one. Every failure (timeout, network, 4xx/5xx, invalid
// response) is silent: the phase-1 values are used.
import { normalizeTitleKey } from "../feed-triage/normalize.js"
import { storyCandidateRankingEndpoint } from "../story-candidate-api.js"

import { PROMINENCE_AFFINITY_FULL_COSINE, PROMINENCE_AFFINITY_MIN_COSINE } from "./score.js"

export const AFFINITY_ENDPOINT = "/api/story-candidates/v1/affinity"

// The affinity endpoint when this build enables story candidate ranking, else null (same flag as
// /v1/rank and the near-duplicates route, read through storyCandidateRankingEndpoint so the
// release governance bundle check still finds exactly one flag ternary in the minified bundle).
export const affinityEndpoint = (configured, endpoint = AFFINITY_ENDPOINT) =>
  storyCandidateRankingEndpoint(configured, endpoint)

// The response deadline: 1500 ms via AbortController, no retries.
const SERVER_AFFINITY_TIMEOUT_MS = 1500
// Per-session cache: the same sent candidate-id + history-key set is not refreshed sooner than 10 min.
const SERVER_AFFINITY_CACHE_TTL_MS = 600_000
// The request caps (the server rejects anything larger with 400 + reason_code).
export const SERVER_AFFINITY_CANDIDATE_CAP = 200
export const SERVER_AFFINITY_HISTORY_CAP = 100
// The server's title limit, in code points. Titles are truncated to it before the payload AND the
// cache key are built, so a long title can never make the server reject the whole batch.
export const SERVER_AFFINITY_TITLE_MAX_CHARS = 300
// The history window: starred and read-to-end titles of the last 30 days.
const SERVER_AFFINITY_WINDOW_MS = 30 * 86_400_000

// Marks prominence's affinity calls so e2e can tell them apart from other story-candidates calls
// (a static header: the payload contract is unchanged). The e2e stand-ins (mock-miniflux.js,
// start-app-server.js) hardcode the same string.
const PROMINENCE_AFFINITY_MARKER_HEADER = "x-newsflux-prominence-affinity"
const markProminenceAffinity = (fetchImpl) => (url, init) =>
  fetchImpl(url, {
    ...init,
    headers: { ...init?.headers, [PROMINENCE_AFFINITY_MARKER_HEADER]: "1" },
  })

// Same sidecar auth as the rank call: the caller's Miniflux API key.
const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Server affinity requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

const normalizeScoreRow = (row) => {
  const id = Number(row?.id)
  const maxCosine = Number(row?.max_cosine)
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !Number.isFinite(maxCosine) ||
    Math.abs(maxCosine) > 1 + 1e-6
  ) {
    return null
  }
  return { id, maxCosine: Math.max(-1, Math.min(1, maxCosine)) }
}

// The response is {scores: [{id, max_cosine}]}; anything else is invalid and falls back silently.
export const normalizeAffinityResponse = (response) => {
  if (!Array.isArray(response?.scores) || response?.persistent_state !== false) {
    throw new TypeError("Invalid affinity response")
  }
  const scores = new Map()
  for (const row of response.scores) {
    const normalized = normalizeScoreRow(row)
    if (normalized === null || scores.has(normalized.id)) {
      throw new TypeError("Invalid affinity score row")
    }
    scores.set(normalized.id, normalized.maxCosine)
  }
  return scores // Map id -> max_cosine
}

const getServerAffinity = async (
  { candidates, history },
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Server affinity requires fetch")
  }
  const headers = { "content-type": "application/json", ...authHeaders(auth) }
  // A real Origin header is required by the service (see story-candidate-api.js), so the
  // referrer policy is relaxed here too.
  const response = await fetchImpl(AFFINITY_ENDPOINT, {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "strict-origin",
    headers,
    body: JSON.stringify({ candidates, history }),
    signal,
  })
  if (!response?.ok) {
    throw new Error(`Server affinity failed with HTTP ${response?.status ?? "unknown"}`)
  }
  return normalizeAffinityResponse(await response.json())
}

export const defaultGetAffinity = ({ candidates, history }, options = {}) =>
  getServerAffinity(
    { candidates, history },
    {
      ...options,
      fetchImpl: markProminenceAffinity(options.fetchImpl ?? globalThis.fetch),
    },
  )

const positiveId = (value) => {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
}
const titleOf = (row) => (typeof row?.title === "string" ? row.title.trim() : "")
// Truncate by code points ([...title] iterates code points, not UTF-16 units), matching the
// server's Python len(title) check exactly.
export const truncateTitle = (title) =>
  [...title].slice(0, SERVER_AFFINITY_TITLE_MAX_CHARS).join("")

// Candidates = the entries being scored, deduped by id, newest first, capped at 200. Only
// {id, title} are sent — the titles-only privacy contract. `id` is always present here (a real
// entry id is required for candidates).
export const buildAffinityCandidates = (entries, now = Date.now()) => {
  const byId = new Map()
  for (const entry of entries ?? []) {
    const id = positiveId(entry?.id)
    const title = truncateTitle(titleOf(entry))
    if (id === null || !title || byId.has(id)) {
      continue
    }
    const time = Date.parse(entry?.published_at)
    byId.set(id, { id, title, time: Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY })
  }
  return [...byId.values()]
    .toSorted((a, b) => b.time - a.time || a.id - b.id)
    .slice(0, SERVER_AFFINITY_CANDIDATE_CAP)
    .map(({ id, title }) => ({ id, title }))
}

// The dedupe key of a history row: the entry id when the row has one, else the normalized title
// (read-to-end records carry no entry id).
const historyDedupeKey = (id, title) =>
  id === undefined ? `t:${normalizeTitleKey(title) || title.toLowerCase()}` : `id:${id}`

// History = starred titles (always) ∪ read-to-end titles (the caller passes readRecords only while
// "learn from reading" is on — the exact phase-1 consent check), last 30 days, newest first,
// capped at 100. `starred` rows are {id, title, at} and keep their real entry id; `readRecords` are
// the stored {title, at} and are sent WITHOUT an id (they have none). Dedupe: by entry id when
// present, else by normalized title.
export const buildAffinityHistory = ({ starred = [], readRecords = [] } = {}, now = Date.now()) => {
  const rows = []
  const seen = new Set()
  const push = (id, title, at) => {
    const key = historyDedupeKey(id, title)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    rows.push(id === undefined ? { title, at } : { id, title, at })
  }
  for (const row of starred) {
    const id = positiveId(row?.id)
    const title = truncateTitle(titleOf(row))
    const at = Number(row?.at ?? row?.time)
    if (
      id === null ||
      !title ||
      !Number.isFinite(at) ||
      at < now - SERVER_AFFINITY_WINDOW_MS ||
      at > now
    ) {
      continue
    }
    push(id, title, at)
  }
  for (const record of readRecords) {
    const title = truncateTitle(titleOf(record))
    const at = Number(record?.at)
    if (!title || !Number.isFinite(at) || at < now - SERVER_AFFINITY_WINDOW_MS || at > now) {
      continue
    }
    push(undefined, title, at)
  }
  return rows
    .toSorted((a, b) => b.at - a.at || String(a.id ?? "").localeCompare(String(b.id ?? "")))
    .slice(0, SERVER_AFFINITY_HISTORY_CAP)
    .map(({ id, title }) => (id === undefined ? { title } : { id, title }))
}

// The cache key is built from exactly what is sent: the sorted candidate ids plus the sorted
// history keys (entry ids where present, `t:<normalized title>` for id-less rows).
export const serverAffinityKey = (candidates, history) =>
  `${(candidates ?? [])
    .map((c) => c.id)
    .toSorted((a, b) => a - b)
    .join(",")}|${(history ?? [])
    .map((h) =>
      h.id === undefined
        ? `t:${normalizeTitleKey(h.title) || String(h.title).toLowerCase()}`
        : String(h.id),
    )
    .toSorted()
    .join(",")}`

const clamp01 = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)

// serverAffinity = clamp((max_cosine − MIN) / (FULL − MIN), 0, 1): cosine 0.55 is no affinity,
// 0.80 is full affinity.
export const serverAffinityFromCosine = (maxCosine) =>
  clamp01(
    (Number(maxCosine) - PROMINENCE_AFFINITY_MIN_COSINE) /
      (PROMINENCE_AFFINITY_FULL_COSINE - PROMINENCE_AFFINITY_MIN_COSINE),
  )

// The per-candidate server affinity values of one response: Map entry id -> serverAffinity.
export const serverAffinityById = (scores) => {
  const byId = new Map()
  for (const [id, maxCosine] of scores ?? []) {
    byId.set(id, serverAffinityFromCosine(maxCosine))
  }
  return byId
}

// At most one request in flight; per-session cache keyed by the sorted sent candidate-id +
// history-key set; the same window is not refreshed sooner than SERVER_AFFINITY_CACHE_TTL_MS (a
// failed window counts too, so a failure is never retried within the TTL); the 1500 ms deadline
// is an AbortController. Expired cache entries are pruned on each refresh. While a request is in
// flight, the latest distinct pending window is remembered and gets at most one follow-up request
// once the in-flight one settles. Empty history never sends a request and clears the queue.
//
// Consent is re-read immediately before EVERY send (including the queued follow-up) and the
// history is rebuilt at that moment: `history` may be an array (a snapshot) or a function returning
// the current rows. On consent off, cached windows whose history contained read-to-end titles
// (id-less rows) are dropped, and the queued work is rebuilt without them — or dropped entirely if
// the rebuilt history is empty.
// `history` may be a snapshot array or a provider function re-resolved at every send; `getConsent`
// may be a function or a boolean and is re-read immediately before every send too.
const resolveHistory = (history) => {
  const rows = typeof history === "function" ? history() : history
  return Array.isArray(rows) ? rows : []
}
const readConsent = (getConsent) =>
  (typeof getConsent === "function" ? getConsent() : getConsent) !== false
const hasReadTitles = (rows) => rows.some((row) => row.id === undefined || row.id === null)

// At most one request in flight; per-session cache keyed by the sorted sent candidate-id +
// history-key set; the same window is not refreshed sooner than SERVER_AFFINITY_CACHE_TTL_MS (a
// failed window counts too, so a failure is never retried within the TTL); the 1500 ms deadline
// is an AbortController. Expired cache entries are pruned on each refresh. While a request is in
// flight, the latest distinct pending window is remembered and gets at most one follow-up request
// once the in-flight one settles. Empty history never sends a request and clears the queue.
//
// Consent is re-read immediately before EVERY send (including the queued follow-up) and the
// history is rebuilt at that moment: `refresh(candidates, history, getConsent)` accepts a provider
// for the history and the consent. On consent off, cached windows whose history contained
// read-to-end titles (id-less rows) are dropped, and the queued work is rebuilt without them — or
// dropped entirely if the rebuilt history is empty.
export const createServerAffinityStore = ({
  getAffinity = defaultGetAffinity,
  endpoint = affinityEndpoint,
  auth = null,
  getConsent: defaultGetConsent = () => true,
  now = () => Date.now(),
  timers = globalThis,
  timeoutMs = SERVER_AFFINITY_TIMEOUT_MS,
  cacheTtlMs = SERVER_AFFINITY_CACHE_TTL_MS,
} = {}) => {
  const cache = new Map() // key -> { at, scores, readTitles } (scores null = failed window)
  let inFlight = null // { promise }
  let queued = null // { candidates, history, getConsent }: the latest pending window while in flight
  const authValue = () => (typeof auth === "function" ? auth() : auth)
  const enabled = () => endpoint() !== null
  // Consent off: cached windows whose history contained read-to-end titles are dropped.
  const sweepReadWindows = () => {
    for (const [key, hit] of cache) {
      if (hit.readTitles) {
        cache.delete(key)
      }
    }
  }
  const fresh = (key) => {
    const hit = cache.get(key)
    return Boolean(hit) && now() - hit.at < cacheTtlMs
  }
  const read = (key) => {
    const hit = cache.get(key)
    return hit && now() - hit.at < cacheTtlMs ? hit.scores : null
  }
  const prune = () => {
    for (const [key, hit] of cache) {
      if (now() - hit.at >= cacheTtlMs) {
        cache.delete(key)
      }
    }
  }
  const start = (candidates, history, getConsent) => {
    // Re-read consent and rebuild the history immediately before the send.
    if (!readConsent(getConsent)) {
      sweepReadWindows()
    }
    const rows = resolveHistory(history)
    if (!candidates?.length || rows.length === 0) {
      // Empty history (or no candidates): no request, and any queued window is dropped too.
      queued = null
      return Promise.resolve(null)
    }
    const key = serverAffinityKey(candidates, rows)
    if (fresh(key)) {
      return Promise.resolve(cache.get(key).scores)
    }
    const controller = new AbortController()
    const timer = timers.setTimeout(() => controller.abort(), timeoutMs)
    if (typeof timer === "object" && typeof timer.unref === "function") {
      timer.unref() // Node tests with real timers: do not hold the event loop open for the deadline
    }
    const promise = (async () => {
      try {
        const response = await getAffinity(
          { candidates, history: rows },
          {
            signal: controller.signal,
            auth: authValue(),
          },
        )
        if (controller.signal.aborted) {
          // A response that only arrives after the deadline is a timeout, even if the fetch
          // implementation ignores the abort signal.
          throw new Error("Server affinity deadline exceeded")
        }
        if (!(response instanceof Map)) {
          // The get function normalizes; a non-Map answer is an invalid response.
          throw new TypeError("Invalid affinity response")
        }
        cache.set(key, { at: now(), scores: response, readTitles: hasReadTitles(rows) })
        return response
      } catch {
        cache.set(key, { at: now(), scores: null, readTitles: hasReadTitles(rows) })
        return null
      } finally {
        timers.clearTimeout(timer)
        if (inFlight?.promise === promise) {
          inFlight = null
          const next = queued
          queued = null
          if (next) {
            // At most one follow-up request; it re-resolves consent + history at its own send moment.
            void start(next.candidates, next.history, next.getConsent)
          }
        }
      }
    })()
    inFlight = { promise }
    return promise
  }
  const refresh = async (candidates, history, getConsent = defaultGetConsent) => {
    if (!enabled()) {
      return null
    }
    if (!readConsent(getConsent)) {
      sweepReadWindows()
    }
    const rows = resolveHistory(history)
    if (!candidates?.length || rows.length === 0) {
      // Empty history (or no candidates): no request, phase-1 values, and the queue is cleared.
      queued = null
      return null
    }
    prune()
    const key = serverAffinityKey(candidates, rows)
    if (fresh(key)) {
      // A cached window (or a cached failure) inside the TTL is never re-requested.
      return cache.get(key).scores
    }
    if (inFlight) {
      queued = { candidates, history, getConsent }
      return inFlight.promise.then(() => {
        // Re-resolve after the in-flight request settles: consent may have changed meanwhile.
        if (!readConsent(getConsent)) {
          sweepReadWindows()
        }
        const settled = resolveHistory(history)
        if (settled.length === 0) {
          return null
        }
        const settledKey = serverAffinityKey(candidates, settled)
        return fresh(settledKey) ? cache.get(settledKey).scores : null
      })
    }
    return start(candidates, history, getConsent)
  }
  return { enabled, read, refresh, cacheSize: () => cache.size }
}
