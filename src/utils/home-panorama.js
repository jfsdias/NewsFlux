// The Home panorama band (NF-0906): stories three or more outlets published in the last 24 hours,
// kept as headline rows only (never the article text) and recomputed from those rows. Pure, no I/O:
// the cache lives in home-panorama-cache.js, the requests in home-panorama-loader.js, the hook in
// useHomePanorama.js.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { groupHomeStories, HEADLINE_LINK_THRESHOLD } from "./home-editorial-intelligence.js"
import { isThinHeadline } from "./home-headline-substance.js"
import { HOME_STORY_WINDOW_MS } from "./home-story-window.js"
import { PANORAMA_SCOPES, storyScope } from "./panorama-scopes.js"
import { headlineSignature, headlineSimilarity } from "./story-headline-match.js"
import { countOutlets } from "./story-outlets.js"
/* eslint-enable import/extensions */

// One window for the band and the Home story stages alike; a row a few minutes in the future is
// new, not excluded (same tolerance as the story index).
export const PANORAMA_WINDOW_MS = HOME_STORY_WINDOW_MS
const FUTURE_TOLERANCE_MS = 15 * 60_000
export const PANORAMA_MIN_OUTLETS = 3
export const PANORAMA_MAX_STORIES = 5
export const PANORAMA_CANDIDATES = 15
// With folders marked as local, national or world, each group has its own places, so the group with
// the most outlets cannot take them all.
export const PANORAMA_SCOPE_STORIES = 3
export const PANORAMA_SCOPE_CANDIDATES = 9
export const PANORAMA_ROW_LIMIT = 2500

const compareIds = (left, right) => {
  const leftNumber = Number(left)
  const rightNumber = Number(right)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }
  return String(left).localeCompare(String(right))
}

// Newest first; on the same instant the higher id first.
const compareRowsNewestFirst = (left, right) =>
  Date.parse(right.published_at) - Date.parse(left.published_at) || compareIds(right.id, left.id)

// A row the band can work with: a string title and a parseable date.
const isUsableRow = (row) =>
  row != null &&
  row.id != null &&
  typeof row.title === "string" &&
  Number.isFinite(Date.parse(row.published_at))

const inPanoramaWindow = (row, now) => {
  const time = Date.parse(row.published_at)
  return time >= now - PANORAMA_WINDOW_MS && time <= now + FUTURE_TOLERANCE_MS
}

/** The rows of the last 24 hours whose feed is in `feedsById` (not deleted, not hidden). */
export const livePanoramaRows = (rows, { feedsById, now }) =>
  (rows ?? []).filter(
    (row) => isUsableRow(row) && inPanoramaWindow(row, now) && feedsById.has(String(row.feed_id)),
  )

/** The headline row of an entry: only these fields ever reach the device's storage. */
export const panoramaRow = (entry) => ({
  id: entry?.id,
  feed_id: entry?.feed_id ?? entry?.feed?.id,
  title: entry?.title,
  url: entry?.url,
  published_at: entry?.published_at,
  status: entry?.status,
})

/**
 * One row per id (the incoming page wins), keeping only rows published in
 * `[now - PANORAMA_WINDOW_MS, now + 15 min]` with a string title and a valid date, newest first
 * (tie: higher id), at most PANORAMA_ROW_LIMIT of them.
 */
export const mergePanoramaRows = (rows, incoming, { now }) => {
  const byId = new Map()
  for (const row of rows ?? []) {
    if (row?.id != null) {
      byId.set(String(row.id), row)
    }
  }
  for (const row of incoming ?? []) {
    if (row?.id != null) {
      byId.set(String(row.id), row)
    }
  }
  return [...byId.values()]
    .filter((row) => isUsableRow(row) && inPanoramaWindow(row, now))
    .toSorted(compareRowsNewestFirst)
    .slice(0, PANORAMA_ROW_LIMIT)
}

/**
 * The read state of every row: "unread" when its id is in `unreadIds`, else "read". Returns
 * `rows` itself when no row changes.
 */
export const withUnreadIds = (rows, unreadIds) => {
  const unread = unreadIds ?? new Set()
  const isUnread = (id) => unread.has(id) || unread.has(String(id))
  let changed = false
  const next = (rows ?? []).map((row) => {
    const status = isUnread(row.id) ? "unread" : "read"
    if (status === row.status) {
      return row
    }
    changed = true
    return { ...row, status }
  })
  return changed ? next : rows
}

// Signatures are computed once per entry and call (a signature parses the title).
const createSignatureCache = () => {
  const cache = new Map()
  return (entry) => {
    const key = entry?.id == null ? `title:${entry?.title ?? ""}` : String(entry.id)
    let signature = cache.get(key)
    if (signature === undefined) {
      signature = headlineSignature(typeof entry?.title === "string" ? entry.title : "")
      cache.set(key, signature)
    }
    return signature
  }
}

const linkedByHeadline = (signatureOf, left, right) =>
  headlineSimilarity(signatureOf(left), signatureOf(right)) >= HEADLINE_LINK_THRESHOLD

/**
 * The representative of a story's members: the newest member whose headline is not thin, tie higher
 * id; null when every headline is thin. Used for the selection and again after the mutes, so a
 * muted representative never leaves a story with an id that is not among its entries.
 */
export const pickRepresentative = (members) => {
  const newestFirst = [...(members ?? [])].toSorted(compareRowsNewestFirst)
  return newestFirst.find((row) => !isThinHeadline(row.title)) ?? null
}

/** The outlet of a row, in the shape `outletOf`, `countOutlets` and `storyScope` read. */
export const outletMember = (row, feedsById) => ({
  siteUrl: feedsById.get(String(row.feed_id))?.site_url,
  feedId: row.feed_id,
})

