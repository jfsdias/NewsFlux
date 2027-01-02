import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback, useMemo, useState } from "react"

import { getCategoryEntries, getFeedEntries } from "@/apis"
import useContentContext from "@/hooks/useContentContext"
import { polyglotState } from "@/hooks/useLanguage"
import {
  contentState,
  setArticleListSource,
  setEntries,
  setHomePaginationBoundary,
  setLoadMoreVisible,
  setTotal,
} from "@/store/contentState"
import {
  dataState,
  getDataSessionRevision,
  isEntryScopeFullyVisible,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { visibleEntriesState } from "@/store/feedTriageState"
import { settingsState } from "@/store/settingsState"
import { openCardIdState } from "@/store/storyCopiesState"
import buildArticleListRequestKey from "@/utils/article-list-request-key"
import { resolveArticleListStatus } from "@/utils/article-list-status"
import { get24HoursAgoTimestamp } from "@/utils/date"
import prepareEntry from "@/utils/entry-presentation"
import { getHomePaginationBoundary } from "@/utils/home-editorial-session"
import { announcePageScroll } from "@/utils/page-scroll"
import {
  appendReaderPageEntries,
  buildReaderPageRequest,
  createReaderNavigationOperationGate,
  getReaderSourceHopQuery,
  hasReaderPaginationContinuation,
  resolveReaderNavigation,
} from "@/utils/reader-navigation"
import { getNextUnreadSources } from "@/utils/source-navigation"

const idsEqual = (left, right) => String(left) === String(right)
const EMPTY_PROVEN_ENDS = new Set()

const useReaderNavigation = ({ source, sourceId, getEntries, homeProjection }) => {
  const { entryListRef, handleEntryClick } = useContentContext()
  const content = useStore(contentState)
  const settings = useStore(settingsState)
  const displayedEntries = useStore(visibleEntriesState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const { polyglot } = useStore(polyglotState)
  const [operationGate] = useState(() => createReaderNavigationOperationGate())
  const [isResolving, setIsResolving] = useState(false)
  const [provenEndState, setProvenEndState] = useState({
    identity: null,
    values: EMPTY_PROVEN_ENDS,
  })

  const listRequestKey = buildArticleListRequestKey({
    content,
    settings,
    info: { from: source, id: sourceId },
    sessionRevision,
  })
  const sequenceIds = useMemo(() => {
    if (source === "home") {
      if (homeProjection?.requestKey !== listRequestKey) {
        return []
      }
      return [...homeProjection.highlightIds, ...homeProjection.recentIds]
    }
    return displayedEntries.map(({ id }) => id)
  }, [displayedEntries, homeProjection, listRequestKey, source])
  const openCardId = useStore(openCardIdState)
  const activeSequenceIndex = sequenceIds.findIndex((id) => idsEqual(id, openCardId))
  const navigationIdentity = JSON.stringify([
    listRequestKey,
    content.activeContent?.id,
    sequenceIds,
  ])
  const provenEnds =
    provenEndState.identity === navigationIdentity ? provenEndState.values : EMPTY_PROVEN_ENDS

  const canContinue = useCallback(
    (direction, context = {}) => {
      if (direction !== "next") {
        return false
      }
      const latest = contentState.get()
      if (source === "home" || (latest.hasSkipped && !Number.isFinite(context.total))) {
        return Boolean(latest.loadMoreVisible)
      }
      const total = context.total ?? latest.total
      const paginationEntries = context.paginationEntries ?? context.entries ?? latest.entries
      return Number.isFinite(total)
        ? // Skipped slots were consumed from the server's total but never reach the list.
          total > paginationEntries.length + (context.skippedCount ?? 0)
        : Boolean(latest.loadMoreVisible)
    },
    [source],
  )

  const isOperationCurrent = useCallback(
    ({ entryId, requestKey, revision }) => {
      const latest = contentState.get()
      return (
        revision === getDataSessionRevision() &&
        requestKey ===
          buildArticleListRequestKey({
            content: latest,
            settings: settingsState.get(),
            info: { from: source, id: sourceId },
            sessionRevision: getDataSessionRevision(),
          }) &&
        latest.infoFrom === source &&
        idsEqual(latest.infoId ?? "", sourceId ?? "") &&
        idsEqual(latest.activeContent?.id, entryId)
      )
    },
    [source, sourceId],
  )

  const fetchPage = useCallback(
    async ({ direction, mode, paginationEntries }) => {
      const latestContent = contentState.get()
      const latestSettings = settingsState.get()
      const request = buildReaderPageRequest({
        source: { from: source, id: sourceId },
        content:
          source === "home" &&
          (latestContent.homePaginationBoundary?.requestKey !== listRequestKey ||
            latestContent.homePaginationBoundary?.sessionRevision !== getDataSessionRevision())
            ? { ...latestContent, homePaginationBoundary: null }
            : latestContent,
        settings: latestSettings,
        entries:
          source === "home" ? latestContent.entries : (paginationEntries ?? latestContent.entries),
        direction,
        mode,
        todayPublishedAfter: source === "today" ? get24HoursAgoTimestamp() : undefined,
      })
      if (source === "home") {
        return getEntries({ pageSize: request.pageSize, cursor: request.cursor })
      }

      const scope = ["feed", "category"].includes(source) ? source : "global"
      const filterParams = {
        ...request.filterParams,
        globally_visible: !isEntryScopeFullyVisible(scope, sourceId),
      }
      return getEntries(request.status, request.starred, filterParams)
    },
    [getEntries, listRequestKey, source, sourceId],
  )

  const appendPage = useCallback(
    ({ entries: pageEntries, direction, sequenceIds: currentSequenceIds, response }) => {
      const latest = contentState.get()
      const appended = appendReaderPageEntries({
        currentEntries: latest.entries,
        pageEntries: pageEntries.map((entry) => prepareEntry(entry)),
        sequenceIds: currentSequenceIds,
        direction,
        source,
        removeDuplicates: settingsState.get().removeDuplicates,
        homeHighlightIds: homeProjection?.highlightIds,
      })
      if (appended.newEntries.length === 0) {
        if (Number.isFinite(response?.total)) {
          setLoadMoreVisible(false)
        }
        return { entries: latest.entries, sequenceIds: currentSequenceIds }
      }

      setEntries(appended.entries)
      if (response?.skippedCount) {
        contentState.setKey("hasSkipped", true)
      }
      if (Number.isFinite(response?.total)) {
        setTotal(response.total)
        setLoadMoreVisible(hasReaderPaginationContinuation(response, settings.pageSize))
      }
      if (source === "home") {
        const requestKey = buildArticleListRequestKey({
          content: latest,
          settings: settingsState.get(),
          info: { from: source, id: sourceId },
          sessionRevision: getDataSessionRevision(),
        })
        setHomePaginationBoundary({
          requestKey,
          sessionRevision: getDataSessionRevision(),
          cursor: getHomePaginationBoundary(pageEntries),
        })
      }
      return {
        entries: appended.entries,
        sequenceIds:
          source === "home" ? appended.sequenceIds : visibleEntriesState.get().map(({ id }) => id),
      }
    },
    [homeProjection?.highlightIds, settings.pageSize, source, sourceId],
  )

  const fetchSourceEntries = useCallback(async (targetSource) => {
    const latestSettings = settingsState.get()
    // The hop to the next source follows the status of the list now: a search has one of its own.
    const query = getReaderSourceHopQuery(
      resolveArticleListStatus(contentState.get(), latestSettings.showStatus),
    )
    const filterParams = {
      order: latestSettings.orderBy,
      direction: latestSettings.orderDirection,
      limit: latestSettings.pageSize,
      globally_visible: !isEntryScopeFullyVisible(targetSource.type, targetSource.id),
    }
    return targetSource.type === "feed"
      ? getFeedEntries(targetSource.id, query.status, query.starred, filterParams)
      : getCategoryEntries(targetSource.id, query.status, query.starred, filterParams)
  }, [])

  const scrollSelectedEntryIntoView = useCallback(
    (entryId) => {
      globalThis.setTimeout(() => {
        const elements = entryListRef.current?.el?.querySelectorAll("[data-entry-id]") ?? []
        const selectedCard = [...elements].find((element) =>
          idsEqual(element.dataset.entryId, entryId),
        )
        announcePageScroll(selectedCard)
        selectedCard?.scrollIntoView({ behavior: "smooth", block: "center" })
      }, 250)
    },
    [entryListRef],
  )

  const navigate = useCallback(
    (direction, mode) => {
      if (!content.activeContent) {
        return Promise.resolve()
      }
      const entryId = content.activeContent.id
      const requestKey = listRequestKey
      const revision = sessionRevision
      const operationIsCurrent = () => isOperationCurrent({ entryId, requestKey, revision })
      const endKey = `${mode}:${direction}`

      if (provenEnds.has(endKey)) {
        return Promise.resolve({ status: "end", reason: "scope-exhausted" })
      }

      return operationGate.run(async () => {
        setIsResolving(true)
        try {
          const resolved = await resolveReaderNavigation({
            activeEntryId: openCardId,
            direction,
            mode,
            source: { from: source, id: sourceId },
            getEntries: () => contentState.get().entries,
            getSequenceIds: () => sequenceIds,
            canContinue,
            fetchPage,
            appendPage,
            isCurrent: operationIsCurrent,
            getNextSources: () =>
              getNextUnreadSources({ type: source, id: sourceId }, categories, feeds),
            fetchSourceEntries,
            showStatus: resolveArticleListStatus(
              contentState.get(),
              settingsState.get().showStatus,
            ),
            prepareTargetEntry: prepareEntry,
          })
          if (resolved.status === "stale") {
            return resolved
          }
          if (resolved.status === "error") {
            Message.error(polyglot?.t("content.entry_unavailable"))
            return resolved
          }
          if (resolved.status === "end") {
            setProvenEndState((previous) => ({
              identity: navigationIdentity,
              values: new Set([
                ...(previous.identity === navigationIdentity ? previous.values : []),
                endKey,
              ]),
            }))
            if (mode === "unread") {
              Message.info(
                polyglot?.t(
                  direction === "previous"
                    ? "actions.no_previous_unread_article"
                    : "actions.no_next_unread_article",
                ),
              )
            } else {
              Message.info(
                polyglot?.t(
                  direction === "previous"
                    ? "actions.no_previous_article"
                    : "actions.no_next_article",
                ),
              )
            }
            return resolved
          }
          if (!operationIsCurrent()) {
            return { status: "stale" }
          }
          if (resolved.targetSource) {
            setArticleListSource({ from: resolved.targetSource.type, id: resolved.targetSource.id })
            handleEntryClick(resolved.entry, {
              basePath: `/${resolved.targetSource.type}/${resolved.targetSource.id}`,
            })
          } else {
            handleEntryClick(resolved.entry)
          }
          scrollSelectedEntryIntoView(resolved.entry.id)
          return resolved
        } finally {
          setIsResolving(false)
        }
      })
    },
    [
      appendPage,
      canContinue,
      categories,
      content.activeContent,
      fetchPage,
      fetchSourceEntries,
      feeds,
      handleEntryClick,
      isOperationCurrent,
      listRequestKey,
      navigationIdentity,
      openCardId,
      operationGate,
      polyglot,
      provenEnds,
      scrollSelectedEntryIntoView,
      sequenceIds,
      sessionRevision,
      source,
      sourceId,
    ],
  )

  const hasLoadedPrevious = activeSequenceIndex > 0
  const hasLoadedNext = activeSequenceIndex >= 0 && activeSequenceIndex < sequenceIds.length - 1
  const canNavigatePrevious = hasLoadedPrevious || canContinue("previous")
  const canNavigateNext = hasLoadedNext || (canContinue("next") && !provenEnds.has("article:next"))

  const findLoadedEntry = (id) =>
    displayedEntries.find((entry) => idsEqual(entry.id, id)) ??
    content.entries.find((entry) => idsEqual(entry.id, id)) ??
    null
  const nextEntry = hasLoadedNext ? findLoadedEntry(sequenceIds[activeSequenceIndex + 1]) : null
  const previousEntry = hasLoadedPrevious
    ? findLoadedEntry(sequenceIds[activeSequenceIndex - 1])
    : null

  return {
    canNavigateNext,
    canNavigatePrevious,
    nextEntry,
    previousEntry,
    isResolving,
    navigateToNextArticle: () => navigate("next", "article"),
    navigateToPreviousArticle: () => navigate("previous", "article"),
    navigateToNextUnreadArticle: () => navigate("next", "unread"),
    navigateToPreviousUnreadArticle: () => navigate("previous", "unread"),
  }
}

export default useReaderNavigation
