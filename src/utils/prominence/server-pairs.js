/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
// Phase 2a: the story ranker's cross-feed title-embedding pairs reinforce the phase-1 coverage and
// readElsewhere. Same endpoint and build flag as feed triage's L2 (getNearDuplicates /
// nearDuplicatesEndpoint, VITE_STORY_CANDIDATE_RANKING); endpoint null means phase 1 only and no
// request is ever made. Every failure (timeout, network, 4xx/5xx, invalid response) is silent:
// the phase-1 values are used, exactly as when the window is missing.
import { getNearDuplicates, nearDuplicatesEndpoint } from "../feed-triage/api.js"
import { stripEditorialAffixes } from "../feed-triage/normalize.js"
import { STORY_CANDIDATE_ENTRY_LIMIT } from "../story-candidate-request.js"
import { headlineConflict, headlineSignature } from "../story-headline-match.js"

import { PROMINENCE_SERVER_MIN_COSINE } from "./score.js"
import { matchedCrossFeedEntries } from "./title-match.js"

// The response deadline: 1500 ms via AbortController, no retries.
const SERVER_PAIRS_TIMEOUT_MS = 1500
// Per-session cache: the same record-id set is not refreshed sooner than 10 minutes.
const SERVER_PAIRS_CACHE_TTL_MS = 600_000
// Records = the phase-1 cross-feed window ∪ the entries being scored, deduped by id, 72 h, newest
// first, capped at the story-candidate request builder's own limit, so the cache key is built from
// exactly the ids that are sent (the builder would drop anything beyond it anyway).
export const SERVER_PAIRS_RECORD_CAP = STORY_CANDIDATE_ENTRY_LIMIT
const SERVER_PAIRS_WINDOW_MS = 72 * 3_600_000

// Marks prominence's near-duplicates calls so e2e can tell them apart from feed triage's L2 calls on
// the same endpoint (a static header: the payload contract is unchanged). The e2e stand-ins
// (mock-miniflux.js, start-app-server.js) hardcode the same string.
const PROMINENCE_PAIRS_MARKER_HEADER = "x-newsflux-prominence-pairs"
const markProminencePairs = (fetchImpl) => (url, init) =>
  fetchImpl(url, {
    ...init,
    headers: { ...init?.headers, [PROMINENCE_PAIRS_MARKER_HEADER]: "1" },
  })
const defaultGetPairs = (records, options = {}) =>
  getNearDuplicates(records, {
    ...options,
    fetchImpl: markProminencePairs(options.fetchImpl ?? globalThis.fetch),
  })

const timeOf = (entry) => Date.parse(entry?.published_at)

// The request records. `feed: { id }` is the shape the shared story-candidate request builder reads;
// it sends only id, feed_id, published_at, title (the existing privacy contract). `status` stays
// local and only feeds readElsewhere.
export const buildServerPairRecords = (windowRows, entries, now = Date.now()) => {
  const byId = new Map()
  for (const row of [...(windowRows ?? []), ...(entries ?? [])]) {
    const id = Number(row?.id)
    if (!Number.isSafeInteger(id) || id <= 0 || byId.has(id)) {
      continue
    }
    const time = timeOf(row)
    if (!Number.isFinite(time) || time < now - SERVER_PAIRS_WINDOW_MS || time > now) {
      continue
    }
    const feedId = Number(row?.feed_id ?? row?.feed?.id)
    const title = typeof row?.title === "string" ? row.title.trim() : ""
    if (!Number.isSafeInteger(feedId) || feedId <= 0 || !title) {
      continue
    }
    byId.set(id, {
      id,
      feed_id: feedId,
      feed: { id: feedId },
      published_at: row.published_at,
      title,
      status: row?.status,
    })
  }
  return [...byId.values()]
    .toSorted((a, b) => timeOf(b) - timeOf(a) || a.id - b.id)
    .slice(0, SERVER_PAIRS_RECORD_CAP)
}

export const serverPairKey = (records) =>
  records
    .map((record) => record.id)
    .toSorted((a, b) => a - b)
    .join(",")

const signatureCacheOf = (recordsById) => {
  const cache = new Map()
  return (id) => {
    if (!cache.has(id)) {
      const record = recordsById.get(id)
      cache.set(id, record ? headlineSignature(stripEditorialAffixes(record.title)) : null)
    }
    return cache.get(id)
  }
}

// Pair filter: keep a pair only if the feed ids differ, cosine >= PROMINENCE_SERVER_MIN_COSINE and
// the existing headline-conflict vetoes (the same headlineConflict the feed-triage duplicate
// decision uses) do not fire for the two titles. DIRECT neighbours only — no transitive closure.
export const filterServerPairs = (pairs, recordsById) => {
  const adjacency = new Map()
  const signatureOf = signatureCacheOf(recordsById)
  const link = (a, b) => {
    if (!adjacency.has(a)) {
      adjacency.set(a, new Set())
    }
    adjacency.get(a).add(b)
  }
  for (const pair of pairs ?? []) {
    const a = Number(pair?.entryAId)
    const b = Number(pair?.entryBId)
    const cosine = Number(pair?.cosine)
    const recordA = recordsById.get(a)
    const recordB = recordsById.get(b)
    if (!recordA || !recordB || a === b) {
      continue
    }
    if (String(recordA.feed_id) === String(recordB.feed_id)) {
      continue
    }
    if (!(cosine >= PROMINENCE_SERVER_MIN_COSINE)) {
      continue
    }
    const signatureA = signatureOf(a)
    const signatureB = signatureOf(b)
    if (!signatureA || !signatureB || headlineConflict(signatureA, signatureB)) {
      continue
    }
    link(a, b)
    link(b, a)
  }
  return adjacency
}

