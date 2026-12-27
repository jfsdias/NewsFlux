import { atom, computed, map } from "nanostores"

import {
  dataState,
  feedsState,
  isEntryScopeFullyVisible,
  unreadTotalState,
  visibleFeedsState,
} from "./dataState"
import { muteClockState, muteScopeState, muteState } from "./muteState"
import { ownerMarksState } from "./ownerMarksState"
import { settingsState } from "./settingsState"

import { reconcileArticleListFilterScope } from "@/utils/article-list-filter-scope"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListSnapshotIdentity from "@/utils/article-list-snapshot-identity"
import { extractHeadings } from "@/utils/dom"
import { projectDuplicates } from "@/utils/duplicate-projection"
import { withFetchedContent } from "@/utils/fetched-content"
import { partitionMutedEntries } from "@/utils/mutes"
import createSetter, { selectStore } from "@/utils/nanostores"
import { createProjectOnce } from "@/utils/not-news/verdict"

/** @type {import("@/app-types").ContentState} */
const defaultValue = {
  activeContent: null, // Article currently open in the reader
  articleListError: false,
  articleListErrorCategory: null,
  hasSkipped: false,
  articleListRevision: 0,
  articleListSnapshotIdentity: null,
  articleListSnapshotRevision: 0,
  articleListUpdatedAt: null, // Epoch ms of the last committed list response
  entries: [], // All articles returned by the API
  filterDate: null, // A day, or a range name (@/utils/list-date-ranges)
  filterString: "", // Search text
  homePaginationBoundary: null,
  infoFrom: "all", // all | today | starred | history | feed | category
  infoId: null, // Feed or category id
  isArticleListReady: false, // Whether the article list has finished loading
  isArticleLoading: false, // Whether an article is loading
  isOriginalContentFetched: false, // The open article shows content fetched on demand
  isFetchedContentSaved: false, // ...and Miniflux saved it, so the server-side AI reads it too
  storedContent: null, // The body Miniflux holds while unsaved fetched content is on screen
  originalContentRequestTokens: {},
  temporalPaginationState: null,
  loadMoreError: false,
  loadMoreVisible: false, // Visibility of the load-more element
  total: 0, // Raw total article count from the API, not limited by the returned data length
}

export const contentState = map(defaultValue)

export const activeContentState = selectStore(contentState, ({ activeContent }) => activeContent)
export const activeContentIdState = selectStore(
  activeContentState,
  (activeContent) => activeContent?.id ?? null,
)
export const isOriginalContentLoadingState = selectStore(
  contentState,
  ({ activeContent, originalContentRequestTokens }) =>
    activeContent ? Object.hasOwn(originalContentRequestTokens, activeContent.id) : false,
)
export const createEntrySelectedState = (entryId) =>
  selectStore(activeContentIdState, (activeContentId) => activeContentId === entryId)

export const articleHeadingsState = selectStore(activeContentState, (activeContent) => {
  if (!activeContent) {
    return []
  }
  return activeContent.headings ?? extractHeadings(activeContent.content)
})

// Muted entries are hidden here, in the client only, before duplicates are projected. The raw
// entries stay in `contentState` so paging, read state and counts reconcile with the server.
// Starred and History are what the user saved or read on purpose, so mutes do not apply there.
export const mutedProjectionState = computed(
  [contentState, muteState, muteScopeState, muteClockState],
  (content, mutes, scope, now) =>
    partitionMutedEntries(
      content.entries,
      ["starred", "history"].includes(content.infoFrom) ? [] : mutes,
      { now, scope },
    ),
)

// What is not news leaves the list here: gathered at its end, or hidden, as the reader chose for each
// kind (utils/not-news). Only in the lists a reader goes through; what they saved, read or searched
// for stays whole, and Home and Catch up only label it.
const NOT_NEWS_LISTS = new Set(["all", "today", "feed", "category"])
const projectOnce = createProjectOnce()

