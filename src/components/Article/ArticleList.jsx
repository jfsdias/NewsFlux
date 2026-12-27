import { Button, Divider, Typography } from "@arco-design/web-react"
import {
  IconCheck,
  IconEmpty,
  IconExclamation,
  IconExclamationCircle,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { Virtualizer } from "virtua"

import ArticleEntry from "./ArticleEntry"
import ArticleListItem from "./ArticleListItem"
import ArticleRowCard from "./ArticleRowCard"
import ArticleTileCard from "./ArticleTileCard"
import AsideStories from "./AsideStories"
import EditorialListRow from "./EditorialListRow"
import FeedMagazineItem from "./FeedMagazineItem"
import LoadingCards from "./LoadingCards"
import LoadMoreSentinel from "./LoadMoreSentinel"

import SkippedNotice from "@/components/SkippedNotice"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import FadeTransition from "@/components/ui/FadeTransition"
import StateNotice from "@/components/ui/StateNotice"
import useArticleCardActivation from "@/hooks/useArticleCardActivation"
import useArticleListLayout from "@/hooks/useArticleListLayout"
import useDateLabels from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import useListContinuity from "@/hooks/useListContinuity"
import useListCoverEdge from "@/hooks/useListCoverEdge"
import { LIST_HEADER_INSET_PROPERTY } from "@/hooks/useListHeaderInset"
import useListStartMargin from "@/hooks/useListStartMargin"
import usePullToRefresh from "@/hooks/usePullToRefresh"
import useReadOnScroll from "@/hooks/useReadOnScroll"
import useWindowClass from "@/hooks/useWindowClass"
import articleListEmptyState from "@/store/articleListEmptyState"
import {
  contentState,
  duplicateProjectionState,
  filteredEntriesState,
  setDuplicateSelectionMode,
  toggleDuplicateGroup,
} from "@/store/contentState"
import { dataState } from "@/store/dataState"
import {
  feedTriageProjectionState,
  startFeedTriageRuntime,
  toggleRepeatedGroup,
} from "@/store/feedTriageState"
import { homeIdentityState } from "@/store/homePageState"
import {
  articleListLayoutState,
  articleListRequestSettingsState,
  updateSettings,
} from "@/store/settingsState"
import createArticleListSnapshotIdentity from "@/utils/article-list-snapshot-identity"
import getDuplicateToggleLabel from "@/utils/duplicate-toggle-label"
import { getCoverKey } from "@/utils/feed-magazine"
import { getHomeIdentityKey } from "@/utils/home-page"
import listErrorMessage from "@/utils/list-error-message"

import "./ArticleList.css"

// Realistic initial row sizes avoid remounting the grid with tiny 40px estimates.
const ROW_ESTIMATED_HEIGHTS = { card: 330, column: 148 }
// Rows kept ready past each edge of the screen: about one phone screen. The browser scrolls ahead of
// the script, so with less (300px) a fast flick on a phone reached the end of the ready rows and
// showed empty space. Rows only mount earlier: opening a list takes the same time.
const LIST_BUFFER_PX = 900
// The next page is asked for this many screens before the end: a flick covers about one, and a page
// takes most of a second to arrive over the phone's network.
const NEXT_PAGE_SCREENS_AHEAD = 2

const ENTRY_PRESENTERS = {
  card: ArticleTileCard,
  column: ArticleRowCard,
  list: ArticleListItem,
}

// Column rows and Card tiles: the shell class the presenter's CSS hangs off.
const GRID_SHELL_CLASS_NAMES = { card: "tile-card-shell", column: "row-card-shell" }

const EMPTY_MESSAGE_KEYS = {
  "no-articles": "article_list.no_articles",
  "no-feeds": "article_list.no_feeds",
  "no-filter-results": "article_list.no_filter_results",
  "no-search-results": "article_list.no_search_results",
  "no-starred-articles": "article_list.no_starred_articles",
  "no-unread-articles": "article_list.no_unread_stories",
}

// What an empty list is for, or what to do next. A search or filter names its terms instead.
const getEmptyHintKey = (reason, source, canPullToRefresh) => {
  if (reason === "no-unread-articles") {
    return canPullToRefresh ? "article_list.no_unread_hint" : "article_list.no_unread_hint_short"
  }
  if (reason === "no-starred-articles") {
    return "article_list.no_starred_hint"
  }
  return reason === "no-articles" && source === "history" ? "article_list.no_history_hint" : null
}

const getEmptyStateSummary = ({ date, query, status }, polyglot, formatListDate) => {
  if (!query && !date) {
    return null
  }

  const summaryParts = []
  if (status === "unread") {
    summaryParts.push(polyglot.t("article_list.filter_status_unread"))
  } else if (status === "starred") {
    summaryParts.push(polyglot.t("article_list.filter_status_starred"))
  }
  if (query) {
    summaryParts.push(polyglot.t("search.active_query", { query }))
  }
  if (date) {
    summaryParts.push(formatListDate(date))
  }

  return summaryParts.join(" · ")
}

const handleListKeyDown = (event) => {
  if (
    event.defaultPrevented ||
    event.key !== " " ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  ) {
    return
  }
  if (event.target?.matches?.("a.article-entry[data-entry-id]")) {
    event.preventDefault()
    event.target.click()
  }
}

const ArticleList = forwardRef(
  (
    {
      getEntries,
      handleEntryClick,
      cardsRef,
      refreshArticleList,
      retryArticleList,
      header = null,
      selectionMode = false,
      selectedEntryIds = new Set(),
      selectionBusy = false,
      suppressEmptyState = false,
      onToggleSelection,
      onSelectionCheckboxFocus,
    },
    ref,
  ) => {
    const listState = useStore(contentState, {
      keys: [
        "articleListError",
        "articleListErrorCategory",
        "articleListRevision",
        "articleListSnapshotIdentity",
        "filterDate",
        "filterString",
        "infoFrom",
        "infoId",
        "isArticleListReady",
      ],
    })
    const {
      articleListError,
      articleListErrorCategory,
      isArticleListReady,
      articleListSnapshotIdentity,
    } = listState
    const requestSettings = useStore(articleListRequestSettingsState)
    const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
    const currentSnapshotIdentity = createArticleListSnapshotIdentity({
      content: listState,
      settings: requestSettings,
      info: { from: listState.infoFrom, id: listState.infoId },
      sessionRevision,
    })
    const hasCurrentSnapshot =
      currentSnapshotIdentity !== null && articleListSnapshotIdentity === currentSnapshotIdentity
    const emptyState = useStore(articleListEmptyState)
    const filteredEntries = useStore(filteredEntriesState)
    const projection = useStore(duplicateProjectionState)
    const triage = useStore(feedTriageProjectionState)
    useEffect(() => startFeedTriageRuntime(), [])
    useLayoutEffect(() => {
      setDuplicateSelectionMode(selectionMode)
      return () => setDuplicateSelectionMode(false)
    }, [selectionMode])
    const { polyglot } = useStore(polyglotState)
    const { formatListDate } = useDateLabels()
    const expandedIds = projection.ids
    const toggleGroup = toggleDuplicateGroup
    const groupControl = (entry) => {
      const count = projection.counts.get(entry.id)
      if (!count) {
        return null
      }
      const isExpanded = expandedIds.has(entry.id)
      return (
        <Button
          aria-expanded={isExpanded}
          className="article-duplicates-toggle"
          size="small"
          onClick={() => toggleGroup(entry.id)}
        >
          {getDuplicateToggleLabel(polyglot, { hidden: count - 1, expanded: isExpanded })}
        </Button>
      )
    }
    // Feed triage: repeated articles of one story collapse under their representative entry.
    const repeatedControl = (entry) => {
      const count = triage.counts.get(entry.id)
      if (!count) {
        return null
      }
      const isExpanded = triage.ids.has(entry.id)
      return (
        <Button
          aria-expanded={isExpanded}
          className="article-duplicates-toggle article-repeated-toggle"
          data-entry-id={entry.id}
          data-testid="repeated-toggle"
          size="small"
          onClick={() => toggleRepeatedGroup(entry.id)}
        >
          {isExpanded
            ? polyglot.t("article_list.hide_repeated")
            : polyglot.t("article_list.show_repeated", { smart_count: count - 1 })}
        </Button>
      )
    }
    const articleListLayout = useStore(articleListLayoutState)
    const articleActivation = useArticleCardActivation(handleEntryClick)
    const { observeRead, suspendReadOnScroll, resumeReadOnScroll } = useReadOnScroll(
      cardsRef,
      triage.entries,
    )
    const isWaitingForCatalog = emptyState?.phase === "waiting-for-catalog"
    const showEmptyState = emptyState?.phase === "empty"
    const canRenderResults =
      hasCurrentSnapshot || (isArticleListReady && !articleListError && !isWaitingForCatalog)
    const showStaleRefreshError = hasCurrentSnapshot && isArticleListReady && articleListError
    const showBlockingError = !hasCurrentSnapshot && isArticleListReady && articleListError
    const emptyMessageKey = EMPTY_MESSAGE_KEYS[emptyState?.reason] ?? "article_list.no_articles"
    const emptySummary = showEmptyState
      ? getEmptyStateSummary(emptyState.filters, polyglot, formatListDate)
      : null
    // The unread filter hid every article: one tap shows them all.
    const showAllAction = {
      label: polyglot.t("article_list.show_all"),
      onClick: () => updateSettings({ showStatus: "all" }),
    }
    const EntryPresenter = ENTRY_PRESENTERS[articleListLayout] ?? ArticleRowCard
    const isCardLayout = articleListLayout === "card"
    const isGridLayout = isCardLayout || articleListLayout === "column"
    const isEditorialLayout = articleListLayout === "editorial"
    const { isCompact } = useWindowClass()
    // Phones get the touch list chrome (pull to refresh, compact states) with rows or editorial.
    const isCompactRows = isCompact && (articleListLayout === "column" || isEditorialLayout)
    const account = getHomeIdentityKey(useStore(homeIdentityState))
    const continuitySnapshot = createArticleListSnapshotIdentity({
      content: listState,
      settings: requestSettings,
      info: { from: listState.infoFrom, id: listState.infoId },
      sessionRevision: 0,
    })
    const {
      cardColumnCount,
      foldGrid,
      isFoldPaired,
      isMagazine,
      scrollRootRevision,
      handleVirtualizerScroll,
      setScrollRoot,
      toVirtualIndex,
      virtualItems,
      virtualizerKey,
      virtualizerRef,
    } = useArticleListLayout({
      dateField: requestSettings.orderBy,
      entries: triage.entries,
      routeKind: listState.filterString?.trim() ? "search" : listState.infoFrom,
      revision: sessionRevision,
      layout: articleListLayout,
      // A refresh or any change of source, filter or sort starts a new editorial scope.
      scopeKey: `${continuitySnapshot}|${sessionRevision}|${listState.articleListRevision}`,
      scrollRootRef: cardsRef,
    })

    // The rows share the scroller with the header above them: virtua must know where they start,
    // or it takes scrollTop as a position in the list and unmounts rows still under the header.
    const [listElement, setListElement] = useState(null)
    const scrollAreaRef = useRef(null)
    const pendingFocusFrameRef = useRef(null)

    const cancelPendingFocus = useCallback(() => {
      if (pendingFocusFrameRef.current !== null) {
        globalThis.cancelAnimationFrame?.(pendingFocusFrameRef.current)
        pendingFocusFrameRef.current = null
      }
    }, [])

    useEffect(() => cancelPendingFocus, [cancelPendingFocus])

    const focusMountedEntry = useCallback(
      (entryId) => {
        const listRoot = scrollAreaRef.current?.el
        if (!listRoot) {
          return false
        }
        const selector = `a.article-entry[data-entry-id="${CSS.escape(String(entryId))}"]`
        const link = listRoot.querySelector(selector)
        if (!link) {
          return false
        }

        const scroller = scrollAreaRef.current?.getScrollElement?.()
        if (scroller) {
          const row =
            link.closest(".article-entry-card-shell, .article-entry-shell, [role='listitem']") ??
            link
          const rowBox = row.getBoundingClientRect()
          const scrollerBox = scroller.getBoundingClientRect()
          const headerInset =
            Number.parseFloat(
              getComputedStyle(scroller).getPropertyValue(LIST_HEADER_INSET_PROPERTY),
            ) || 0
          const bottomInset = isCompact ? 72 : 12
          if (rowBox.top < scrollerBox.top + headerInset) {
            scroller.scrollTop += rowBox.top - scrollerBox.top - headerInset - 8
          } else if (rowBox.bottom > scrollerBox.bottom - bottomInset) {
            scroller.scrollTop += rowBox.bottom - scrollerBox.bottom + bottomInset
          }
        }

        link.focus({ preventScroll: true })
        return true
      },
      [isCompact],
    )

    const focusEntryById = useCallback(
      (entryId) => {
        cancelPendingFocus()
        if (focusMountedEntry(entryId)) {
          return true
        }

        const entryIndex = triage.entries.findIndex((entry) => String(entry.id) === String(entryId))
        if (entryIndex === -1) {
          return false
        }

        virtualizerRef.current?.scrollToIndex?.(toVirtualIndex(entryIndex), { align: "center" })

        let remainingFrames = 4
        const tryFocus = () => {
          pendingFocusFrameRef.current = null
          if (focusMountedEntry(entryId) || remainingFrames <= 0) {
            return
          }
          remainingFrames -= 1
          pendingFocusFrameRef.current = globalThis.requestAnimationFrame?.(tryFocus) ?? null
        }
        pendingFocusFrameRef.current = globalThis.requestAnimationFrame?.(tryFocus) ?? null
        return true
      },
      [cancelPendingFocus, focusMountedEntry, triage.entries, toVirtualIndex, virtualizerRef],
    )

    useImperativeHandle(
      ref,
      () => ({
        get contentWrapperEl() {
          return scrollAreaRef.current?.contentWrapperEl ?? null
        },
        get el() {
          return scrollAreaRef.current?.el ?? null
        },
        getScrollElement: () => scrollAreaRef.current?.getScrollElement?.() ?? null,
        focusEntryById,
      }),
      [focusEntryById],
    )

    const startMargin = useListStartMargin({
      listElement,
      scrollRootRef: cardsRef,
      scrollRootRevision,
    })

    // The first story's photo opens the list of one source or folder, behind the header.
    const coverKey = isMagazine ? getCoverKey(virtualItems) : null
    useListCoverEdge({ coverKey, listElement, scrollRootRef: cardsRef, scrollRootRevision })
    // The header names the one source of every story.
    const hideSource = (isCompact || isMagazine) && listState.infoFrom === "feed"

    const canPullToRefresh = isCompactRows && !selectionMode && Boolean(refreshArticleList)
    const emptyHintKey = getEmptyHintKey(emptyState?.reason, listState.infoFrom, canPullToRefresh)
    const pullToRefresh = usePullToRefresh({
      enabled: canPullToRefresh,
      onRefresh: () => (isArticleListReady ? refreshArticleList() : undefined),
      scrollRef: cardsRef,
      scrollRootRevision,
    })
    const pullToRefreshLabel = polyglot.t(
      {
        idle: "article_list.pull_to_refresh_pull",
        pulling: "article_list.pull_to_refresh_pull",
        ready: "article_list.pull_to_refresh_release",
        refreshing: "article_list.pull_to_refresh_refreshing",
      }[pullToRefresh.phase],
    )

    const continuity = useListContinuity({
      account,
      snapshot: continuitySnapshot,
      ready: hasCurrentSnapshot && isArticleListReady,
      entries: triage.entries,
      toVirtualIndex,
      scrollRef: cardsRef,
      scrollRootRevision,
      virtualizerRef,
      suspendReadOnScroll,
      resumeReadOnScroll,
    })

    const foldStyle = foldGrid
      ? { "--list-fold-left": `${foldGrid.left}px`, "--list-fold-gap": `${foldGrid.gap}px` }
      : {}
    const gridRowStyle = {
      "--article-card-grid-columns": cardColumnCount,
      ...(foldGrid && cardColumnCount === 2 ? foldStyle : {}),
    }

    const renderListEntry = (entry) => (
      <>
        <ArticleEntry
          articleActivation={articleActivation}
          bulkSelected={selectedEntryIds.has(entry.id)}
          entry={entry}
          hideSource={hideSource}
          layout={articleListLayout}
          observeRead={observeRead}
          presenter={EntryPresenter}
          selectionDisabled={selectionBusy}
          selectionMode={selectionMode}
          onSelectionCheckboxFocus={onSelectionCheckboxFocus}
          onToggleSelection={onToggleSelection}
        />
        {groupControl(entry)}
      </>
    )

    const renderEditorialEntry = (entry, moduleProps) => (
      <>
        <ArticleEntry
          observeRead={observeRead}
          {...moduleProps}
          articleActivation={articleActivation}
          bulkSelected={selectedEntryIds.has(entry.id)}
          entry={entry}
          hideSource={hideSource}
          selectionDisabled={selectionBusy}
          selectionMode={selectionMode}
          onSelectionCheckboxFocus={onSelectionCheckboxFocus}
          onToggleSelection={onToggleSelection}
        />
        {groupControl(entry)}
        {repeatedControl(entry)}
      </>
    )

    return (
      <AdaptiveScrollArea
        ref={scrollAreaRef}
        scrollableNodeProps={{ ref: setScrollRoot, tabIndex: 0 }}
        style={isMagazine ? foldStyle : undefined}
        className={classNames("entry-list", `entry-list-layout-${articleListLayout}`, {
          "entry-list-magazine": isMagazine,
          "entry-list-with-chrome": header,
        })}
      >
        {/* The space above and below the rows (and the glass header's reserve) is in flow, not
            padding on the scroller: virtua takes its viewport from the scroller's content box. */}
        <div aria-hidden="true" className="entry-list-reserve" />
        {header}
        {isCompactRows && (
          <div
            aria-live="polite"
            className={`pull-to-refresh pull-to-refresh-${pullToRefresh.phase}`}
            role="status"
            style={{ "--pull-to-refresh-progress": Math.min(1, pullToRefresh.pull / 48) }}
          >
            {pullToRefresh.phase !== "idle" && (
              <span className="pull-to-refresh-label">{pullToRefreshLabel}</span>
            )}
          </div>
        )}
        {continuity.canResume && (
          <Button data-continuity-resume className="list-resume-button" onClick={continuity.resume}>
            {polyglot.t("article_list.resume_list_position")}
          </Button>
        )}
        {hasCurrentSnapshot && <SkippedNotice />}
        <LoadingCards
          cardColumnCount={cardColumnCount}
          compact={isCompactRows}
          layout={articleListLayout}
          loading={!hasCurrentSnapshot && (!isArticleListReady || isWaitingForCatalog)}
        />
        {showBlockingError && (
          <StateNotice
            problem
            className="article-list-state"
            icon={<IconExclamation />}
            role="alert"
            title={polyglot.t(listErrorMessage(articleListErrorCategory))}
            actions={[
              { label: polyglot.t("actions.retry"), onClick: () => void retryArticleList() },
            ]}
          />
        )}
        {showStaleRefreshError && (
          <div className="article-list-stale-state" role="status">
            <IconExclamationCircle aria-hidden="true" className="article-list-state-icon" />
            <Typography.Text>
              {polyglot.t("article_list.refresh_failed_showing_loaded")}
            </Typography.Text>
            <Button onClick={() => void retryArticleList()}>{polyglot.t("actions.retry")}</Button>
          </div>
        )}
        {canRenderResults && showEmptyState && !suppressEmptyState && (
          <StateNotice
            actions={emptyState.showAll ? [showAllAction] : []}
            body={emptyHintKey && polyglot.t(emptyHintKey)}
            className="article-list-state"
            icon={emptyState.reason === "no-unread-articles" ? <IconCheck /> : <IconEmpty />}
            role="status"
            title={polyglot.t(emptyMessageKey)}
          >
            {emptySummary && <p className="article-list-state-summary">{emptySummary}</p>}
          </StateNotice>
        )}
        {canRenderResults && filteredEntries.length > 0 && (
          <FadeTransition ref={setListElement} role="list" onKeyDown={handleListKeyDown}>
            <Virtualizer
              key={virtualizerKey}
              ref={virtualizerRef}
              bufferSize={LIST_BUFFER_PX}
              data={virtualItems}
              itemSize={ROW_ESTIMATED_HEIGHTS[articleListLayout]}
              scrollRef={cardsRef}
              startMargin={startMargin}
              onScroll={handleVirtualizerScroll}
            >
              {(item, index) => {
                if (isMagazine) {
                  return (
                    <FeedMagazineItem
                      key={item.key}
                      coverOffset={startMargin}
                      item={item}
                      renderEntry={renderEditorialEntry}
                    />
                  )
                }

                // List and Editorial across a vertical fold: two pages side by side, the gap over
                // the crease. A page is one entry of the list, or a stack of editorial rows.
                if (isFoldPaired) {
                  const pairKey = isEditorialLayout ? item[0][0].key : item[0].id
                  return (
                    <div
                      key={`${articleListLayout}-fold-${pairKey}`}
                      className="article-card-grid-row article-card-grid-row-fold article-fold-pair"
                      role="presentation"
                      style={foldStyle}
                    >
                      {item.map((page) =>
                        isEditorialLayout ? (
                          <div key={page[0].key} className="article-fold-page" role="presentation">
                            {page.map((row) => (
                              <EditorialListRow
                                key={row.key}
                                renderEntry={renderEditorialEntry}
                                row={row}
                              />
                            ))}
                          </div>
                        ) : (
                          <div key={page.id} className="article-fold-page" role="listitem">
                            {renderListEntry(page)}
                          </div>
                        ),
                      )}
                    </div>
                  )
                }

                if (isEditorialLayout) {
                  return (
                    <EditorialListRow
                      key={item.key}
                      renderEntry={renderEditorialEntry}
                      row={item}
                    />
                  )
                }

                if (isGridLayout) {
                  return (
                    <div
                      key={`${articleListLayout}-row-${item[0].id}`}
                      role="presentation"
                      style={gridRowStyle}
                      className={classNames("article-card-grid-row", {
                        "article-card-grid-row-fold": foldGrid && cardColumnCount === 2,
                        "article-row-grid-row": !isCardLayout,
                      })}
                    >
                      {item.map((entry) => (
                        <div key={entry.id} className="article-card-grid-cell" role="listitem">
                          <ArticleEntry
                            articleActivation={articleActivation}
                            bulkSelected={selectedEntryIds.has(entry.id)}
                            entry={entry}
                            hideSource={hideSource}
                            layout={articleListLayout}
                            observeRead={observeRead}
                            presentationClassName={GRID_SHELL_CLASS_NAMES[articleListLayout]}
                            presenter={EntryPresenter}
                            selectionDisabled={selectionBusy}
                            selectionMode={selectionMode}
                            onSelectionCheckboxFocus={onSelectionCheckboxFocus}
                            onToggleSelection={onToggleSelection}
                          />
                          {groupControl(entry)}
                          {repeatedControl(entry)}
                        </div>
                      ))}
                    </div>
                  )
                }

                return (
                  <div key={item.id} role="listitem">
                    {renderListEntry(item)}
                    {repeatedControl(item)}
                    {index < virtualItems.length - 1 && (
                      <Divider className="article-list-divider" />
                    )}
                  </div>
                )
              }}
            </Virtualizer>
          </FadeTransition>
        )}
        {canRenderResults && (
          <AsideStories
            key={continuitySnapshot}
            foldStyle={foldGrid && foldStyle}
            isSelecting={selectionMode}
            renderEntry={renderEditorialEntry}
          />
        )}
        <LoadMoreSentinel
          getEntries={getEntries}
          screensAhead={NEXT_PAGE_SCREENS_AHEAD}
          scrollRootRef={cardsRef}
        />
        <div aria-hidden="true" className="entry-list-reserve entry-list-reserve-end" />
      </AdaptiveScrollArea>
    )
  },
)
ArticleList.displayName = "ArticleList"

export default ArticleList
