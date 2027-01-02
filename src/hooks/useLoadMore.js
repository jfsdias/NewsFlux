import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { atom } from "nanostores"
import { useRef } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import {
  contentState,
  listStatusState,
  setEntries,
  setHomePaginationBoundary,
  setLoadMoreError,
  setLoadMoreVisible,
  setTemporalPaginationState,
} from "@/store/contentState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { articleListRequestSettingsState } from "@/store/settingsState"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import {
  getEntryMutationSnapshot,
  isEntryMutationSnapshotCurrent,
  waitForEntryMutations,
} from "@/utils/entry-mutation-state"
import prepareEntry from "@/utils/entry-presentation"
import {
  createHomePaginationBoundary,
  getHomePaginationBoundary,
  inspectHomeTieDrainPage,
} from "@/utils/home-editorial-session"
import { buildPaginationCursorParams } from "@/utils/pagination-cursor"
import { getSafeRequestErrorDetails } from "@/utils/safe-request-error"
import {
  appendTemporalCanonicalEntries,
  getArticleListTemporalSortProperty,
  getTemporalTieDrainBucketSecond,
  inspectTemporalTieDrainPage,
  isTemporalPaginationStateCurrent,
  sortEntriesByTemporal,
} from "@/utils/temporal-tie-drain"

const getPaginationScope = (content, settings, sessionRevision) => {
  const requestKey = createArticleListRequestKey({ content, settings, sessionRevision })
  const snapshotRevision = content.articleListSnapshotRevision
  return {
    requestKey,
    sessionRevision,
    snapshotRevision,
    scopeKey: JSON.stringify([requestKey, sessionRevision, snapshotRevision]),
  }
}

const loadingMoreState = atom(/** @type {ReturnType<typeof getPaginationScope> | null} */ (null))

const getCurrentPaginationScope = () =>
  getPaginationScope(
    contentState.get(),
    articleListRequestSettingsState.get(),
    getDataSessionRevision(),
  )

const haveSameIds = (left, right) =>
  left.size === right.size && [...left].every((entryId) => right.has(entryId))