export const notNewsProjectionState = computed(
  [contentState, mutedProjectionState, settingsState, ownerMarksState],
  (content, { visible }, { notNewsModes, showStatus }, { marks }) =>
    projectOnce(visible, {
      isApplied:
        NOT_NEWS_LISTS.has(content.infoFrom) &&
        showStatus !== "starred" &&
        !content.filterString?.trim(),
      loadedAt: content.articleListUpdatedAt,
      marks,
      modes: notNewsModes,
    }),
)
export const filteredEntriesState = computed(notNewsProjectionState, ({ visible }) => visible)

// Presentation state is shared by the list, relative actions and reader navigation.
export const duplicateViewState = atom({ scope: null, ids: new Set(), selectionMode: false })
export const duplicateProjectionState = computed(
  [contentState, settingsState, dataState, duplicateViewState, filteredEntriesState],
  (content, settings, data, view, entries) => {
    const identity = createArticleListSnapshotIdentity({
      content,
      settings,
      info: { from: content.infoFrom, id: content.infoId },
      sessionRevision: data.sessionRevision,
    })
    const scope = `${data.sessionRevision}:${identity}:${settings.removeDuplicates}`
    const ids = view.scope === scope ? view.ids : new Set()
    const option =
      view.selectionMode || ["starred", "history"].includes(content.infoFrom)
        ? "none"
        : settings.removeDuplicates
    return { ...projectDuplicates(entries, option, ids), scope, ids }
  },
)
export const displayedEntriesState = computed(
  duplicateProjectionState,
  (projection) => projection.entries,
)
export const toggleDuplicateGroup = (id) => {
  const { scope, ids } = duplicateProjectionState.get()
  const next = new Set(ids)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  duplicateViewState.set({ ...duplicateViewState.get(), scope, ids: next })
}
export const setDuplicateSelectionMode = (selectionMode) => {
  if (duplicateViewState.get().selectionMode !== selectionMode) {
    duplicateViewState.set({ ...duplicateViewState.get(), selectionMode })
  }
}

// The counts arrive after the first stories, or not at all: until then a list has no number to show,
// and "0 unread" over a full list would be wrong. The header leaves out a negative count.
const COUNT_PENDING = -1

const isCountPending = ({ infoFrom, infoId }, { knownCounts, unreadInfo }, showStatus) => {
  if (infoFrom === "starred") {
    return !knownCounts[showStatus === "unread" ? "unreadStarredCount" : "starredCount"]
  }
  if (infoFrom === "history") {
    return !knownCounts.historyCount
  }
  if (showStatus !== "unread") {
    return false
  }
  if (infoFrom === "today") {
    return !knownCounts.unreadTodayCount
  }
  if (infoFrom === "feed") {
    return Boolean(infoId) && !knownCounts.unreadInfo && unreadInfo[infoId] === undefined
  }
  return (
    (infoFrom === "all" || (infoFrom === "category" && Boolean(infoId))) && !knownCounts.unreadInfo
  )
}

const serverCountState = computed(
  [contentState, dataState, unreadTotalState, settingsState, feedsState, visibleFeedsState],
  (content, data, unreadTotal, settings, feeds, visibleFeeds) => {
    const { infoFrom, total } = content
    const { showStatus } = settings

    // Search and non-"today" date filters use query totals, not unfiltered sidebar counts.
    if (hasArticleListFilters(content)) {
      return total
    }
    if (isCountPending(content, data, showStatus)) {
      return COUNT_PENDING
    }
    const { unreadStarredCount, unreadTodayCount, historyCount, starredCount } = data

    if (infoFrom === "starred") {
      return showStatus === "unread" ? unreadStarredCount : starredCount
    }

    if (infoFrom === "history") {
      return historyCount
    }

    if (showStatus === "unread") {
      switch (infoFrom) {
        case "all": {
          return unreadTotal
        }
        case "today": {
          return unreadTodayCount
        }
        case "feed": {
          // Not from the feed itself: its list may answer before the sources do.
          const id = content.infoId
          return id ? (data.unreadInfo[id] ?? 0) : total
        }
        case "category": {
          const id = content.infoId
          if (id) {
            const sourceFeeds = isEntryScopeFullyVisible("category", id) ? feeds : visibleFeeds
            const feedsInCategory = sourceFeeds.filter((feed) => feed.category.id === Number(id))
            return feedsInCategory.reduce((acc, feed) => acc + feed.unreadCount, 0)
          }
          return total
        }
      }
    }

    return total
  },
)

