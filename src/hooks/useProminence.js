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
import { affinityScore, readTitlesForLearning } from "../utils/prominence/affinity.js"
import { scoreProminence } from "../utils/prominence/score.js"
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
  return {
    read: (now) => (now - requested < ttl ? rows : null),
    async refresh(fetchWindow, now) {
      if (now - requested < ttl) {
        return
      }
      requested = now
      rows = null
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

const serverPairsFor = (pairs, rows, entries, now) => {
  const records = buildServerPairRecords(rows, entries, now)
  const adjacency = pairs.read(serverPairKey(records))
  if (!adjacency) {
    return null
  }
  return { adjacency, recordsById: new Map(records.map((record) => [record.id, record])) }
}

export function createPageSession(active, pairs = null) {
  const stats = active ? loadSourceStats() : new Map()
  let frozen = new Map()
  let windowRef = null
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
    frozen = prominenceForPage(entries, {
      routeKind,
      now,
      history,
      stats,
      frozen,
      crossFeed: rows ? buildCrossFeedIndex(rows, now) : null,
      serverPairs: pairs ? serverPairsFor(pairs, rows, entries, now) : null,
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
  return { score, stats, refreshPairs }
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
  } = {},
) {
  const active = enabled && !excluded(routeKind)
  const pairs = pairsOption === undefined ? getServerPairsStore() : pairsOption
  const scope = useMemo(
    () => ({ key: scopeKey, ...createPageSession(active, pairs) }),
    [scopeKey, active, pairs],
  )
  const result = scope.score(entries, revision, learning, routeKind, ownerMarks, markCounts)
  useEffect(() => {
    if (!active || result.size === 0) {
      return
    }
    // After this view is disposed (unmount or a new scope), the window-refresh continuation must not
    // start a new server-pairs POST or take the in-flight slot.
    let disposed = false
    saveSourceStats(scope.stats)
    if (globalThis.navigator?.onLine !== false) {
      void getSession(revision)
        .window.refresh(fetchWindow, Date.now())
        .then(() => {
          if (!disposed) {
            scope.refreshPairs(entries)
          }
          return null
        })
    }
    return () => {
      disposed = true
    }
  }, [active, scope, result, revision, fetchWindow, entries])
  return result
}
