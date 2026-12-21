/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
// Phase 2b: the story ranker's title-embedding affinity reinforces the phase-1 affinity —
// affinity = max(phase-1 affinity, server affinity), so the server can only raise it. Same
// endpoint family and build flag as phase 2a (storyCandidateRankingEndpoint /
// VITE_STORY_CANDIDATE_RANKING; endpoint null means phase 1 only and no request is ever made).
// The request carries titles only: {candidates: [{id, title}], history: [{id, title}]}. Every
// failure (timeout, network, 4xx/5xx, invalid response) is silent: the phase-1 values are used.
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
// Per-session cache: the same candidate-id + history-id set is not refreshed sooner than 10 minutes.
const SERVER_AFFINITY_CACHE_TTL_MS = 600_000
// The request caps (the server rejects anything larger with 400 + reason_code).
export const SERVER_AFFINITY_CANDIDATE_CAP = 200
export const SERVER_AFFINITY_HISTORY_CAP = 100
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

// Candidates = the entries being scored, deduped by id, newest first, capped at 200. Only
// {id, title} are sent — the titles-only privacy contract.
export const buildAffinityCandidates = (entries, now = Date.now()) => {
  const byId = new Map()
  for (const entry of entries ?? []) {
    const id = positiveId(entry?.id)
    const title = titleOf(entry)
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

// Read-to-end records carry no entry id, so each gets a stable synthetic negative id (candidate
// ids are positive integers): the server's same-id exclusion can then only ever match a starred
// row, and the cache key stays stable across sessions for the same title.
const syntheticReadId = (title) => {
  let hash = 0x81_1c_9d_c5
  for (const character of title) {
    hash ^= character.codePointAt(0)
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0
  }
  return -(hash || 1)
}

// History = starred titles (always) ∪ read-to-end titles (the caller passes readRecords only while
// "learn from reading" is on — the exact phase-1 consent check), last 30 days, newest first,
// capped at 100. `starred` rows are {id, title, at}; `readRecords` are the stored {title, at}.
export const buildAffinityHistory = ({ starred = [], readRecords = [] } = {}, now = Date.now()) => {
  const rows = []
  const seen = new Set()
  const push = (id, title, at) => {
    if (seen.has(id)) {
      return
    }
    seen.add(id)
    rows.push({ id, title, at })
  }
  for (const row of starred) {
    const id = positiveId(row?.id)
    const title = titleOf(row)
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
    const title = titleOf(record)
    const at = Number(record?.at)
    if (!title || !Number.isFinite(at) || at < now - SERVER_AFFINITY_WINDOW_MS || at > now) {
      continue
    }
    push(syntheticReadId(title), title, at)
  }
  return rows
    .toSorted((a, b) => b.at - a.at || a.id - b.id)
    .slice(0, SERVER_AFFINITY_HISTORY_CAP)
    .map(({ id, title }) => ({ id, title }))
}

// The cache key is built from exactly the ids that are sent: the sorted candidate ids plus the
// sorted history ids.
export const serverAffinityKey = (candidates, history) =>
  `${(candidates ?? [])
    .map((c) => c.id)
    .toSorted((a, b) => a - b)
    .join(",")}|${(history ?? [])
    .map((h) => h.id)
    .toSorted((a, b) => a - b)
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
// history-id set; the same window is not refreshed sooner than SERVER_AFFINITY_CACHE_TTL_MS (a
// failed window counts too, so a failure is never retried within the TTL); the 1500 ms deadline
// is an AbortController. Expired cache entries are pruned on each refresh. While a request is in
// flight, the latest distinct pending window is remembered and gets at most one follow-up request
// once the in-flight one settles (if it is still not cached). Empty history never sends a request.
export const createServerAffinityStore = ({
  getAffinity = defaultGetAffinity,
  endpoint = affinityEndpoint,
  auth = null,
  now = () => Date.now(),
  timers = globalThis,
  timeoutMs = SERVER_AFFINITY_TIMEOUT_MS,
  cacheTtlMs = SERVER_AFFINITY_CACHE_TTL_MS,
} = {}) => {
  const cache = new Map() // key -> { at, scores } (scores null = failed window)
  let inFlight = null // { key, promise }
  let queued = null // { key, candidates, history }: the latest distinct window seen while in flight
  const authValue = () => (typeof auth === "function" ? auth() : auth)
  const enabled = () => endpoint() !== null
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
  const start = (key, candidates, history) => {
    const controller = new AbortController()
    const timer = timers.setTimeout(() => controller.abort(), timeoutMs)
    if (typeof timer === "object" && typeof timer.unref === "function") {
      timer.unref() // Node tests with real timers: do not hold the event loop open for the deadline
    }
    const promise = (async () => {
      try {
        const response = await getAffinity(
          { candidates, history },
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
        cache.set(key, { at: now(), scores: response })
        return response
      } catch {
        cache.set(key, { at: now(), scores: null })
        return null
      } finally {
        timers.clearTimeout(timer)
        if (inFlight?.promise === promise) {
          inFlight = null
          const next = queued
          queued = null
          if (next && next.key !== key && !fresh(next.key)) {
            // At most one follow-up request, for the latest distinct pending window.
            void start(next.key, next.candidates, next.history)
          }
        }
      }
    })()
    inFlight = { key, promise }
    return promise
  }
  const refresh = async (candidates, history) => {
    if (!enabled()) {
      return null
    }
    if (!candidates?.length || !history?.length) {
      // Empty history (or no candidates): no request, phase-1 values.
      return null
    }
    prune()
    const key = serverAffinityKey(candidates, history)
    if (fresh(key)) {
      // A cached window (or a cached failure) inside the TTL is never re-requested.
      return cache.get(key).scores
    }
    if (inFlight) {
      if (key !== inFlight.key) {
        queued = { key, candidates, history }
      }
      return inFlight.promise.then(() => read(key))
    }
    return start(key, candidates, history)
  }
  return { enabled, read, refresh, cacheSize: () => cache.size }
}
