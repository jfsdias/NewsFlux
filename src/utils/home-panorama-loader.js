// The panorama band's data load (NF-0906): pages of headline rows newest id first, then the unread
// ids of the window, then the pure merge of home-panorama.js. All I/O is injected (`api`, `cache`,
// `isCurrent`), so this is testable without a server; the hook wires the real pieces.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import {
  mergePanoramaRows,
  PANORAMA_ROW_LIMIT,
  PANORAMA_WINDOW_MS,
  panoramaRow,
  withUnreadIds,
} from "./home-panorama.js"
/* eslint-enable import/extensions */

// The window start in seconds, as the API takes it.
const publishedAfterOf = (now) => Math.floor(now / 1000) - Math.floor(PANORAMA_WINDOW_MS / 1000)

const maxIdOf = (entries) => {
  let max = /** @type {number | null} */ (null)
  for (const entry of entries) {
    const id = Number(entry?.id)
    if (Number.isFinite(id) && (max === null || id > max)) {
      max = id
    }
  }
  return max
}

/**
 * Loads the panorama rows for one run. Pages go newest id first — every page of the run sends the
 * CACHED `maxId` as `afterEntryId` (only what is new; raising it mid-run would make "after the newest
 * and before the previous page's smallest" an empty range), `beforeEntryId` the smallest id of the
 * previous page — one request at a time, stopping at a page shorter than `pageSize` or at
 * `maxPages`: a fuller day keeps its newest entries, and the run is complete all the same, or every
 * later load would fetch the whole day again. `cutAt` says when that last happened, for whoever counts
 * the whole day. Returns `{ rows, loadedAt, maxId, cutAt, complete }`, or null when `isCurrent()`
 * turned false (the result is discarded).
 *
 * A failed or offline answer throws nothing: the cached rows come back with `complete: false` and
 * the cached `maxId`, so nothing is skipped the next time; `maxId` only moves forward when every
 * page of the run arrived. `maxPages: 0` asks only for the unread ids. Failed unread ids keep the rows with the status they came with. Only
 * `panoramaRow`s are kept, never the article text.
 */
const loadPanoramaRows = async ({ cache, api, now, isCurrent, pageSize = 500, maxPages = 5 }) => {
  const cachedRows = Array.isArray(cache?.rows) ? cache.rows : []
  const cachedMaxId = Number.isFinite(cache?.maxId) ? cache.maxId : null
  const publishedAfter = publishedAfterOf(now)

  const incoming = []
  let maxId = cachedMaxId
  let beforeEntryId = /** @type {number | null} */ (null)
  const complete = maxPages > 0
  let isCut = complete
  for (let page = 0; page < maxPages; page += 1) {
    if (!isCurrent()) {
      return null
    }
    let response
    try {
      response = await api.getPanoramaEntries({
        publishedAfter,
        afterEntryId: cachedMaxId,
        beforeEntryId,
        limit: pageSize,
      })
    } catch {
      return { rows: cachedRows, loadedAt: 0, maxId: cachedMaxId, complete: false }
    }
    if (!isCurrent()) {
      return null
    }
    if (!response || response.offline || !Array.isArray(response.entries)) {
      return { rows: cachedRows, loadedAt: 0, maxId: cachedMaxId, complete: false }
    }
    const { entries } = response
    incoming.push(...entries.map((entry) => panoramaRow(entry)))
    const pageMaxId = maxIdOf(entries)
    if (pageMaxId !== null) {
      maxId = maxId === null ? pageMaxId : Math.max(maxId, pageMaxId)
    }
    if (entries.length > 0) {
      // Pages come newest id first, so the last entry holds the smallest id.
      beforeEntryId = Number(entries.at(-1).id)
    }
    if (entries.length < pageSize) {
      isCut = false
      break
    }
  }
  if (!isCurrent()) {
    return null
  }

  // Then the unread ids of the window; a failed or offline answer keeps the statuses as they came.
  let unreadIds = /** @type {Set<string> | null} */ (null)
  try {
    const idsResponse = await api.getUnreadEntryIdsSince(publishedAfter)
    if (!isCurrent()) {
      return null
    }
    if (idsResponse && !idsResponse.offline && Array.isArray(idsResponse.entry_ids)) {
      unreadIds = new Set(idsResponse.entry_ids.map(String))
    }
  } catch {
    unreadIds = null
  }
  if (!isCurrent()) {
    return null
  }

  const merged = mergePanoramaRows(cachedRows, incoming, { now })
  return {
    rows: unreadIds === null ? merged : withUnreadIds(merged, unreadIds),
    // Since when a read or unread event is newer than the rows: 0 when their status was not asked
    // again, so every known event still applies to them.
    loadedAt: unreadIds === null ? 0 : now,
    maxId,
    cutAt: isCut || merged.length >= PANORAMA_ROW_LIMIT ? now : (cache?.cutAt ?? null),
    complete,
  }
}

export default loadPanoramaRows
