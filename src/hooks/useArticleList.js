import { useStore } from "@nanostores/react"
import dayjs from "dayjs"
import { useCallback, useEffect, useLayoutEffect, useRef } from "react"
import { useLocation } from "react-router"

import useActiveSmartViewSync from "@/hooks/useActiveSmartViewSync"
import {
  clearArticleListSnapshot,
  commitArticleListSnapshot,
  commitHomeSnapshot,
  contentState,
  reconcileArticleListFilters,
  setArticleListError,
  setArticleListErrorCategory,
  setArticleListSource,
  setEntries,
  setIsArticleListReady,
  setListDay,
  setLoadMoreError,
  setLoadMoreVisible,
  setSearchStatus,
  setTotal,
} from "@/store/contentState"
import {
  clearVisibleUnreadCounts,
  dataState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
  setHistoryCount,
  setStarredCount,
  setUnreadInfo,
  setUnreadStarredCount,
  setUnreadTodayCount,
} from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import {
  articleListRequestSettingsState,
  settingsState,
  syncStarredStatus,
} from "@/store/settingsState"
import { beginSmartViewSession } from "@/store/smartViewActions"
import { pendingSmartViewState } from "@/store/smartViewsState"
import { reconcileArticleListFilterScope } from "@/utils/article-list-filter-scope"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import resolveCurrentArticleListRequest from "@/utils/article-list-request-result"
import { createArticleListSearchScopeKey } from "@/utils/article-list-search-scope"
import createArticleListSnapshotIdentity from "@/utils/article-list-snapshot-identity"
import { resolveArticleListStatus } from "@/utils/article-list-status"
import subscribeArticleListTotalRefresh from "@/utils/article-list-total-refresh"
import {
  getEntryMutationSnapshot,
  isEntryMutationSnapshotCurrent,
  waitForEntryMutations,
} from "@/utils/entry-mutation-state"
import prepareEntry from "@/utils/entry-presentation"
import {
  createHomePaginationBoundary,
  deduplicateHomeEntriesById,
  mergeHomeSessionEntries,
} from "@/utils/home-editorial-session"
import { getHomeIdentityKey } from "@/utils/home-page"
import { getRequestErrorCategory, getSafeRequestErrorDetails } from "@/utils/safe-request-error"
import { getSmartViewRestoredStatus, smartViewRestorationState } from "@/utils/smart-views"
import { tabPlaces } from "@/utils/tab-place"
import {
  createTemporalPaginationState,
  getArticleListTemporalSortProperty,
} from "@/utils/temporal-tie-drain"
import {
  getHiddenFeedSignature,
  shouldReconcileEmptyUnreadAll,
} from "@/utils/unread-count-reconcile"

const handleResponses = (
  response,
  isHome,
  preserveHomeSession = false,
  homePaginationSession = null,
  temporalPaginationSession = null,
  articleListSnapshotIdentity = null,
) => {
  const isValidResponse =
    Array.isArray(response?.entries) && Number.isFinite(response?.total) && response.total >= 0
  if (!isValidResponse) {
    throw new TypeError("Invalid entries response")
  }

  contentState.setKey("hasSkipped", Boolean(response.skippedCount))
  const canonicalEntries = response.entries.map((entry) => prepareEntry(entry))
  const homeEntries = isHome ? deduplicateHomeEntriesById(canonicalEntries) : canonicalEntries
  const preparedEntries =
    isHome && preserveHomeSession
      ? mergeHomeSessionEntries(contentState.get().entries, homeEntries)
      : homeEntries
  const loadMoreVisible = (response.consumedCount ?? canonicalEntries.length) < response.total
  if (isHome) {
    commitHomeSnapshot({
      entries: preparedEntries,
      homePaginationBoundary: {
        ...homePaginationSession,
        ...createHomePaginationBoundary({
          entries:
            response.paginationEntries?.filter((entry) => entry.published_at) ?? canonicalEntries,
          consumedCount: response.consumedCount,
          total: response.total,
          pageSize: homePaginationSession?.pageSize,
        }),
      },
      isOffline: Boolean(response.offline),
      loadMoreVisible,
      total: response.total,
    })
  } else {
    commitArticleListSnapshot({
      entries: preparedEntries,
      loadMoreVisible,
      snapshotIdentity: articleListSnapshotIdentity,
      temporalPaginationState: createTemporalPaginationState({
        entries:
          response.paginationEntries?.filter(
            (entry) => entry[temporalPaginationSession.sortProperty],
          ) ?? response.entries,
        consumedCount: response.consumedCount,
        total: response.total,
        ...temporalPaginationSession,
        snapshotRevision: contentState.get().articleListSnapshotRevision + 1,
      }),
      total: response.total,
    })
  }
}

