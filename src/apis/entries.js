import apiClient from "./ofetch"

import { contentState } from "@/store/contentState"
import { getDataSessionRevision, isEntryScopeFullyVisible } from "@/store/dataState"
import { applyPendingEntryChanges, offlineState } from "@/store/offlineState"
import { getSettings } from "@/store/settingsState"
import {
  ENTRY_UPDATE_BATCH_SIZE,
  MAX_ENTRIES_PER_PAGE,
  MAX_ENTRY_IDS_PER_PAGE,
} from "@/utils/constants"
import { get24HoursAgoTimestamp } from "@/utils/date"
import { updateEntryIdsInBatches as updateEntryIdsInBatchesWithAcknowledgement } from "@/utils/entry-id-batches"
import { isolateEntryList, requireUsablePage } from "@/utils/entry-list-isolation"
import { publishEntryStatusBatchEvent } from "@/utils/entry-status-mutation-events"
import {
  buildHomeEntryRequest,
  buildHomeRecentReadRequest,
  buildPanoramaEntriesRequest,
  buildPanoramaUnreadIdsRequest,
} from "@/utils/home-entry-request"
import { getListDateBounds } from "@/utils/list-date-ranges"
import {
  validateMinifluxEntry,
  validateMinifluxEntryList,
} from "@/utils/miniflux-response-validation"
import { isBrowserOffline, withOfflineFallback, withOfflineQueue } from "@/utils/offline-reading"
import {
  createInvalidResponseError,
  createOfflineUnavailableError,
} from "@/utils/safe-request-error"

// Read, unread and star changes made offline and not yet sent stay visible in server responses.
const withPendingChanges = (response) =>
  offlineState.get().pendingCount > 0 && !response.offline
    ? { ...response, entries: response.entries.map((entry) => applyPendingEntryChanges(entry)) }
    : response

const validatePage = (body) => {
  try {
    return validateMinifluxEntryList(body)
  } catch {
    throw createInvalidResponseError("article-list")
  }
}

const getValidatedEntryList = async (url) => {
  const separator = url.indexOf("?")
  const path = separator === -1 ? url : url.slice(0, separator)
  const params = new URLSearchParams(separator === -1 ? "" : url.slice(separator + 1))
  const offset = Number(params.get("offset"))
  const limit = Number(params.get("limit"))
  // Give the full request first refusal on the offline copy. Only an unanswered
  // online request without a saved answer reaches isolation. Never mix sources.
  const fetchWindow = async (start, size) => {
    if (Object.is(size, limit)) {
      return validatePage(
        await withOfflineFallback(
          () => apiClient.get(url),
          (offline) => offline.readEntryList(url),
        ),
      )
    }
    params.set("offset", String(start))
    params.set("limit", String(size))
    return validatePage(await apiClient.get(`${path}?${params.toString()}`, { retry: 1 }))
  }
  const page = await isolateEntryList(fetchWindow, offset, limit, isBrowserOffline)
  return withPendingChanges(requireUsablePage(page))
}

export const getEntry = async (entryId, options) => {
  const response = await withOfflineFallback(
    () => apiClient.get(`/v1/entries/${entryId}`, options),
    (offline) => offline.readEntry(entryId),
  )
  try {
    return applyPendingEntryChanges(validateMinifluxEntry(response, entryId))
  } catch {
    throw createInvalidResponseError("reader")
  }
}

const updateEntries = async (entryIds, updates, options) =>
  withOfflineQueue(
    (signal) =>
      apiClient.put(
        "/v1/entries",
        {
          entry_ids: entryIds,
          ...updates,
        },
        { ...options, signal },
      ),
    entryIds,
    updates,
  )

// Bulk operations act on everything the server holds; the offline copy is only a part of it.
const assertServerResponse = (response) => {
  if (response?.offline) {
    throw createOfflineUnavailableError()
  }
  return response
}

export const updateEntriesStatus = async (entryIds, newStatus) =>
  updateEntries(entryIds, { status: newStatus })

export const setEntriesStarred = async (entryIds, starred) => updateEntries(entryIds, { starred })

const getEntryVisibilityParams = () => ({
  globally_visible: !getSettings("showHiddenFeeds"),
})

// A batch the server took, for the screens that keep these entries outside the open list.
const announceBatchStatus = (entryIds, targetStatus, sessionRevision) =>
  publishEntryStatusBatchEvent(
    { entryIds, targetStatus, sessionRevision },
    getDataSessionRevision(),
  )