const useLoadMore = () => {
  const content = useStore(contentState, {
    keys: [
      "articleListRevision",
      "articleListSnapshotRevision",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "loadMoreError",
      "searchStatus",
    ],
  })
  const { filterString, infoFrom, loadMoreError } = content
  const { polyglot } = useStore(polyglotState)
  const settings = useStore(articleListRequestSettingsState)
  const { pageSize, orderBy, orderDirection } = settings
  // The next page is asked with the status of the list now: a search has one of its own.
  const showStatus = useStore(listStatusState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const { scopeKey } = getPaginationScope(content, settings, sessionRevision)
  const loadingMore = useStore(loadingMoreState)?.scopeKey === scopeKey
  const paginationProgressRef = useRef({
    committedEntryIds: new Set(),
    scopeKey: null,
    seenResponseEntryIds: new Set(),
  })

  const updateEntries = (newEntries) => {
    const currentEntries = contentState.get().entries
    const seenEntryIds = new Set(currentEntries.map((entry) => entry.id))
    const uniqueNewEntries = newEntries.filter(({ id }) => {
      if (seenEntryIds.has(id)) {
        return false
      }

      seenEntryIds.add(id)
      return true
    })
    const combinedEntries = [...currentEntries, ...uniqueNewEntries]
    setEntries(combinedEntries)
  }

  const getFilterParams = (currentEntries, requestKey, sessionRevision) => {
    if (currentEntries.length === 0) {
      return {}
    }

    if (infoFrom === "home") {
      const boundary = contentState.get().homePaginationBoundary
      if (boundary?.requestKey === requestKey && boundary.sessionRevision === sessionRevision) {
        return boundary
      }
      return {
        ...createHomePaginationBoundary({
          entries: currentEntries,
          total: contentState.get().total,
          pageSize,
        }),
      }
    }

    const { temporalPaginationState } = contentState.get()
    if (
      isTemporalPaginationStateCurrent(temporalPaginationState, {
        requestKey,
        sessionRevision,
        snapshotRevision: contentState.get().articleListSnapshotRevision,
      }) &&
      temporalPaginationState.sortProperty === sortProperty
    ) {
      return buildPaginationCursorParams({
        entries: temporalPaginationState.canonicalEntries,
        sortProperty,
        orderDirection: cursorDirection,
      })
    }

    return buildPaginationCursorParams({
      entries: currentEntries,
      sortProperty,
      orderDirection: cursorDirection,
    })
  }

  const sortProperty =
    infoFrom === "home" ? "published_at" : getArticleListTemporalSortProperty(infoFrom, orderBy)
  const cursorDirection = infoFrom === "home" ? "desc" : orderDirection

  const handleLoadMore = async (getEntries) => {
    const request = getCurrentPaginationScope()
    if (request.scopeKey !== scopeKey || loadingMoreState.get()?.scopeKey === scopeKey) {
      return
    }

    const {
      requestKey,
      sessionRevision: requestSessionRevision,
      snapshotRevision: requestSnapshotRevision,
    } = request
    const isCurrentRequest = () =>
      loadingMoreState.get() === request && getCurrentPaginationScope().scopeKey === scopeKey
    const synchronizePaginationProgress = () => {
      const content = contentState.get()
      const { temporalPaginationState } = content
      const hasCurrentTemporalState =
        infoFrom !== "home" &&
        isTemporalPaginationStateCurrent(temporalPaginationState, {
          requestKey,
          sessionRevision: requestSessionRevision,
          snapshotRevision: requestSnapshotRevision,
        })
      const currentEntryIds = new Set(
        hasCurrentTemporalState
          ? temporalPaginationState.canonicalEntryIds
          : content.entries.map(({ id }) => id),
      )
      const paginationProgress = paginationProgressRef.current
      if (
        paginationProgress.scopeKey !== scopeKey ||
        !haveSameIds(paginationProgress.committedEntryIds, currentEntryIds)
      ) {
        paginationProgressRef.current = {
          committedEntryIds: currentEntryIds,
          scopeKey,
          seenResponseEntryIds: new Set(currentEntryIds),
        }
      }
    }

    loadingMoreState.set(request)
    setLoadMoreError(false)

    try {
      let response
      let requestedHomeBoundary = null
      let requestedTemporalTieDrain = null
      let shouldRetry
      do {
        const mutationSnapshot = getEntryMutationSnapshot()
        if (mutationSnapshot.pendingRequests > 0) {
          const canContinue = await waitForEntryMutations(mutationSnapshot)
          if (!canContinue || !isCurrentRequest()) {
            return
          }
          shouldRetry = true
          continue
        }

        synchronizePaginationProgress()
        const { temporalPaginationState } = contentState.get()
        const currentTemporalPaginationState =
          infoFrom !== "home" &&
          isTemporalPaginationStateCurrent(temporalPaginationState, {
            requestKey,
            sessionRevision: requestSessionRevision,
            snapshotRevision: requestSnapshotRevision,
          }) &&
          temporalPaginationState.sortProperty === sortProperty
            ? temporalPaginationState
            : null
        let filterParams
        if (currentTemporalPaginationState?.tieDrain) {
          requestedTemporalTieDrain = currentTemporalPaginationState.tieDrain
          filterParams = {
            ...(filterString && { search: filterString }),
            temporalTieDrain: {
              ...requestedTemporalTieDrain,
              pageSize,
              sortProperty,
            },
          }
        } else {
          filterParams = getFilterParams(
            contentState.get().entries,
            requestKey,
            requestSessionRevision,
          )
          if (infoFrom !== "home" && filterString) {
            filterParams.search = filterString
          }
        }

        if (infoFrom === "starred") {
          response = await getEntries(showStatus === "unread" ? "unread" : null, null, filterParams)
        } else if (infoFrom === "history") {
          response = await getEntries(null, null, filterParams)
        } else {
          if (infoFrom === "home") {
            requestedHomeBoundary = {
              cursor: filterParams.cursor ?? getHomePaginationBoundary(contentState.get().entries),
              tieDrain: filterParams.tieDrain ?? null,
            }
            response = await getEntries({
              pageSize,
              cursor: requestedHomeBoundary.cursor,
              tieDrain: requestedHomeBoundary.tieDrain,
            })
          } else {
            switch (showStatus) {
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
        }

        if (!isCurrentRequest()) {
          return
        }

        shouldRetry = !isEntryMutationSnapshotCurrent(mutationSnapshot)
        if (shouldRetry) {
          const canRetry = await waitForEntryMutations(mutationSnapshot)
          if (!canRetry || !isCurrentRequest()) {
            return
          }
        }
      } while (shouldRetry)

      const isValidResponse =
        Array.isArray(response?.entries) && Number.isFinite(response?.total) && response.total >= 0
      if (!isValidResponse) {
        throw new TypeError("Invalid entries response")
      }

      if (response.skippedCount) {
        contentState.setKey("hasSkipped", true)
      }
      const paginationEntries =
        response.paginationEntries?.filter((entry) => entry[sortProperty]) ?? response.entries
      const progress = paginationProgressRef.current
      const responseEntryIds = new Set(response.entries.map(({ id }) => id))
      const previousTemporalState = contentState.get().temporalPaginationState
      const currentPreviousTemporalState =
        infoFrom !== "home" &&
        isTemporalPaginationStateCurrent(previousTemporalState, {
          requestKey,
          sessionRevision: requestSessionRevision,
          snapshotRevision: requestSnapshotRevision,
        }) &&
        previousTemporalState.sortProperty === sortProperty
          ? previousTemporalState
          : null
      const temporalTieDrainBucketSecond = currentPreviousTemporalState
        ? getTemporalTieDrainBucketSecond({
            entries: paginationEntries,
            consumedCount: response.consumedCount,
            knownEntries: currentPreviousTemporalState.canonicalEntries,
            total: currentPreviousTemporalState.total,
            pageSize,
            sortProperty,
          })
        : null

      if (requestedTemporalTieDrain) {
        const activeTemporalState = contentState.get().temporalPaginationState
        if (
          !isTemporalPaginationStateCurrent(activeTemporalState, {
            requestKey,
            sessionRevision: requestSessionRevision,
            snapshotRevision: requestSnapshotRevision,
          }) ||
          activeTemporalState.tieDrain?.bucketSecond !== requestedTemporalTieDrain.bucketSecond ||
          activeTemporalState.tieDrain?.idCursor !== requestedTemporalTieDrain.idCursor
        ) {
          return
        }

        const tiePage = inspectTemporalTieDrainPage({
          entries: response.entries,
          consumedCount: response.consumedCount,
          paginationEntries,
          bucketSecond: requestedTemporalTieDrain.bucketSecond,
          idCursor: requestedTemporalTieDrain.idCursor,
          pageSize,
          sortProperty,
        })
        if (!tiePage.advances) {
          console.warn("Stopped temporal tie drain because its ID cursor did not advance")
          setLoadMoreError(true)
          return
        }

        const bucketEntries = tiePage.entries.filter(
          ({ id }) => !activeTemporalState.canonicalEntryIds.includes(id),
        )
        if (bucketEntries.length > 0) {
          const combinedEntries = [
            ...contentState.get().entries,
            ...bucketEntries.map((entry) => prepareEntry(entry)),
          ]
          const sortedEntries = sortEntriesByTemporal(
            combinedEntries,
            sortProperty,
            cursorDirection,
          )
          setEntries(sortedEntries)
        }

        const nextTemporalState = appendTemporalCanonicalEntries(
          activeTemporalState,
          tiePage.entries,
        )
        nextTemporalState.tieDrain = tiePage.exhausted
          ? null
          : {
              ...requestedTemporalTieDrain,
              idCursor: tiePage.nextIdCursor,
            }
        setTemporalPaginationState(nextTemporalState)
        for (const entryId of tiePage.entries.map(({ id }) => id)) {
          progress.seenResponseEntryIds.add(entryId)
        }
        progress.committedEntryIds = new Set(nextTemporalState.canonicalEntryIds)
        setLoadMoreVisible(
          !tiePage.exhausted ||
            nextTemporalState.canonicalEntryIds.length < contentState.get().total,
        )
        return
      }

      if (infoFrom === "home" && requestedHomeBoundary?.tieDrain) {
        const activeBoundary = contentState.get().homePaginationBoundary
        if (
          activeBoundary?.requestKey !== requestKey ||
          activeBoundary.sessionRevision !== requestSessionRevision ||
          activeBoundary.tieDrain?.bucketSecond !== requestedHomeBoundary.tieDrain.bucketSecond ||
          activeBoundary.tieDrain?.beforeEntryId !== requestedHomeBoundary.tieDrain.beforeEntryId
        ) {
          return
        }

        const tiePage = inspectHomeTieDrainPage({
          entries: response.entries,
          consumedCount: response.consumedCount,
          paginationEntries,
          bucketSecond: requestedHomeBoundary.tieDrain.bucketSecond,
          beforeEntryId: requestedHomeBoundary.tieDrain.beforeEntryId,
          pageSize,
        })
        if (!tiePage.advances) {
          console.warn("Stopped Home tie drain because its ID cursor did not advance")
          setLoadMoreVisible(false)
          return
        }

        if (tiePage.entries.length > 0) {
          updateEntries(tiePage.entries.map((entry) => prepareEntry(entry)))
        }
        for (const entryId of responseEntryIds) {
          progress.seenResponseEntryIds.add(entryId)
        }
        progress.committedEntryIds = new Set(contentState.get().entries.map(({ id }) => id))

        setHomePaginationBoundary({
          requestKey,
          sessionRevision: requestSessionRevision,
          cursor: requestedHomeBoundary.tieDrain.bucketSecond,
          ...(!tiePage.exhausted && {
            tieDrain: {
              bucketSecond: requestedHomeBoundary.tieDrain.bucketSecond,
              beforeEntryId: tiePage.nextBeforeEntryId,
            },
          }),
        })
        setLoadMoreVisible(
          !tiePage.exhausted || contentState.get().entries.length < contentState.get().total,
        )
        return
      }

      const hasNewResponseEntries = [...responseEntryIds].some(
        (entryId) => !progress.seenResponseEntryIds.has(entryId),
      )
      const homeResponseBoundary =
        infoFrom === "home"
          ? createHomePaginationBoundary({
              entries: paginationEntries,
              consumedCount: response.consumedCount,
              total: response.total,
              pageSize,
            })
          : null
      const homeTieDrainStarted = Boolean(homeResponseBoundary?.tieDrain)

      if (
        response.entries.length > 0 &&
        !hasNewResponseEntries &&
        !homeTieDrainStarted &&
        temporalTieDrainBucketSecond === null
      ) {
        console.warn("Stopped loading more articles because the pagination cursor did not advance")
        setLoadMoreVisible(false)
        return
      }

      if (response.entries.length > 0) {
        const newEntries = response.entries.map((entry) => prepareEntry(entry))
        updateEntries(newEntries)
        if (infoFrom === "home") {
          setHomePaginationBoundary({
            requestKey,
            sessionRevision: requestSessionRevision,
            ...homeResponseBoundary,
          })
        } else {
          const activeTemporalState = contentState.get().temporalPaginationState
          if (
            isTemporalPaginationStateCurrent(activeTemporalState, {
              requestKey,
              sessionRevision: requestSessionRevision,
              snapshotRevision: requestSnapshotRevision,
            }) &&
            activeTemporalState.sortProperty === sortProperty
          ) {
            const nextTemporalState = appendTemporalCanonicalEntries(
              activeTemporalState,
              paginationEntries,
            )
            nextTemporalState.tieDrain =
              temporalTieDrainBucketSecond === null
                ? null
                : { bucketSecond: temporalTieDrainBucketSecond, idCursor: null }
            setTemporalPaginationState(nextTemporalState)
          }
        }
        for (const entryId of responseEntryIds) {
          progress.seenResponseEntryIds.add(entryId)
        }
        const updatedTemporalState = contentState.get().temporalPaginationState
        progress.committedEntryIds = new Set(
          infoFrom !== "home" &&
            isTemporalPaginationStateCurrent(updatedTemporalState, {
              requestKey,
              sessionRevision: requestSessionRevision,
              snapshotRevision: requestSnapshotRevision,
            })
            ? updatedTemporalState.canonicalEntryIds
            : contentState.get().entries.map(({ id }) => id),
        )
      }
      if (homeTieDrainStarted) {
        setLoadMoreVisible(true)
      } else if (
        infoFrom !== "home" &&
        contentState.get().temporalPaginationState?.tieDrain &&
        isTemporalPaginationStateCurrent(contentState.get().temporalPaginationState, {
          requestKey,
          sessionRevision: requestSessionRevision,
          snapshotRevision: requestSnapshotRevision,
        })
      ) {
        setLoadMoreVisible(true)
      } else if (
        response.total <= pageSize ||
        (response.consumedCount ?? response.entries.length) < pageSize
      ) {
        setLoadMoreVisible(false)
      }
    } catch (error) {
      console.error(
        "Error fetching more articles:",
        getSafeRequestErrorDetails(error, "article-list"),
      )
      if (!isCurrentRequest()) {
        return
      }

      setLoadMoreError(true)
      Message.error(polyglot.t("article_list.load_more_error"))
    } finally {
      if (loadingMoreState.get() === request) {
        loadingMoreState.set(null)
      }
    }
  }

  return { handleLoadMore, loadMoreError, loadingMore, scopeKey }
}

export default useLoadMore
