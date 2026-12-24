/* eslint-disable import/extensions, import/no-relative-parent-imports -- Native Node tests use ESM. */
import { useEffect, useMemo } from "react"

import { authState } from "../store/authState.js"
import { getEditorialImageClass } from "../utils/editorial-layout.js"
import {
  CLICKBAIT_MODEL,
  deriveFeedThreshold,
  scoreClickbait,
} from "../utils/feed-triage/clickbait.js"
import { plainText } from "../utils/feed-triage/normalize.js"
import {
  affinityScore,
  readRecordsForLearning,
  readTitlesForLearning,
} from "../utils/prominence/affinity.js"
import { scoreProminence } from "../utils/prominence/score.js"
import {
  buildAffinityCandidates,
  buildAffinityHistory,
  createServerAffinityStore,
  serverAffinityById,
} from "../utils/prominence/server-affinity.js"
import {
  buildServerPairRecords,
  createServerPairsStore,
  mergedCrossFeedFacts,
  serverPairKey,
} from "../utils/prominence/server-pairs.js"
import {
  loadSourceStats,
  percentile70,
  saveSourceStats,
  updateSourceStats,
} from "../utils/prominence/source-stats.js"
import { buildCrossFeedIndex } from "../utils/prominence/title-match.js"

const ttl = 600_000
export function createTitleWindow() {
  let requested = -Infinity
  let rows = null
  let loading = null
  const load = async (fetchWindow, now) => {
    try {
      const response = await fetchWindow()
      if (response.offline || requested !== now) {
        return
      }
      rows = response.entries.map(({ id, feed_id, title, url, status, published_at }) => ({
        id,
        feed_id,
        title,
        url,
        status,
        published_at,
      }))
    } catch {
      // A missing window leaves the coverage terms neutral.
    }
  }
  return {
    read: (now) => (now - requested < ttl ? rows : null),
    // Whoever asks while the window loads waits for that same request: a list drawn again in the
    // meantime would otherwise go on with its own stories only, and nobody would ask again.
    refresh(fetchWindow, now) {
      if (now - requested >= ttl) {
        requested = now
        rows = null
        loading = load(fetchWindow, now)
      }
      return loading
    },
  }
}
const excluded = (kind) => kind === "search" || kind === "history"
const source = (e) => String(e.feed_id ?? e.feed?.id)
export function prominenceForPage(
  entries,
  {
    routeKind,
    frozen = new Map(),
    stats = new Map(),
    now = Date.now(),
    crossFeed = null,
    serverPairs = null,
    serverAffinity = null,
    history = {},
    ownerMarks = new Map(),
    markCounts = {},
  } = {},
) {
  if (excluded(routeKind)) {
    return new Map()
  }
  const result = new Map(frozen)
  const batches = new Map()
  for (const entry of entries) {
    if (result.has(entry.id)) {
      continue
    }
    const key = source(entry)
    const previous = stats.get(key)
    const threshold = deriveFeedThreshold(CLICKBAIT_MODEL.threshold, markCounts[key] ?? {})
    const record = scoreProminence(entry, {
      now,
      stats: previous,
      crossFeed: mergedCrossFeedFacts(entry, crossFeed, serverPairs),
      affinity: affinityScore(entry.title, history),
      serverAffinity: serverAffinity?.get(entry.id) ?? 0,
      clickbait: scoreClickbait(entry.title, plainText(entry.content), { threshold }),
      ownerMark: entry.ownerMark ?? ownerMarks.get(entry.id) ?? null,
      imageClass: getEditorialImageClass(entry),
    })
    const index = previous?.seen.indexOf(String(entry.id)) ?? -1
    result.set(entry.id, { ...record, gate: percentile70(previous, previous?.scores[index]) })
    if (!batches.has(key)) {
      batches.set(key, [])
    }
    batches.get(key).push({ ...entry, score: record.score })
  }
  for (const [key, batch] of batches) {
    const next = updateSourceStats(stats.get(key), batch.toReversed())
    stats.delete(key)
    stats.set(key, next)
  }
  return result
}

let session
function getSession(revision) {
  if (!session || session.revision !== revision) {
    session = { revision, window: createTitleWindow(), stars: new Map() }
  }
  return session
}
function rememberStars(entries, revision) {
  const { stars } = getSession(revision)
  for (const entry of entries) {
    if (entry.starred) {
      stars.set(entry.id, { title: entry.title, time: Date.parse(entry.published_at) })
    } else if (entry.starred === false) {
      stars.delete(entry.id)
    }
  }
}

// Match the editorial assignment session: replay known IDs until the scope changes. The sealed
// page is frozen: a later owner-mark change never re-scores it (the layout overlays only the
// `disqualified` flag on the sealed records), so a late cross-feed window — and a late server
// pairs response — cannot leak in either; they only affect later pages.

// The server-pairs store is module-level (one per browser session), so its record-id cache is
// shared by every list scope of the session, like the cross-feed window's session above.
let pairsStore = null
const getServerPairsStore = () =>
  (pairsStore ??= createServerPairsStore({ auth: () => authState.get() }))

// The server-affinity store is module-level too (one per browser session), so its cache, in-flight
// slot, queue and consent generation are shared by every list scope — a scope change can neither
// orphan nor block it. The store reads the consent setting ITSELF at every send (the same
// learnFromReadingState value the phase-1 consent check uses, wired in from useArticleListLayout);
// there is no per-scope consent flag and no dispose.
let affinityStore = null
const getServerAffinityStore = (consentStore) =>
  (affinityStore ??= createServerAffinityStore({ auth: () => authState.get(), consentStore }))