// The server count minus the loaded entries that mutes or the reader's choice for what is not news
// hide; entries not loaded yet cannot be matched, so the count may still include some until they
// load. What is only gathered at the end of the list still counts.
export const dynamicCountState = computed(
  [serverCountState, mutedProjectionState, notNewsProjectionState, settingsState],
  (count, muted, notNews, { showStatus }) => {
    const hidden = [...muted.hidden, ...notNews.hidden]
    const hiddenCount =
      showStatus === "unread"
        ? hidden.filter(({ entry }) => entry.status === "unread").length
        : hidden.length
    return count === COUNT_PENDING ? COUNT_PENDING : Math.max(0, count - hiddenCount)
  },
)

export const setActiveContent = (updater) => {
  const state = contentState.get()
  const nextActiveContent = typeof updater === "function" ? updater(state.activeContent) : updater
  if (Object.is(state.activeContent, nextActiveContent)) {
    return
  }

  const activeEntryChanged = state.activeContent?.id !== nextActiveContent?.id
  contentState.set({
    ...state,
    activeContent: nextActiveContent,
    isOriginalContentFetched: activeEntryChanged ? false : state.isOriginalContentFetched,
    isFetchedContentSaved: activeEntryChanged ? false : state.isFetchedContentSaved,
    storedContent: activeEntryChanged ? null : state.storedContent,
  })
}
export const setArticleListError = createSetter(contentState, "articleListError")
export const setArticleListErrorCategory = createSetter(contentState, "articleListErrorCategory")
export const incrementArticleListSnapshotRevision = () =>
  contentState.setKey(
    "articleListSnapshotRevision",
    (contentState.get().articleListSnapshotRevision ?? 0) + 1,
  )
export const commitArticleListSnapshot = ({
  entries: nextEntries,
  loadMoreVisible,
  snapshotIdentity,
  temporalPaginationState,
  total,
}) => {
  const current = contentState.get()

  contentState.set({
    ...current,
    articleListSnapshotIdentity: snapshotIdentity,
    articleListSnapshotRevision: (current.articleListSnapshotRevision ?? 0) + 1,
    articleListUpdatedAt: Date.now(),
    entries: nextEntries,
    loadMoreVisible,
    temporalPaginationState,
    total,
  })
}
export const clearArticleListSnapshot = () => {
  const current = contentState.get()
  contentState.set({
    ...current,
    articleListSnapshotIdentity: null,
    entries: [],
    loadMoreVisible: false,
    temporalPaginationState: null,
    total: 0,
  })
}
export const setEntries = createSetter(contentState, "entries")
export const setHomePaginationBoundary = createSetter(contentState, "homePaginationBoundary")
export const setTemporalPaginationState = createSetter(contentState, "temporalPaginationState")
export const reconcileArticleListFilters = ({ filterDate, filterString }) => {
  const current = contentState.get()
  const nextFilterDate = filterDate ?? null
  const nextFilterString = filterString ?? ""
  if (current.filterDate === nextFilterDate && current.filterString === nextFilterString) {
    return false
  }

  contentState.set({
    ...current,
    filterDate: nextFilterDate,
    filterString: nextFilterString,
  })
  return true
}
export const setFilterDate = (filterDate) => {
  const { infoFrom } = contentState.get()
  contentState.setKey(
    "filterDate",
    ["home", "today"].includes(infoFrom) ? null : (filterDate ?? null),
  )
}
export const setFilterString = createSetter(contentState, "filterString")
export const setArticleListSource = ({ from, id }) => {
  const current = contentState.get()
  const nextScope = {
    from: from ?? "all",
    id: id ?? null,
    showStatus: settingsState.get().showStatus,
  }
  const previousScope = {
    from: current.infoFrom,
    id: current.infoId,
    showStatus: settingsState.get().showStatus,
  }
  const filters = reconcileArticleListFilterScope({
    previousScope,
    nextScope,
    filterDate: current.filterDate,
    filterString: current.filterString,
  })

  if (
    current.infoFrom === nextScope.from &&
    String(current.infoId ?? "") === String(nextScope.id ?? "") &&
    current.filterDate === filters.filterDate &&
    current.filterString === filters.filterString
  ) {
    return false
  }

  contentState.set({
    ...current,
    infoFrom: nextScope.from,
    infoId: nextScope.id,
    homePaginationBoundary:
      current.infoFrom === "home" && nextScope.from === "home"
        ? current.homePaginationBoundary
        : null,
    temporalPaginationState: null,
    filterDate: filters.filterDate,
    filterString: filters.filterString,
  })
  return true
}
export const setIsArticleListReady = createSetter(contentState, "isArticleListReady")
export const setIsArticleLoading = createSetter(contentState, "isArticleLoading")
const setOriginalContentRequestTokens = createSetter(contentState, "originalContentRequestTokens")

