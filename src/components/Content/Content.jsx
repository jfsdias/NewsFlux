import { IconExclamation, IconLeft, IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { AnimatePresence } from "framer-motion"
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useLocation, useNavigate, useParams } from "react-router"
import { useSwipeable } from "react-swipeable"

import FooterPanel from "./FooterPanel"
import ListMarkTools from "./ListMarkTools"
import SplitScrollKeeper from "./SplitScrollKeeper"

import { getEntry } from "@/apis"
import ArticleList from "@/components/Article/ArticleList"
import SearchAndSortBar from "@/components/Article/SearchAndSortBar"
import StoryKindSheet from "@/components/Article/StoryKindSheet"
import MutedNotice from "@/components/Mutes/MutedNotice"
import MuteSourceDialog from "@/components/Mutes/MuteSourceDialog"
import FadeTransition from "@/components/ui/FadeTransition"
import StateNotice from "@/components/ui/StateNotice"
import ReaderCommandsContext from "@/contexts/reader-commands-context"
import useAppData from "@/hooks/useAppData"
import useArticleList from "@/hooks/useArticleList"
import useArticleSelection from "@/hooks/useArticleSelection"
import useContentContext from "@/hooks/useContentContext"
import useContentHotkeys from "@/hooks/useContentHotkeys"
import useDocumentTitle from "@/hooks/useDocumentTitle"
import useKeyHandlers from "@/hooks/useKeyHandlers"
import { polyglotState } from "@/hooks/useLanguage"
import useListHeaderInset, { LIST_HEADER_INSET_PROPERTY } from "@/hooks/useListHeaderInset"
import useListRailFit from "@/hooks/useListRailFit"
import useMarkSelectedRead from "@/hooks/useMarkSelectedRead"
import useReaderNavigation from "@/hooks/useReaderNavigation"
import useReaderPanes from "@/hooks/useReaderPanes"
import useReaderSurface from "@/hooks/useReaderSurface"
import useRevealOpenStory from "@/hooks/useRevealOpenStory"
import useScreenWidth, { hasCoarsePointerState, isShortWindowState } from "@/hooks/useScreenWidth"
import useSetSelectedKind from "@/hooks/useSetSelectedKind"
import useShareSelected from "@/hooks/useShareSelected"
import useSidewaysTouchClaim from "@/hooks/useSidewaysTouchClaim"
import useArticleTabPlace, { useTabTop } from "@/hooks/useTabPlace"
import useWindowClass from "@/hooks/useWindowClass"
import { queueStories } from "@/platform/listen-queue"
import bookFoldState from "@/store/bookFoldState"
import {
  contentState,
  displayedEntriesState,
  setActiveContent,
  setIsArticleLoading,
} from "@/store/contentState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { setAsideOpen } from "@/store/notNewsState"
import {
  articleListRequestSettingsState,
  contentGestureSettingsState,
  isFullWidthArticleListLayoutState,
} from "@/store/settingsState"
import { activeSmartViewState } from "@/store/smartViewsState"
import { openCardIdState } from "@/store/storyCopiesState"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { getSelectedArticles } from "@/utils/article-selection"
import { isRightToLeftBrowsing } from "@/utils/content-browsing-direction"
import prepareEntry from "@/utils/entry-presentation"
import { isRailWindowClass } from "@/utils/list-views"
import { getRequestErrorCategory, getSafeRequestErrorDetails } from "@/utils/safe-request-error"
import { isInHorizontalScrollable } from "@/utils/sideways-touch"
import { tabPlaces } from "@/utils/tab-place"
import { extractBasePath } from "@/utils/url"

import "./Content.css"

const ArticleDetail = lazy(() => import("@/components/Article/ArticleDetail"))

const ContentHotkeyRegistration = ({ handleRefreshArticleList }) => {
  useContentHotkeys({ handleRefreshArticleList })
  return null
}

const shouldIgnoreSwipe = (element) =>
  isInHorizontalScrollable(element) || Boolean(element?.closest?.(".plyr, audio, video"))

// What scrolls sideways by itself (a table, a code block) and the players keep their own touches.
const canClaimReaderTouch = (target) => !shouldIgnoreSwipe(target)

const ENTRY_LOAD_ERROR_KEYS = {
  forbidden: "access_denied",
  "invalid-response": "invalid_response",
  network: "network_error",
  offline: "offline_unavailable",
  "rate-limited": "rate_limited",
  server: "server_error",
}