export const markEntriesAsReadInBatches = async (
  fetchEntries,
  { filterParams = {}, onBatchMarkedRead } = {},
) => {
  const requestSessionRevision = getDataSessionRevision()
  const assertCurrentSession = () => {
    if (requestSessionRevision !== getDataSessionRevision()) {
      throw new Error("Stale mark-as-read session")
    }
  }

  // Bulk requests must opt into date filtering instead of inheriting mutable UI state.
  const requestParams = {
    filterDate: null,
    direction: getSettings("orderDirection"),
    ...getEntryVisibilityParams(),
    ...filterParams,
  }
  const markedEntryIds = new Set()

  while (true) {
    assertCurrentSession()

    // Always fetch from offset zero because marking a batch read removes it from the result set.
    const response = assertServerResponse(
      await fetchEntries("unread", {
        ...requestParams,
        limit: MAX_ENTRIES_PER_PAGE,
        offset: 0,
      }),
    )
    assertCurrentSession()
    if (!Array.isArray(response?.entries)) {
      throw new TypeError("Invalid entries response")
    }
    const unreadEntryIds = [...new Set(response.entries.map((entry) => entry.id))]

    if (unreadEntryIds.length === 0) {
      return markedEntryIds.size
    }
    if (unreadEntryIds.some((entryId) => markedEntryIds.has(entryId))) {
      throw new Error("Mark-as-read pagination did not advance")
    }

    await updateEntriesStatus(unreadEntryIds, "read")
    assertCurrentSession()
    announceBatchStatus(unreadEntryIds, "read", requestSessionRevision)
    for (const entryId of unreadEntryIds) {
      markedEntryIds.add(entryId)
    }
    onBatchMarkedRead?.(unreadEntryIds)
  }
}

// `save` stores the fetched content in Miniflux (its own `update_content`); by default the
// "Auto-save fetched content" setting decides.
export const getOriginalContent = async (
  entryId,
  { save = getSettings("updateContentOnFetch") } = {},
) => {
  const queryParams = save ? "?update_content=true" : ""
  const requestOptions = save ? { retry: false } : undefined
  return apiClient.get(`/v1/entries/${entryId}/fetch-content${queryParams}`, requestOptions)
}

/**
 * Stores this body as the entry's content in Miniflux (`PUT /v1/entries/{id}`, which changes only
 * the content). The Reader saves the fetched content on screen, never a second origin fetch that
 * could differ from it. A write: not replayed, not queued offline. Resolves to the stored entry.
 */
export const saveEntryContent = async (entryId, content) =>
  apiClient.put(`/v1/entries/${entryId}`, { content }, { retry: false })

export const saveToThirdPartyServices = async (entryId) =>
  apiClient.raw(`/v1/entries/${entryId}/save`, { method: "POST" })

const addTimeRangeParams = (queryParams, afterParam, beforeParam, filterDate) => {
  const { after, before } = getListDateBounds(filterDate, contentState.get().listDay)
  if (!queryParams.get(afterParam)) {
    queryParams.append(afterParam, after)
  }
  if (before !== null && !queryParams.get(beforeParam)) {
    queryParams.append(beforeParam, before)
  }
}

const addDateFilters = (orderField, queryParams, filterDate) => {
  if (orderField === "changed_at") {
    addTimeRangeParams(queryParams, "changed_after", "changed_before", filterDate)
  } else {
    addTimeRangeParams(queryParams, "published_after", "published_before", filterDate)
  }
}

const applyTemporalTieDrain = (queryParams, tieDrain) => {
  if (!tieDrain) {
    return
  }

  const { bucketSecond, idCursor, pageSize, sortProperty } = tieDrain
  const prefix = sortProperty.replace(/_at$/, "")
  const afterParam = `${prefix}_after`
  const beforeParam = `${prefix}_before`
  const windowAfter = bucketSecond - 1
  const windowBefore = bucketSecond + 1
  const existingAfterValue = queryParams.get(afterParam)
  const existingBeforeValue = queryParams.get(beforeParam)
  const existingAfter = existingAfterValue === null ? null : Number(existingAfterValue)
  const existingBefore = existingBeforeValue === null ? null : Number(existingBeforeValue)

  queryParams.set(
    afterParam,
    String(Number.isFinite(existingAfter) ? Math.max(existingAfter, windowAfter) : windowAfter),
  )
  queryParams.set(
    beforeParam,
    String(Number.isFinite(existingBefore) ? Math.min(existingBefore, windowBefore) : windowBefore),
  )
  queryParams.set("order", "id")
  queryParams.set("direction", "desc")
  queryParams.set("limit", String(pageSize))
  queryParams.delete("after_entry_id")
  queryParams.delete("before_entry_id")
  if (idCursor !== null && idCursor !== undefined) {
    queryParams.set("before_entry_id", String(idCursor))
  }
}