/**
 * Shows content fetched on demand in the open article, the one copy every Reader tool reads.
 * Content Miniflux saved also replaces the list copy, so reopening the article shows it again.
 * Content it did not save keeps the stored body aside: it is what the AI reads from Miniflux.
 */
export const applyFetchedContent = (entryId, { content, reading_time: readingTime }, { saved }) => {
  const state = contentState.get()
  const { activeContent } = state
  if (activeContent?.id !== entryId) {
    return false
  }

  const fetched = { content, headings: extractHeadings(content), reading_time: readingTime }
  const storedContent =
    state.storedContent ??
    (state.isOriginalContentFetched
      ? null
      : {
          content: activeContent.content,
          headings: activeContent.headings,
          reading_time: activeContent.reading_time,
        })
  contentState.set({
    ...state,
    activeContent: {
      ...activeContent,
      ...fetched,
      reading_time: readingTime ?? activeContent.reading_time,
    },
    entries: saved ? withFetchedContent(state.entries, entryId, fetched) : state.entries,
    isOriginalContentFetched: true,
    isFetchedContentSaved: saved === true,
    storedContent: saved ? null : storedContent,
  })
  return true
}

export const acquireOriginalContentRequest = (entryId) => {
  const { originalContentRequestTokens: requestTokens } = contentState.get()
  if (Object.hasOwn(requestTokens, entryId)) {
    return null
  }

  const requestToken = Symbol()
  setOriginalContentRequestTokens({ ...requestTokens, [entryId]: requestToken })
  return requestToken
}

export const isOriginalContentRequestCurrent = (entryId, requestToken) => {
  const { originalContentRequestTokens: requestTokens } = contentState.get()
  return Object.hasOwn(requestTokens, entryId) && requestTokens[entryId] === requestToken
}

export const releaseOriginalContentRequest = (entryId, requestToken) => {
  const { originalContentRequestTokens: requestTokens } = contentState.get()
  if (!Object.hasOwn(requestTokens, entryId) || requestTokens[entryId] !== requestToken) {
    return
  }

  const remainingRequestTokens = { ...requestTokens }
  delete remainingRequestTokens[entryId]
  setOriginalContentRequestTokens(remainingRequestTokens)
}

export const setLoadMoreError = createSetter(contentState, "loadMoreError")
export const setLoadMoreVisible = createSetter(contentState, "loadMoreVisible")
export const setTotal = createSetter(contentState, "total")
export const resetContent = () => contentState.set(defaultValue)

const isFeedInCurrentArticleList = (feed, { infoFrom, infoId }) => {
  switch (infoFrom) {
    case "all":
    case "today": {
      return true
    }
    case "feed": {
      return Number(feed.id ?? feed.key) === Number(infoId)
    }
    case "category": {
      return Number(feed.category?.id) === Number(infoId)
    }
    default: {
      return false
    }
  }
}

export const invalidateArticleList = () => {
  const { articleListRevision } = contentState.get()
  contentState.setKey("articleListRevision", (articleListRevision ?? 0) + 1)
}

export const invalidateArticleListForFeed = (feed) => {
  if (isFeedInCurrentArticleList(feed, contentState.get())) {
    invalidateArticleList()
  }
}