const useArticleList = (source, sourceId, getEntries, tabVisit) => {
  useActiveSmartViewSync()
  const contentSnapshot = useStore(contentState, {
    keys: [
      "articleListRevision",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "searchStatus",
    ],
  })
  const settingsSnapshot = useStore(articleListRequestSettingsState)
  const pendingSmartView = useStore(pendingSmartViewState)
  const location = useLocation()
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const automaticRequestKey = createArticleListRequestKey({
    content: contentSnapshot,
    settings: settingsSnapshot,
    info: { from: source, id: sourceId },
    sessionRevision,
  })
  // The search scope is the place only: a change of status keeps the query.
  const searchScope = { from: source, id: sourceId }
  const searchScopeKey = createArticleListSearchScopeKey(searchScope)

  const committedHomeSnapshot = useRef(null)
  const latestRequestId = useRef(0)
  const loadingRequestKey = useRef(null)
  const currentRequestKey = useRef(null)
  const previousFilterScopeRef = useRef({
    from: contentSnapshot.infoFrom,
    id: contentSnapshot.infoId,
  })

  useLayoutEffect(() => {
    // Starred opens with All even when other views show unread only (in memory only).
    syncStarredStatus(source)
    const content = contentState.get()
    const nextScope = { from: source, id: sourceId }
    const transition = reconcileArticleListFilterScope({
      previousScope: previousFilterScopeRef.current,
      nextScope,
      filterDate: content.filterDate,
      filterString: content.filterString,
    })

    previousFilterScopeRef.current = nextScope
    const restoration = smartViewRestorationState(
      pendingSmartView,
      getHomeIdentityKey(homeIdentityState.get()),
      sessionRevision,
      location.pathname,
      source,
      sourceId,
    )
    if (restoration === "cancel") {
      pendingSmartViewState.set(null)
    } else if (restoration === "restore") {
      const { view } = pendingSmartView
      previousFilterScopeRef.current = nextScope
      beginSmartViewSession({
        key: pendingSmartView.key,
        view,
        sessionRevision: pendingSmartView.sessionRevision,
      })
      setArticleListSource({ from: source, id: sourceId })
      reconcileArticleListFilters({
        filterDate: pendingSmartView.view.filterDate,
        filterString: pendingSmartView.view.query,
      })
      // A view with a search keeps its own status: the one it was saved with.
      if (pendingSmartView.view.query.trim()) {
        setSearchStatus(getSmartViewRestoredStatus(view))
      }
      pendingSmartViewState.set(null)
      return
    }
    // A list taken back for its tab comes with its filters.
    if (
      !tabVisit.get("resumedKey") &&
      (transition.filterDate !== content.filterDate ||
        transition.filterString !== content.filterString)
    ) {
      reconcileArticleListFilters(transition)
    }
  }, [
    pendingSmartView,
    searchScopeKey,
    settingsSnapshot.showStatus,
    source,
    sourceId,
    sessionRevision,
    location.pathname,
    tabVisit,
  ])

  useLayoutEffect(() => {
    // A list just taken back is in the store and not yet in this render.
    const resumedKey = tabVisit.get("resumedKey")
    const requestKey = resumedKey
      ? createArticleListRequestKey({
          content: contentState.get(),
          settings: settingsState.get(),
          info: { from: source, id: sourceId },
          sessionRevision,
        })
      : automaticRequestKey
    if (currentRequestKey.current === requestKey) {
      return
    }

    currentRequestKey.current = requestKey
    if (requestKey === resumedKey) {
      // Home goes on adding to the edition it had.
      if (source === "home") {
        const { pageSize, showHiddenFeeds } = settingsState.get()
        committedHomeSnapshot.current = { requestKey, sessionRevision, pageSize, showHiddenFeeds }
      }
      return
    }
    tabVisit.set({ resumedKey: null, place: null })
    setArticleListError(false)
    setArticleListErrorCategory(null)
    setLoadMoreError(false)
    setIsArticleListReady(false)
  }, [automaticRequestKey, sessionRevision, source, sourceId, tabVisit])

  const fetchArticleList = useCallback(async () => {
    const content = contentState.get()
    const settings = settingsState.get()
    const info = { from: source, id: sourceId }
    const requestSessionRevision = getDataSessionRevision()
    const requestKey = createArticleListRequestKey({
      content,
      settings,
      info,
      sessionRevision: requestSessionRevision,
    })
    const articleListSnapshotIdentity = createArticleListSnapshotIdentity({
      content,
      settings,
      info,
      sessionRevision: requestSessionRevision,
    })
    const loadingKey = `${requestSessionRevision}:${requestKey}`
    const hiddenFeedSignatureAtRequest = getHiddenFeedSignature(globallyHiddenFeedIdsState.get())

    if (loadingRequestKey.current === loadingKey) {
      return
    }

    tabVisit.set({ loaded: null })
    loadingRequestKey.current = loadingKey
    const requestId = ++latestRequestId.current
    const isRequestSessionCurrent = () => requestSessionRevision === getDataSessionRevision()
    const isLatestRequest = () =>
      requestId === latestRequestId.current &&
      requestKey === currentRequestKey.current &&
      requestKey ===
        createArticleListRequestKey({
          content: contentState.get(),
          settings: settingsState.get(),
          info,
          sessionRevision: getDataSessionRevision(),
        })

    setArticleListError(false)
    setArticleListErrorCategory(null)
    setLoadMoreError(false)
    setIsArticleListReady(false)

    try {
      const filterParams = content.filterString ? { search: content.filterString } : {}

      let response
      let shouldRetry
      do {
        const mutationSnapshot = getEntryMutationSnapshot()
        if (mutationSnapshot.pendingRequests > 0) {
          const canContinue = await waitForEntryMutations(mutationSnapshot)
          if (!canContinue || !isLatestRequest() || !isRequestSessionCurrent()) {
            return
          }
          shouldRetry = true
          continue
        }

        setListDay(dayjs().format("YYYY-MM-DD"))
        if (source === "home") {
          response = await getEntries({ pageSize: settings.pageSize })
        } else {
          // The list asks with the status of the list now: a search has one of its own.
          switch (resolveArticleListStatus(content, settings.showStatus)) {
            case "starred": {
              response = await getEntries(null, true, filterParams)
              break
            }
            case "unread": {
              response = await getEntries("unread", false, filterParams)
              break
            }
            default: {
              response = await getEntries(null, false, filterParams)
              break
            }
          }
        }

        const result = resolveCurrentArticleListRequest(
          response,
          () => isLatestRequest() && isRequestSessionCurrent(),
        )
        if (!result.current) {
          return
        }

        shouldRetry = !isEntryMutationSnapshotCurrent(mutationSnapshot)
        if (shouldRetry) {
          const canRetry = await waitForEntryMutations(mutationSnapshot)
          if (!canRetry || !isLatestRequest() || !isRequestSessionCurrent()) {
            return
          }
        }
      } while (shouldRetry)

      const previousHomeSnapshot = committedHomeSnapshot.current
      const preservesHomeSession =
        source === "home" &&
        previousHomeSnapshot?.requestKey === requestKey &&
        previousHomeSnapshot.sessionRevision === requestSessionRevision &&
        previousHomeSnapshot.pageSize === settings.pageSize &&
        previousHomeSnapshot.showHiddenFeeds === settings.showHiddenFeeds
      handleResponses(
        response,
        source === "home",
        preservesHomeSession,
        {
          requestKey,
          sessionRevision: requestSessionRevision,
          pageSize: settings.pageSize,
        },
        {
          orderDirection: settings.orderDirection,
          pageSize: settings.pageSize,
          requestKey,
          sessionRevision: requestSessionRevision,
          sortProperty: getArticleListTemporalSortProperty(source, settings.orderBy),
        },
        articleListSnapshotIdentity,
      )
      tabVisit.set({ loaded: { requestKey, stamp: tabPlaces.stamp() } })
      if (source === "home") {
        committedHomeSnapshot.current = {
          requestKey,
          sessionRevision: requestSessionRevision,
          pageSize: settings.pageSize,
          showHiddenFeeds: settings.showHiddenFeeds,
        }
      }

      // An offline answer counts only the saved articles, so it must not replace server counts.
      if (!response.offline && !hasArticleListFilters({ ...content, infoFrom: source })) {
        switch (source) {
          case "feed": {
            if (settings.showStatus === "unread") {
              setUnreadInfo((previous) => ({
                ...previous,
                [Number(sourceId)]: response.total,
              }))
            }
            break
          }
          case "history": {
            setHistoryCount(response.total)
            break
          }
          case "starred": {
            if (settings.showStatus === "unread") {
              setUnreadStarredCount(response.total)
            } else {
              setStarredCount(response.total)
            }
            break
          }
          case "today": {
            if (settings.showStatus === "unread") {
              setUnreadTodayCount(response.total)
            }
            break
          }
          case "all": {
            // Its header count is the sum of the per-feed counters, which only a counters refresh
            // rewrites: an empty Unread answer must not sit next to a stale non-zero count.
            if (
              shouldReconcileEmptyUnreadAll({
                source,
                showStatus: settings.showStatus,
                total: response.total,
                offline: response.offline,
                filterString: content.filterString,
                filterDate: content.filterDate,
                // The automatic request is always the first page.
                offset: 0,
                isCurrent: isLatestRequest() && isRequestSessionCurrent(),
                showHiddenFeeds: settings.showHiddenFeeds,
                catalogReady: dataState.get().loadState.catalog.hasSnapshot,
                hiddenFeedSignatureAtRequest,
                hiddenFeedSignatureNow: getHiddenFeedSignature(globallyHiddenFeedIdsState.get()),
              })
            ) {
              clearVisibleUnreadCounts()
            }
            break
          }
        }
      }
    } catch (error) {
      if (!isLatestRequest() || !isRequestSessionCurrent()) {
        return
      }

      console.error("Error fetching articles:", getSafeRequestErrorDetails(error, "article-list"))
      const snapshot = committedHomeSnapshot.current
      const preservesHomeSnapshot =
        source === "home" &&
        snapshot?.sessionRevision === requestSessionRevision &&
        snapshot.pageSize === settings.pageSize &&
        snapshot.showHiddenFeeds === settings.showHiddenFeeds
      const preservesNonHomeSnapshot =
        source !== "home" &&
        articleListSnapshotIdentity !== null &&
        contentState.get().articleListSnapshotIdentity === articleListSnapshotIdentity
      if (!preservesHomeSnapshot && !preservesNonHomeSnapshot) {
        contentState.setKey("hasSkipped", false)
        if (source === "home") {
          setEntries([])
          setTotal(0)
          setLoadMoreVisible(false)
        } else {
          clearArticleListSnapshot()
        }
      }
      setArticleListError(true)
      setArticleListErrorCategory(getRequestErrorCategory(error))
    } finally {
      if (requestId === latestRequestId.current && loadingRequestKey.current === loadingKey) {
        loadingRequestKey.current = null
      }
      if (isLatestRequest() && isRequestSessionCurrent()) {
        setIsArticleListReady(true)
      }
    }
  }, [getEntries, source, sourceId, tabVisit])

  useEffect(() => {
    // The existing list owner also owns Home's guarded canonical count reconciliation.
    // Task 2's Home skip lived here, so subscribing here preserves its request/session lifecycle.
    return subscribeArticleListTotalRefresh(getEntries, { from: source, id: sourceId })
  }, [automaticRequestKey, getEntries, source, sourceId])

  useEffect(() => {
    const resumedKey = tabVisit.get("resumedKey")
    // Nothing to ask for a list taken back, nor for a render from before it.
    if (
      !resumedKey ||
      (currentRequestKey.current === automaticRequestKey && resumedKey !== automaticRequestKey)
    ) {
      void fetchArticleList()
    }

    return () => {
      latestRequestId.current += 1
      loadingRequestKey.current = null
    }
  }, [automaticRequestKey, fetchArticleList, tabVisit])

  return { fetchArticleList }
}

export default useArticleList