const buildEntriesUrl = (baseParams, extraParams = {}, applyDateFilter = true) => {
  const {
    baseUrl,
    orderField,
    limit,
    status,
    direction = getSettings("orderDirection"),
  } = baseParams
  const {
    filterDate = contentState.get().filterDate,
    temporalTieDrain,
    ...queryFilters
  } = extraParams
  const queryParams = new URLSearchParams({
    order: orderField,
    direction,
    limit,
    ...queryFilters,
  })

  if (status) {
    queryParams.append("status", status)
  }

  if (applyDateFilter && filterDate) {
    addDateFilters(orderField, queryParams, filterDate)
  }

  applyTemporalTieDrain(queryParams, temporalTieDrain)

  return `${baseUrl}?${queryParams}`
}

const getEntryIds = async ({ status, starred, offset = 0, limit, publishedAfter = null } = {}) => {
  const queryParams = new URLSearchParams({
    offset,
    limit: Math.min(limit ?? MAX_ENTRY_IDS_PER_PAGE, MAX_ENTRY_IDS_PER_PAGE),
  })

  if (status) {
    queryParams.append("status", status)
  }

  if (typeof starred === "boolean") {
    queryParams.append("starred", starred)
  }

  // Only the panorama band passes this; every other caller keeps its exact URL.
  if (publishedAfter !== null) {
    queryParams.append("published_after", String(publishedAfter))
  }

  return apiClient.get(`/v1/entries/ids?${queryParams}`)
}

export const getAllEntryIds = async (filters) => {
  // Collect all matching IDs before updating them so pagination offsets remain stable.
  const entryIds = []
  let offset = 0
  let total = Infinity

  while (offset < total) {
    const response = await getEntryIds({
      ...filters,
      offset,
      limit: MAX_ENTRY_IDS_PER_PAGE,
    })
    const pageEntryIds = response?.entry_ids ?? []
    total = response?.total ?? 0

    if (pageEntryIds.length === 0) {
      break
    }

    entryIds.push(...pageEntryIds)
    offset += pageEntryIds.length
  }

  return [...new Set(entryIds)]
}

const updateEntryIdsInBatches = async (
  entryIds,
  updates,
  { sessionRevision = getDataSessionRevision(), retry, onBatchUpdated } = {},
) =>
  updateEntryIdsInBatchesWithAcknowledgement({
    entryIds,
    batchSize: ENTRY_UPDATE_BATCH_SIZE,
    send: (batchEntryIds) =>
      updateEntries(batchEntryIds, updates, retry === undefined ? undefined : { retry }),
    sessionRevision,
    getSessionRevision: getDataSessionRevision,
    onBatchUpdated: (batchEntryIds) => {
      if (updates.status !== undefined) {
        announceBatchStatus(batchEntryIds, updates.status, sessionRevision)
      }
      onBatchUpdated?.(batchEntryIds)
    },
  })

export const updateEntriesStatusInBatches = async (
  entryIds,
  newStatus,
  { sessionRevision = getDataSessionRevision(), onBatchUpdated } = {},
) => {
  const uniqueEntryIds = [...new Set(entryIds)]
  return updateEntryIdsInBatches(
    uniqueEntryIds,
    { status: newStatus },
    {
      sessionRevision,
      retry: false,
      onBatchUpdated,
    },
  )
}

export const getHomeEntries = async ({
  pageSize = getSettings("pageSize"),
  cursor,
  tieDrain,
} = {}) => {
  const { status, order, direction, limit, ...filters } = buildHomeEntryRequest({
    pageSize,
    showHiddenFeeds: getSettings("showHiddenFeeds"),
    cursor,
    tieDrain,
  })

  return getValidatedEntryList(
    buildEntriesUrl(
      { baseUrl: "/v1/entries", orderField: order, status, direction, limit },
      { ...filters, filterDate: null },
      false,
    ),
  )
}

// Entries read in the Essentials window, Essentials candidates only (see buildHomeRecentReadRequest).
export const getHomeRecentReadEntries = async ({ now = Date.now() } = {}) => {
  const { status, order, direction, limit, ...filters } = buildHomeRecentReadRequest({
    now,
    showHiddenFeeds: getSettings("showHiddenFeeds"),
  })

  return getValidatedEntryList(
    buildEntriesUrl(
      { baseUrl: "/v1/entries", orderField: order, status, direction, limit },
      { ...filters, filterDate: null },
      false,
    ),
  )
}

