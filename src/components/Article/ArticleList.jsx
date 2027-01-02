import { Button, Divider, Typography } from "@arco-design/web-react"
import { IconExclamation, IconExclamationCircle } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react"
import { Virtualizer } from "virtua"

import ArticleEntry from "./ArticleEntry"
import ArticleListItem from "./ArticleListItem"
import ArticleRowCard from "./ArticleRowCard"
import ArticleTileCard from "./ArticleTileCard"
import AsideStories from "./AsideStories"
import EditorialListRow from "./EditorialListRow"
import EmptyListNotice from "./EmptyListNotice"
import FeedMagazineItem from "./FeedMagazineItem"
import LoadingCards from "./LoadingCards"
import LoadMoreSentinel from "./LoadMoreSentinel"
import NextSource from "./NextSource"

import SkippedNotice from "@/components/SkippedNotice"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import FadeTransition from "@/components/ui/FadeTransition"
import PullToRefresh from "@/components/ui/PullToRefresh"
import StateNotice from "@/components/ui/StateNotice"
import useArticleCardActivation from "@/hooks/useArticleCardActivation"
import useArticleListLayout from "@/hooks/useArticleListLayout"
import { polyglotState } from "@/hooks/useLanguage"
import useListContinuity from "@/hooks/useListContinuity"
import useListCoverEdge from "@/hooks/useListCoverEdge"
import { LIST_HEADER_INSET_PROPERTY } from "@/hooks/useListHeaderInset"
import useListStartMargin from "@/hooks/useListStartMargin"
import useReadOnScroll from "@/hooks/useReadOnScroll"
import useSameStory from "@/hooks/useSameStory"
import useWindowClass from "@/hooks/useWindowClass"
import articleListEmptyState from "@/store/articleListEmptyState"
import { contentState, filteredEntriesState } from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { feedTriageProjectionState, startFeedTriageRuntime } from "@/store/feedTriageState"
import { homeIdentityState } from "@/store/homePageState"
import { articleListLayoutState, articleListRequestSettingsState } from "@/store/settingsState"
import { storyCopiesState } from "@/store/storyCopiesState"
import createArticleListSnapshotIdentity from "@/utils/article-list-snapshot-identity"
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
      isBackOnTab,
      tabSessions,
      tabVisit,
      markAllAction,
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
    const storyCopies = useStore(storyCopiesState)
    const triage = useStore(feedTriageProjectionState)
    useEffect(() => startFeedTriageRuntime(), [])
    const { polyglot } = useStore(polyglotState)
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
    useSameStory(canRenderResults)
    const showStaleRefreshError = hasCurrentSnapshot && isArticleListReady && articleListError
    const showBlockingError = !hasCurrentSnapshot && isArticleListReady && articleListError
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
    // A refresh or any change of source, filter or sort starts a new layout.
    const listScopeKey = `${continuitySnapshot}|${sessionRevision}|${listState.articleListRevision}`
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
      hiddenIds: triage.hiddenIds,
      routeKind: listState.filterString?.trim() ? "search" : listState.infoFrom,
      revision: sessionRevision,
      layout: articleListLayout,
      scopeKey: listScopeKey,
      scrollRootRef: cardsRef,
      tabReady: hasCurrentSnapshot && isArticleListReady,
      tabSessions,
      tabVisit,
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

    // The first story's photo opens a magazine list, behind the header.
    const coverKey = isMagazine ? getCoverKey(virtualItems) : null
    useListCoverEdge({ coverKey, listElement, scrollRootRef: cardsRef, scrollRootRevision })
    // The header names the one source of every story.
    const hideSource = (isCompact || isMagazine) && listState.infoFrom === "feed"

    const canPullToRefresh = isCompactRows && !selectionMode && Boolean(refreshArticleList)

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
      <ArticleEntry
        articleActivation={articleActivation}
        bulkSelected={selectedEntryIds.has(entry.id)}
        copies={storyCopies.get(entry.id)}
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
    )

    const renderEditorialEntry = (entry, moduleProps) => (
      <ArticleEntry
        observeRead={observeRead}
        {...moduleProps}
        articleActivation={articleActivation}
        bulkSelected={selectedEntryIds.has(entry.id)}
        copies={storyCopies.get(entry.id)}
        entry={entry}
        hideSource={hideSource}
        selectionDisabled={selectionBusy}
        selectionMode={selectionMode}
        onSelectionCheckboxFocus={onSelectionCheckboxFocus}
        onToggleSelection={onToggleSelection}
      />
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
          <PullToRefresh
            enabled={canPullToRefresh}
            scrollRef={cardsRef}
            scrollRootRevision={scrollRootRevision}
            onRefresh={() => (isArticleListReady ? refreshArticleList() : undefined)}
          />
        )}
        {/* A list that came back to its place has nothing to resume. */}
        {continuity.canResume && !isBackOnTab && (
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
          <EmptyListNotice canPullToRefresh={canPullToRefresh} emptyState={emptyState} />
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
                  const pairKey = isEditorialLayout ? item.key : item[0].id
                  const columns = isEditorialLayout ? item.columns : item
                  return (
                    <div
                      key={`${articleListLayout}-fold-${pairKey}`}
                      role="presentation"
                      style={foldStyle}
                      className={classNames(
                        "article-card-grid-row article-card-grid-row-fold article-fold-pair",
                        { "article-fold-pair-even": isEditorialLayout && item.isEven },
                      )}
                    >
                      {columns.map((page, side) =>
                        isEditorialLayout ? (
                          <div
                            key={side === 0 ? "left" : "right"}
                            className="article-fold-page"
                            role="presentation"
                          >
                            {page.map(({ grow, row }) => (
                              <EditorialListRow
                                key={row.key}
                                grow={grow}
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
                            copies={storyCopies.get(entry.id)}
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
                        </div>
                      ))}
                    </div>
                  )
                }

                return (
                  <div key={item.id} role="listitem">
                    {renderListEntry(item)}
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
            fold={foldGrid}
            hideSource={hideSource}
            isSelecting={selectionMode}
            renderEntry={renderEditorialEntry}
            scopeKey={listScopeKey}
          />
        )}
        {/* Also when every story here is set aside or hidden. */}
        {canRenderResults && !selectionMode && (
          <NextSource isListEmpty={Boolean(emptyState)} markAllAction={markAllAction} />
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