const getEntryLoadErrorKey = (category) => ENTRY_LOAD_ERROR_KEYS[category] ?? "request_error"

/**
 * @param {object} props
 * @param {{ from: string, id?: string | number | null }} props.info
 * @param {((status: string, starred: boolean, filterParams: object) => Promise<unknown>) | ((options?: { pageSize?: number }) => Promise<unknown>)} props.getEntries
 *   Home asks with an options object, the other sources with (status, starred, filterParams).
 * @param {import("react").ComponentType} [props.listContent] what stands in for the article list
 * @param {"book" | "never"} [props.listContentSplit] when `listContent` may share the window with
 *   the reader (see useReaderPanes)
 * @param {string | number} [props.entryIdOverride]
 */
const Content = ({
  info,
  getEntries,
  listContent: ListContent,
  listContentSplit,
  entryIdOverride,
}) => {
  const { from: source, id: sourceId } = info
  const navigate = useNavigate()
  const location = useLocation()
  const contentSnapshot = useStore(contentState, {
    keys: [
      "activeContent",
      "articleListRevision",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "isArticleLoading",
    ],
  })
  const { activeContent, isArticleLoading } = contentSnapshot
  const requestSettings = useStore(articleListRequestSettingsState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const [markAllReadJumpRequestKey, setMarkAllReadJumpRequestKey] = useState(null)
  // "Mark older as read" is requested from the compact list menu and confirmed in the footer.
  const [agePresetDays, setAgePresetDays] = useState(null)
  const { contentBrowsingDirection, enableSwipeGesture, swipeSensitivity } = useStore(
    contentGestureSettingsState,
  )
  const isBrowsingRightToLeft = isRightToLeftBrowsing(contentBrowsingDirection)
  const isFullWidthLayout = useStore(isFullWidthArticleListLayoutState)

  const [isSwipingLeft, setIsSwipingLeft] = useState(false)
  const [isSwipingRight, setIsSwipingRight] = useState(false)
  const [entryLoadError, setEntryLoadError] = useState(null)
  const { entryId: routeEntryId } = useParams()
  const entryId = entryIdOverride ?? routeEntryId
  const currentEntryLoadError =
    entryLoadError?.entryId === Number(entryId) && activeContent?.id !== Number(entryId)
      ? entryLoadError.category
      : null
  const { polyglot } = useStore(polyglotState)
  const readerSurfaceProps = useReaderSurface(activeContent)
  const cardsRef = useRef(null)
  const entryRequestIdRef = useRef(0)
  const ignoreSwipeRef = useRef(false)
  const swipeDirectionRef = useRef(null)

  const pageTitle = useDocumentTitle()
  const { isDesktop, windowClass } = useWindowClass()
  // Article lists outside phones held upright: the header scrolls with the list and every list
  // control sits in a floating rail on the trailing edge (docs/design/list-views.md).
  const isRailLayout = !ListContent && isRailWindowClass(windowClass)
  // What More's "Mark all as read" runs; null while the list cannot be marked.
  const [markAllAction, setMarkAllAction] = useState(null)
  const [railTop, setRailTop] = useState(null)
  const [dockToolsTarget, setDockToolsTarget] = useState(null)
  const [markAllButton, setMarkAllButton] = useState(null)
  // Home below desktop shows its own visible h1 (HomeHeader) and article lists show theirs (the
  // list title), so the page keeps exactly one h1.
  const hasVisiblePageHeading = ListContent ? !isDesktop : true

  const {
    entryDetailRef,
    entryListRef,
    handleEntryClick,
    handleEntryUnavailable,
    restoreEntryListFocus,
  } = useContentContext()
  const [homeProjection, setHomeProjection] = useState(null)
  const handleHomeProjectionChange = useCallback((projection) => {
    setHomeProjection((previous) => {
      if (
        previous?.requestKey === projection?.requestKey &&
        previous?.sessionRevision === projection?.sessionRevision &&
        previous?.highlightIds?.join(",") === projection?.highlightIds?.join(",") &&
        previous?.recentIds?.join(",") === projection?.recentIds?.join(",")
      ) {
        return previous
      }
      return projection
    })
  }, [])
  const readerNavigation = useReaderNavigation({
    source,
    sourceId,
    getEntries,
    homeProjection,
  })
  const readerCommandHandlers = useKeyHandlers({ readerNavigation })
  const readerCommands = {
    ...readerCommandHandlers,
    canNavigateNext: readerNavigation.canNavigateNext,
    canNavigatePrevious: readerNavigation.canNavigatePrevious,
    isResolving: readerNavigation.isResolving,
    nextEntry: readerNavigation.nextEntry,
    previousEntry: readerNavigation.previousEntry,
  }
  const { navigateToNextArticle, navigateToPreviousArticle } = readerCommands

  const { refreshFeedData } = useAppData()
  const { isBelowMedium } = useScreenWidth()
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  const isShortWindow = useStore(isShortWindowState)
  // Touch lists scroll natively: the glass header overlays them and the rows scroll under it.
  const isListHeaderOverlay = !isRailLayout && (isBelowMedium || hasCoarsePointer)
  const entryColRef = useRef(null)
  const listHeaderRef = useRef(null)
  useListHeaderInset({
    columnRef: entryColRef,
    enabled: isListHeaderOverlay && !ListContent,
    headerRef: listHeaderRef,
  })
  const currentArticleListRequestKey = createArticleListRequestKey({
    content: contentSnapshot,
    settings: requestSettings,
    info: { from: source, id: sourceId },
    sessionRevision,
  })
  const isMarkAllReadJumpPending = markAllReadJumpRequestKey === currentArticleListRequestKey

  const selection = useArticleSelection({
    from: source,
    id: sourceId,
    homeMode: Boolean(ListContent),
  })
  const { isBusy: isMarkingSelectedRead, markSelectedRead } = useMarkSelectedRead(selection)
  const setSelectedKind = useSetSelectedKind(selection)
  const shareSelected = useShareSelected(selection)
  // The selected stories go to the phone's listening queue, in the order of the list; like
  // "Mark as read", a successful Listen ends the selection mode.
  const listenSelected = useCallback(async () => {
    const result = await queueStories(
      getSelectedArticles(selection.selectedIds, displayedEntriesState.get()),
    )
    if (result.accepted > 0) {
      selection.exitSelectionMode({
        restoreFocus: !contentState.get().activeContent,
      })
    }
  }, [selection])

  useEffect(
    () => () => {
      entryRequestIdRef.current += 1
    },
    [source, sourceId],
  )

  // The list of the source, taken back as it was left; before the loader, which then asks nothing.
  const tab = useArticleTabPlace({ source, sourceId, sessionRevision, scrollerRef: cardsRef })
  useTabTop(cardsRef)
  const { fetchArticleList } = useArticleList(source, sourceId, getEntries, tab.visit)

  // Opening or leaving a Smart View starts a fresh list from the top.
  const activeSmartViewId = useStore(activeSmartViewState)?.view.id ?? null
  const previousSmartViewIdRef = useRef(activeSmartViewId)
  useEffect(() => {
    if (previousSmartViewIdRef.current !== activeSmartViewId) {
      previousSmartViewIdRef.current = activeSmartViewId
      entryListRef.current?.getScrollElement()?.scroll({ top: 0 })
    }
  }, [activeSmartViewId, entryListRef])

  // Home's own refresh, while it is on the screen (useHomeEdition).
  const homeRefreshRef = useRef(null)
  const fetchArticleListWithRelatedData = useCallback(
    (trigger) => {
      // An explicit refresh starts over: what is not news closes, as it does for another list.
      setAsideOpen(false)
      // And no other tab comes back to a list from before it. Home loading itself again on the app's
      // return is not the reader's refresh.
      if (!trigger?.isResume) {
        tabPlaces.forget()
      }
      return Promise.allSettled([fetchArticleList(), refreshFeedData()])
    },
    [fetchArticleList, refreshFeedData],
  )

  const fetchSingleEntry = useCallback(
    async (entryId) => {
      const requestId = ++entryRequestIdRef.current
      const requestSessionRevision = getDataSessionRevision()
      const isCurrentRequest = () =>
        entryRequestIdRef.current === requestId &&
        requestSessionRevision === getDataSessionRevision()
      const numericEntryId = Number(entryId)
      const existingEntry = contentState.get().entries.find((entry) => entry.id === numericEntryId)

      if (existingEntry) {
        setIsArticleLoading(false)
        setActiveContent(existingEntry)
        return
      }

      try {
        setIsArticleLoading(true)
        const entry = await getEntry(entryId)
        if (isCurrentRequest()) {
          setActiveContent(prepareEntry(entry))
        }
      } catch (error) {
        if (isCurrentRequest()) {
          console.error("Failed to fetch entry:", getSafeRequestErrorDetails(error, "reader"))
          const wasUnavailable = handleEntryUnavailable(error, isCurrentRequest)
          if (!wasUnavailable) {
            setEntryLoadError({ entryId: numericEntryId, category: getRequestErrorCategory(error) })
          }
        }
      } finally {
        if (isCurrentRequest()) {
          setIsArticleLoading(false)
        }
      }
    },
    [handleEntryUnavailable],
  )

  const handleSwiping = (eventData) => {
    if (swipeDirectionRef.current === eventData.dir) {
      return
    }

    swipeDirectionRef.current = eventData.dir
    setIsSwipingLeft(eventData.dir === "Left")
    setIsSwipingRight(eventData.dir === "Right")
  }

  const handleSwiped = () => {
    swipeDirectionRef.current = null
    setIsSwipingLeft(false)
    setIsSwipingRight(false)
  }

  const handleSwipeLeft = useCallback(
    () => (isBrowsingRightToLeft ? navigateToPreviousArticle() : navigateToNextArticle()),
    [isBrowsingRightToLeft, navigateToNextArticle, navigateToPreviousArticle],
  )

  const handleSwipeRight = useCallback(
    () => (isBrowsingRightToLeft ? navigateToNextArticle() : navigateToPreviousArticle()),
    [isBrowsingRightToLeft, navigateToNextArticle, navigateToPreviousArticle],
  )

  const handlers = useSwipeable({
    delta: 50 / swipeSensitivity,
    onTouchStartOrOnMouseDown: enableSwipeGesture
      ? ({ event }) => {
          ignoreSwipeRef.current =
            Boolean(globalThis.getSelection()?.toString()) || shouldIgnoreSwipe(event.target)
        }
      : undefined,
    onSwiping: enableSwipeGesture
      ? (eventData) => {
          if (!ignoreSwipeRef.current) {
            handleSwiping(eventData)
          }
        }
      : undefined,
    onSwiped: enableSwipeGesture ? handleSwiped : undefined,
    onSwipedLeft: enableSwipeGesture
      ? () => {
          if (!ignoreSwipeRef.current) {
            handleSwipeLeft()
          }
        }
      : undefined,
    onSwipedRight: enableSwipeGesture
      ? () => {
          if (!ignoreSwipeRef.current) {
            handleSwipeRight()
          }
        }
      : undefined,
    onTouchEndOrOnMouseUp: enableSwipeGesture
      ? () => {
          ignoreSwipeRef.current = false
          swipeDirectionRef.current = null
        }
      : undefined,
  })

  // A tap right after a flick to the next story is a tap (see `claimSidewaysTouches`).
  const readerRef = useSidewaysTouchClaim({
    canClaim: canClaimReaderTouch,
    enabled: enableSwipeGesture,
    ref: handlers.ref,
  })

  useEffect(() => {
    if (source === "category") {
      refreshFeedData().catch((error) => {
        console.error(
          "Failed to refresh category feed data:",
          getSafeRequestErrorDetails(error, "article-list"),
        )
      })
    }
  }, [refreshFeedData, source, sourceId])

  useLayoutEffect(() => {
    entryRequestIdRef.current += 1
  }, [entryId, location.pathname])

  useEffect(() => {
    const currentActiveContent = contentState.get().activeContent

    if (entryId) {
      if (currentActiveContent?.id !== Number(entryId)) {
        fetchSingleEntry(entryId)
      }
    } else {
      entryRequestIdRef.current += 1
      if (currentActiveContent) {
        setActiveContent(null)
        restoreEntryListFocus(currentActiveContent.id)
      }
      setIsArticleLoading(false)
    }
  }, [entryId, fetchSingleEntry, restoreEntryListFocus, source, sourceId])

  const isDetailLayerActive = Boolean(activeContent || currentEntryLoadError)
  const { isReaderDocked, isSplit } = useReaderPanes({
    isOpen: isDetailLayerActive,
    split: listContentSplit ?? (ListContent ? "never" : "always"),
  })
  const bookFold = useStore(bookFoldState)
  const isListDocked = Boolean(bookFold && isRailLayout && isDetailLayerActive && isReaderDocked)
  const [listRailRef, listRailWords] = useListRailFit({
    select: selection.isAvailable && !selection.isSelectionMode,
    source: info.from,
    undo: !isShortWindow,
  })
  const isListCovered = isDetailLayerActive && !isReaderDocked
  const isEntryColFullWidth = isSplit
    ? !isDetailLayerActive
    : isFullWidthLayout || !isDetailLayerActive
  const getListScroller = useCallback(
    () => entryListRef.current?.getScrollElement?.() ?? null,
    [entryListRef],
  )

  const openCardId = useStore(openCardIdState) ?? undefined
  useRevealOpenStory({
    entryId: openCardId,
    getScroller: getListScroller,
    isReaderDocked,
    keepsOpened: Boolean(ListContent),
  })

  const railHeader = isRailLayout ? (
    <>
      <SearchAndSortBar
        railMode
        dockToolsRef={setDockToolsTarget}
        docked={isListDocked}
        fullWidth={isEntryColFullWidth || isSplit}
        markAllAction={markAllAction}
        railTarget={railTop}
        selectedCount={selection.selectedCount}
        selectedUnreadCount={selection.selectedUnreadCount}
        selectionAvailable={selection.isAvailable}
        selectionBusy={isMarkingSelectedRead}
        selectionMode={selection.isSelectionMode}
        selectionTriggerRef={selection.selectionTriggerRef}
        onCancelSelection={selection.exitSelectionMode}
        onEnterSelectionMode={selection.enterSelectionMode}
        onListenSelected={listenSelected}
        onMarkOlderRead={setAgePresetDays}
        onMarkSelectedRead={markSelectedRead}
        onRefresh={fetchArticleListWithRelatedData}
        onSetSelectedKind={setSelectedKind}
        onShareSelected={shareSelected}
      />
      <MutedNotice />
    </>
  ) : null

  return (
    <ReaderCommandsContext.Provider value={readerCommands}>
      <>
        <ContentHotkeyRegistration
          handleRefreshArticleList={() =>
            (homeRefreshRef.current ?? fetchArticleListWithRelatedData)()
          }
        />
        <MuteSourceDialog />
        <StoryKindSheet />
        {!activeContent && !hasVisiblePageHeading && (
          <h1 className="a11y-visually-hidden" tabIndex={-1}>
            {pageTitle}
          </h1>
        )}
        <div
          ref={entryColRef}
          aria-hidden={isListCovered || undefined}
          inert={isListCovered || undefined}
          className={classNames("entry-col", {
            "entry-col--header-overlay": isListHeaderOverlay,
            "entry-col-full-width": isEntryColFullWidth,
            "entry-col-split": isSplit && isDetailLayerActive,
            "entry-col-covered": isSplit && isListCovered,
            "entry-col--rail": isRailLayout,
            "entry-col--dock-tools": isListDocked,
          })}
          style={{
            opacity: isBelowMedium && isArticleLoading ? 0 : 1,
          }}
        >
          {ListContent && (
            <SplitScrollKeeper
              getScroller={getListScroller}
              isSplit={isSplit && isDetailLayerActive}
              storyId={openCardId}
            />
          )}
          {ListContent ? (
            <ListContent
              cardsRef={cardsRef}
              entryListRef={entryListRef}
              getEntries={getEntries}
              handleEntryClick={handleEntryClick}
              isBesideReader={isSplit && isDetailLayerActive}
              isCovered={isListCovered}
              refreshArticleList={fetchArticleListWithRelatedData}
              refreshRef={homeRefreshRef}
              retryArticleList={fetchArticleList}
              tabVisit={tab.visit}
              onReaderProjectionChange={handleHomeProjectionChange}
            />
          ) : (
            <>
              {/* One ArticleList for both arrangements, at the same place in the tree, so a window
                  that crosses into or out of the rail classes keeps its list (and scroll anchor). */}
              {isRailLayout ? null : (
                <div
                  ref={listHeaderRef}
                  className={classNames("list-header-overlay", {
                    "nf-glass-bar nf-glass-bar--header": isListHeaderOverlay,
                  })}
                >
                  <SearchAndSortBar
                    fullWidth={isEntryColFullWidth || isSplit}
                    markAllAction={markAllAction}
                    selectedCount={selection.selectedCount}
                    selectedUnreadCount={selection.selectedUnreadCount}
                    selectionAvailable={selection.isAvailable}
                    selectionBusy={isMarkingSelectedRead}
                    selectionMode={selection.isSelectionMode}
                    selectionTriggerRef={selection.selectionTriggerRef}
                    onCancelSelection={selection.exitSelectionMode}
                    onEnterSelectionMode={selection.enterSelectionMode}
                    onListenSelected={listenSelected}
                    onMarkOlderRead={setAgePresetDays}
                    onMarkSelectedRead={markSelectedRead}
                    onRefresh={fetchArticleListWithRelatedData}
                    onSetSelectedKind={setSelectedKind}
                    onShareSelected={shareSelected}
                  />
                  <MutedNotice />
                </div>
              )}
              <ArticleList
                ref={entryListRef}
                cardsRef={cardsRef}
                getEntries={getEntries}
                handleEntryClick={handleEntryClick}
                header={railHeader}
                isBackOnTab={tab.isBack}
                markAllAction={markAllAction}
                refreshArticleList={fetchArticleListWithRelatedData}
                retryArticleList={fetchArticleList}
                selectedEntryIds={selection.selectedIds}
                selectionBusy={isMarkingSelectedRead}
                selectionMode={selection.isSelectionMode}
                suppressEmptyState={isMarkAllReadJumpPending}
                tabSessions={tab.sessions}
                tabVisit={tab.visit}
                onSelectionCheckboxFocus={selection.noteCheckboxFocus}
                onToggleSelection={selection.toggleEntry}
              />
              {isRailLayout ? (
                <div
                  ref={listRailRef}
                  {...listRailWords}
                  aria-label={polyglot.t("article_list.controls_label")}
                  className={isListDocked ? "list-control-rail-hidden" : "list-control-rail"}
                  role="group"
                >
                  <div className="list-rail-stack">
                    <div ref={setRailTop} className="list-rail-group" />
                    <div className="list-rail-group list-rail-group-end">
                      <FooterPanel
                        rail
                        agePresetDays={agePresetDays}
                        bulkOperationsDisabled={isMarkingSelectedRead}
                        getEntries={getEntries}
                        info={info}
                        refreshArticleList={fetchArticleListWithRelatedData}
                        onAgePresetDaysChange={setAgePresetDays}
                        onMarkAllActionChange={setMarkAllAction}
                        onMarkAllButtonChange={setMarkAllButton}
                        onMarkAllReadJumpPendingChange={setMarkAllReadJumpRequestKey}
                      />
                      <ListMarkTools
                        dockTarget={dockToolsTarget}
                        docked={isListDocked}
                        markAll={markAllButton}
                        showRailUndo={!isShortWindow}
                        source={info.from}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <FooterPanel
                  agePresetDays={agePresetDays}
                  bulkOperationsDisabled={isMarkingSelectedRead}
                  getEntries={getEntries}
                  info={info}
                  refreshArticleList={fetchArticleListWithRelatedData}
                  onAgePresetDaysChange={setAgePresetDays}
                  onMarkAllActionChange={setMarkAllAction}
                  onMarkAllReadJumpPendingChange={setMarkAllReadJumpRequestKey}
                />
              )}
            </>
          )}
        </div>
        {activeContent || currentEntryLoadError ? (
          <div
            className={classNames("article-container content-wrapper", {
              "article-container-docked": isReaderDocked,
              "article-container-full-size": !isReaderDocked,
            })}
            {...handlers}
            {...readerSurfaceProps}
            ref={readerRef}
          >
            {currentEntryLoadError ? (
              <StateNotice
                problem
                className="article-load-error"
                icon={<IconExclamation />}
                role="alert"
                title={polyglot.t(`content.${getEntryLoadErrorKey(currentEntryLoadError)}`)}
                titleAs="h1"
                actions={[
                  {
                    label: polyglot.t("actions.retry"),
                    onClick: () => {
                      setEntryLoadError(null)
                      void fetchSingleEntry(entryId)
                    },
                  },
                  {
                    label: polyglot.t("content.back_to_list"),
                    onClick: () => navigate(extractBasePath(location.pathname)),
                  },
                ]}
              />
            ) : isArticleLoading ? (
              <div style={{ flex: 1 }} />
            ) : (
              <>
                <AnimatePresence>
                  {isSwipingRight && (
                    <FadeTransition key="swipe-hint-left" className="swipe-hint left">
                      <IconLeft style={{ fontSize: 24 }} />
                    </FadeTransition>
                  )}
                  {isSwipingLeft && (
                    <FadeTransition key="swipe-hint-right" className="swipe-hint right">
                      <IconRight style={{ fontSize: 24 }} />
                    </FadeTransition>
                  )}
                </AnimatePresence>
                <Suspense fallback={<div aria-busy="true" style={{ flex: 1 }} />}>
                  <ArticleDetail ref={entryDetailRef} />
                </Suspense>
              </>
            )}
          </div>
        ) : null}
      </>
    </ReaderCommandsContext.Provider>
  )
}

export default Content