/**
 * Every story of three or more outlets, `{ id, entries, reason, outlets, newest }`, best first.
 * Rows whose feed is not in `feedsById` (deleted or hidden feeds) are dropped first; the groups are
 * exactly `groupHomeStories`' with its default options, so this is what the owner's review
 * measured. `id` is the representative: the newest member whose headline is not thin, tie
 * higher id; a group of only thin headlines is dropped. `entries` puts the representative first,
 * then newest first. Order: outlets descending, then newest member descending, then id descending.
 * This is the expensive half (it reads every title); the choice of candidates below is not.
 */
export const groupPanoramaStories = (rows, { feedsById, now }) => {
  const feedById = feedsById ?? new Map()
  const groups = groupHomeStories(livePanoramaRows(rows, { feedsById: feedById, now }))
  const stories = []
  for (const group of groups) {
    const members = group.entries
    const outlets = countOutlets(members.map((row) => outletMember(row, feedById)))
    if (outlets < PANORAMA_MIN_OUTLETS) {
      continue
    }
    const newestFirst = [...members].toSorted(compareRowsNewestFirst)
    const representative = pickRepresentative(members)
    if (!representative) {
      continue
    }
    stories.push({
      id: representative.id,
      entries: [representative, ...newestFirst.filter((row) => row !== representative)],
      newest: newestFirst[0],
      reason: group.reason ?? null,
      outlets,
    })
  }
  return stories.toSorted(
    (left, right) =>
      right.outlets - left.outlets ||
      compareRowsNewestFirst(left.newest, right.newest) ||
      compareIds(right.id, left.id),
  )
}

/**
 * The candidates among those stories, best first: up to PANORAMA_CANDIDATES. One event may form two
 * groups: a story with any member linked (headline similarity at the link threshold) to any member
 * of a story already kept is left out; groups are never merged. With `scopeByFeed` (the reader
 * marked folders) each candidate has its `scope`, a scope keeps up to PANORAMA_SCOPE_CANDIDATES,
 * and a story without an outlet in a marked folder is left out.
 */
export const keepPanoramaCandidates = (stories, { feedsById, scopeByFeed = null }) => {
  const signatureOf = createSignatureCache()
  const limit = scopeByFeed ? PANORAMA_SCOPE_CANDIDATES : PANORAMA_CANDIDATES
  const countByScope = new Map()
  const kept = []
  for (const { newest: _newest, ...story } of stories) {
    const scope = scopeByFeed
      ? storyScope(
          story.entries.map((row) => outletMember(row, feedsById)),
          scopeByFeed,
        )
      : null
    const count = countByScope.get(scope) ?? 0
    if ((scopeByFeed && scope === null) || count >= limit) {
      continue
    }
    const candidate = scopeByFeed ? { ...story, scope } : story
    const overlapsKept = kept.some((other) =>
      candidate.entries.some((member) =>
        other.entries.some((otherMember) => linkedByHeadline(signatureOf, member, otherMember)),
      ),
    )
    if (overlapsKept) {
      continue
    }
    kept.push(candidate)
    countByScope.set(scope, count + 1)
  }
  return kept
}

/** Both steps: the candidates of these rows. */
export const selectPanoramaCandidates = (rows, { feedsById, now, scopeByFeed }) =>
  keepPanoramaCandidates(groupPanoramaStories(rows, { feedsById, now }), { feedsById, scopeByFeed })

/**
 * The band itself: the first `limit` candidates that do not repeat the Essentials, or the first
 * `scopeLimit` of each scope, the nearer scope first, when the candidates have one. A candidate
 * that contains one of the shown entries' ids, or whose any member is headline-linked to one of
 * their headlines, is left out: a story appears once on Home. Members in `excludedEntryIds` ("Show
 * separately") leave their story; the representative is never excluded and the story keeps its
 * place whatever remains.
 * @param {any[] | undefined} candidates
 * @param {{ shownEntries?: any[], excludedEntryIds?: Set<any>, limit?: number, scopeLimit?: number }} [options]
 */
export const pickPanorama = (
  candidates,
  {
    shownEntries = [],
    excludedEntryIds,
    limit = PANORAMA_MAX_STORIES,
    scopeLimit = PANORAMA_SCOPE_STORIES,
  } = {},
) => {
  const signatureOf = createSignatureCache()
  const shownIds = new Set(shownEntries.map((entry) => String(entry?.id)))
  const shownSignatures = shownEntries.map((entry) => signatureOf(entry))
  const excluded = new Set([...(excludedEntryIds ?? [])].map(String))
  const picked = []
  const countByScope = new Map()
  for (const candidate of candidates ?? []) {
    const count = countByScope.get(candidate.scope) ?? 0
    if (count >= (candidate.scope ? scopeLimit : limit)) {
      continue
    }
    const members = candidate.entries ?? []
    if (members.some((member) => shownIds.has(String(member.id)))) {
      continue
    }
    const repeatsShownHeadline = members.some((member) => {
      const signature = signatureOf(member)
      return shownSignatures.some(
        (shown) => headlineSimilarity(signature, shown) >= HEADLINE_LINK_THRESHOLD,
      )
    })
    if (repeatsShownHeadline) {
      continue
    }
    const entries = members.filter(
      (member) => String(member.id) === String(candidate.id) || !excluded.has(String(member.id)),
    )
    picked.push({ ...candidate, entries })
    countByScope.set(candidate.scope, count + 1)
  }
  // Without scopes every index is -1 and the order stays.
  return picked.toSorted(
    (left, right) => PANORAMA_SCOPES.indexOf(left.scope) - PANORAMA_SCOPES.indexOf(right.scope),
  )
}