// One page of the panorama band's headline rows (NF-0906): every entry of the last 24 h, read or
// not, ordered by id newest first, no status, no date filter. The id filters are omitted when
// null: the first page of a run starts at the newest entry, later pages ask only for ids after the
// cached `afterEntryId` and stop before `beforeEntryId`. `publishedAfter` is in seconds.
export const getPanoramaEntries = async ({
  publishedAfter,
  afterEntryId = null,
  beforeEntryId = null,
  limit = 500,
} = {}) => {
  const {
    order,
    direction,
    limit: pageLimit,
    ...filters
  } = buildPanoramaEntriesRequest({
    publishedAfter,
    afterEntryId,
    beforeEntryId,
    limit,
    showHiddenFeeds: getSettings("showHiddenFeeds"),
  })

  return getValidatedEntryList(
    buildEntriesUrl(
      { baseUrl: "/v1/entries", orderField: order, direction, limit: pageLimit },
      { ...filters, filterDate: null },
      false,
    ),
  )
}

// The unread ids of the panorama window, one page (limit 10,000) is enough. `publishedAfter` is in
// seconds; the parameter building is the pure buildPanoramaUnreadIdsRequest.
export const getUnreadEntryIdsSince = (publishedAfter) => {
  const { status, published_after, limit } = buildPanoramaUnreadIdsRequest({ publishedAfter })
  return getEntryIds({ status, publishedAfter: published_after, limit })
}

export const getProminenceWindow = () =>
  getValidatedEntryList(
    buildEntriesUrl(
      { baseUrl: "/v1/entries", orderField: "published_at", direction: "desc", limit: 100 },
      {
        ...getEntryVisibilityParams(),
        published_after: Math.floor(Date.now() / 1000) - 72 * 3600,
        filterDate: null,
      },
      false,
    ),
  )

// The latest articles of one source, or of every source, read or not: what the preview of a muted
// word looks at. Miniflux's own search follows another rule, so the words are matched here.
export const getMutePreviewEntries = (feedId) =>
  getValidatedEntryList(
    buildEntriesUrl(
      {
        baseUrl: feedId ? `/v1/feeds/${feedId}/entries` : "/v1/entries",
        orderField: "published_at",
        direction: "desc",
        limit: 50,
      },
      { ...(feedId ? {} : getEntryVisibilityParams()), filterDate: null },
      false,
    ),
  )

/**
 * @param {string | null} [status]
 * @param {Object} [filterParams]
 */
export const getAllEntries = async (status = null, filterParams = {}) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    ...getEntryVisibilityParams(),
    ...filterParams,
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams))
}

const fetchTodayEntries = async (status, filterParams, applyDateFilter) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")
  const timestamp = get24HoursAgoTimestamp()

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    ...getEntryVisibilityParams(),
    published_after: timestamp,
    ...filterParams,
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams, applyDateFilter))
}

/**
 * @param {string | null} [status]
 * @param {Object} [filterParams]
 */
export const getTodayEntries = async (status = null, filterParams = {}) =>
  fetchTodayEntries(status, filterParams, false)

const fetchStarredEntries = async (status, filterParams, applyDateFilter = true) => {
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: "changed_at",
    limit: pageSize,
    status,
  }

  const extraParams = {
    ...getEntryVisibilityParams(),
    starred: true,
    ...filterParams,
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams, applyDateFilter))
}

export const getStarredEntries = async (status = null, filterParams = {}) =>
  fetchStarredEntries(status, filterParams)

const getStarredCountData = async (status = null) =>
  isEntryScopeFullyVisible("global")
    ? getEntryIds({ starred: true, status, limit: 1 })
    : fetchStarredEntries(status, { limit: 1 }, false)

export const getEntryCountSummary = async () => {
  const [starredData, unreadStarredData, unreadTodayData] = await Promise.all([
    getStarredCountData(),
    getStarredCountData("unread"),
    fetchTodayEntries("unread", { limit: 1 }, false),
  ])

  return {
    starredCount: starredData?.total ?? 0,
    unreadStarredCount: unreadStarredData?.total ?? 0,
    unreadTodayCount: unreadTodayData?.total ?? 0,
  }
}

export const getHistoryEntries = async (filterParams = {}) => {
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: "changed_at",
    limit: pageSize,
    status: "read",
  }

  const extraParams = {
    ...getEntryVisibilityParams(),
    ...filterParams,
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams))
}

export const getCategoryEntries = async (
  categoryId,
  status = null,
  starred = false,
  filterParams = {},
) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: `/v1/categories/${categoryId}/entries`,
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    ...getEntryVisibilityParams(),
    ...filterParams,
  }

  if (starred) {
    extraParams.starred = starred
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams))
}

export const getFeedEntries = async (feedId, status = null, starred = false, filterParams = {}) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: `/v1/feeds/${feedId}/entries`,
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = { ...filterParams }

  if (starred) {
    extraParams.starred = starred
  }

  return getValidatedEntryList(buildEntriesUrl(baseParams, extraParams))
}