const serverPairsFor = (pairs, rows, entries, now) => {
  const records = buildServerPairRecords(rows, entries, now)
  const adjacency = pairs.read(serverPairKey(records))
  if (!adjacency) {
    return null
  }
  return { adjacency, recordsById: new Map(records.map((record) => [record.id, record])) }
}

// The affinity history rows (starred always; read-to-end rows too, tagged source: "read") and the
// candidate rows of one scored page. Consent is NOT applied here: the store filters read rows at
// send time, reading the same settings value the phase-1 consent check below uses.
const starredRowsOf = (stars) =>
  [...stars.entries()].map(([id, star]) => ({ id, title: star.title, at: star.time }))

const affinityHistoryFor = (stars, now) =>
  buildAffinityHistory(
    { starred: starredRowsOf(stars), readRecords: readRecordsForLearning(true) },
    now,
  )

export function createPageSession(active, pairs = null, affinity = null) {
  const stats = active ? loadSourceStats() : new Map()
  let frozen = new Map()
  let windowRef = null
  let affinityRef = null
  function score(entries, revision, learning, routeKind, ownerMarks, markCounts) {
    if (!active) {
      return new Map()
    }
    const now = Date.now()
    const { window, stars } = getSession(revision)
    windowRef = window
    rememberStars(entries, revision)
    if (entries.every((e) => frozen.has(e.id))) {
      return frozen
    }
    const rows = window.read(now)
    const history = {
      readTitles: readTitlesForLearning(learning),
      starredTitles: [...stars.values()]
        .filter((e) => e.time >= now - 30 * 86_400_000)
        .map((e) => e.title),
    }
    const candidates = affinity ? buildAffinityCandidates(entries, now) : null
    const historyRows = affinity ? affinityHistoryFor(stars, now) : null
    affinityRef = affinity && candidates?.length ? { candidates, history: historyRows ?? [] } : null
    // The cached scores for the window that would be sent right now (the store applies the
    // consent filter itself), applied to this newly sealed page.
    const cachedAffinityScores =
      affinity && affinityRef ? affinity.read(candidates, historyRows) : null
    frozen = prominenceForPage(entries, {
      routeKind,
      now,
      history,
      stats,
      frozen,
      crossFeed: rows ? buildCrossFeedIndex(rows, now) : null,
      serverPairs: pairs ? serverPairsFor(pairs, rows, entries, now) : null,
      serverAffinity: cachedAffinityScores ? serverAffinityById(cachedAffinityScores) : null,
      ownerMarks,
      markCounts,
    })
    return frozen
  }
  // Kicks off the server-pairs request for the phase-1 window ∪ these entries. The response only
  // reaches pages sealed after it arrived (and is cached per record-id set for 10 minutes).
  function refreshPairs(entries) {
    if (!active || !pairs || !pairs.enabled()) {
      return
    }
    const now = Date.now()
    void pairs.refresh(buildServerPairRecords(windowRef?.read(now), entries, now))
  }
  // Kicks off the server-affinity request for these entries against the current history window
  // (starred ∪ read-to-end, source-tagged; the store filters read rows by consent at the send
  // itself). Empty history never sends a request. The response only reaches pages sealed after it
  // arrived (cached per sent-id set for 10 minutes); the store keeps it for every scope.
  function refreshAffinity() {
    if (!active || !affinity || !affinity.enabled() || !affinityRef) {
      return
    }
    void affinity.refresh(affinityRef.candidates, affinityRef.history)
  }
  return { score, stats, refreshPairs, refreshAffinity }
}
export default function useProminence(
  entries,
  {
    scopeKey,
    routeKind,
    enabled,
    revision,
    fetchWindow,
    learning,
    ownerMarks,
    markCounts,
    pairsStore: pairsOption,
    affinityStore: affinityOption,
    consentStore: consentOption,
  } = {},
) {
  const active = enabled && !excluded(routeKind)
  const pairs = pairsOption === undefined ? getServerPairsStore() : pairsOption
  const affinity =
    affinityOption === undefined ? getServerAffinityStore(consentOption) : affinityOption
  const scope = useMemo(
    () => ({ key: scopeKey, ...createPageSession(active, pairs, affinity) }),
    [scopeKey, active, pairs, affinity],
  )
  const result = scope.score(entries, revision, learning, routeKind, ownerMarks, markCounts)
  useEffect(() => {
    if (!active || result.size === 0) {
      return
    }
    // This effect's own mounted state: after its cleanup (unmount, StrictMode remount, scope
    // change) the window-refresh continuation must not start a new server-pairs POST or a new
    // affinity POST or take the in-flight slot. The store itself is never disposed — a remount
    // keeps working and still caches for everyone.
    let disposed = false
    saveSourceStats(scope.stats)
    if (globalThis.navigator?.onLine !== false) {
      void getSession(revision)
        .window.refresh(fetchWindow, Date.now())
        .then(() => {
          if (!disposed) {
            scope.refreshPairs(entries)
            scope.refreshAffinity()
          }
          return null
        })
    }
    return () => {
      disposed = true
    }
  }, [active, scope, result, revision, fetchWindow, entries, learning])
  return result
}