// The union merge: neighbours(x) = phase-1 matched entries ∪ server-pair partners.
// otherSources(x) = distinct feed ids among the neighbours, excluding x's feed; readElsewhere = 1
// when any neighbour is read. The union can only raise coverage, never lower it. Returns null when
// neither source exists, exactly like a missing phase-1 window.
export const mergedCrossFeedFacts = (entry, index, serverPairs) => {
  if (!index && !serverPairs) {
    return null
  }
  const feeds = new Set()
  let readElsewhere = false
  if (index) {
    for (const neighbour of matchedCrossFeedEntries(entry, index)) {
      feeds.add(neighbour.feed)
      readElsewhere ||= neighbour.read
    }
  }
  if (serverPairs) {
    const entryFeed = entry?.feed_id ?? entry?.feed?.id
    for (const partnerId of serverPairs.adjacency.get(Number(entry?.id)) ?? []) {
      const record = serverPairs.recordsById.get(partnerId)
      if (!record) {
        continue
      }
      if (record.feed_id === entryFeed || String(record.feed_id) === String(entryFeed)) {
        continue
      }
      feeds.add(record.feed_id)
      readElsewhere ||= record.status === "read"
    }
  }
  return { otherSources: feeds.size, readElsewhere }
}

// At most one request in flight; per-session cache keyed by the sorted record-id set of exactly the
// records sent; the same window is not refreshed sooner than SERVER_PAIRS_CACHE_TTL_MS (a failed
// window counts too, so a failure is never retried within the TTL); the 1500 ms deadline is an
// AbortController. Expired cache entries are pruned on each refresh. While a request is in flight,
// the latest distinct pending window is remembered and gets at most one follow-up request once the
// in-flight one settles (if it is still not cached).
export const createServerPairsStore = ({
  getPairs = defaultGetPairs,
  endpoint = nearDuplicatesEndpoint,
  auth = null,
  now = () => Date.now(),
  timers = globalThis,
  timeoutMs = SERVER_PAIRS_TIMEOUT_MS,
  cacheTtlMs = SERVER_PAIRS_CACHE_TTL_MS,
} = {}) => {
  const cache = new Map() // key -> { at, adjacency } (adjacency null = failed window)
  let inFlight = null // { key, promise }
  let queued = null // { key, records }: the latest distinct window seen while in flight
  const authValue = () => (typeof auth === "function" ? auth() : auth)
  const enabled = () => endpoint() !== null
  const fresh = (key) => {
    const hit = cache.get(key)
    return Boolean(hit) && now() - hit.at < cacheTtlMs
  }
  const read = (key) => {
    const hit = cache.get(key)
    return hit && now() - hit.at < cacheTtlMs ? hit.adjacency : null
  }
  const prune = () => {
    for (const [key, hit] of cache) {
      if (now() - hit.at >= cacheTtlMs) {
        cache.delete(key)
      }
    }
  }
  const start = (key, records) => {
    const controller = new AbortController()
    const timer = timers.setTimeout(() => controller.abort(), timeoutMs)
    if (typeof timer === "object" && typeof timer.unref === "function") {
      timer.unref() // Node tests with real timers: do not hold the event loop open for the deadline
    }
    const promise = (async () => {
      try {
        const response = await getPairs(records, {
          signal: controller.signal,
          auth: authValue(),
        })
        if (controller.signal.aborted) {
          // A response that only arrives after the deadline is a timeout, even if the fetch
          // implementation ignores the abort signal.
          throw new Error("Server pairs deadline exceeded")
        }
        const recordsById = new Map(records.map((record) => [record.id, record]))
        const adjacency = filterServerPairs(response?.pairs, recordsById)
        cache.set(key, { at: now(), adjacency })
        return adjacency
      } catch {
        cache.set(key, { at: now(), adjacency: null })
        return null
      } finally {
        timers.clearTimeout(timer)
        if (inFlight?.promise === promise) {
          inFlight = null
          const next = queued
          queued = null
          if (next && next.key !== key && !fresh(next.key)) {
            // At most one follow-up request, for the latest distinct pending window.
            void start(next.key, next.records)
          }
        }
      }
    })()
    inFlight = { key, promise }
    return promise
  }
  const refresh = async (records) => {
    if (!enabled()) {
      return null
    }
    prune()
    const key = serverPairKey(records)
    if (fresh(key)) {
      // A cached window (or a cached failure) inside the TTL is never re-requested.
      return cache.get(key).adjacency
    }
    if (inFlight) {
      if (key !== inFlight.key) {
        queued = { key, records }
      }
      return inFlight.promise.then(() => read(key))
    }
    return start(key, records)
  }
  return { enabled, read, refresh, cacheSize: () => cache.size }
}
