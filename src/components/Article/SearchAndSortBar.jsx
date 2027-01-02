import { Button, Typography } from "@arco-design/web-react"
import { IconSearch, IconSortAscending, IconSortDescending } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import { useNavigate, useParams } from "react-router"

import ActiveSmartView from "./ActiveSmartView.jsx"
import ArticleSelectionControls from "./ArticleSelectionControls.jsx"
import CompactListHeader from "./CompactListHeader.jsx"
import HomeListHeader from "./HomeListHeader.jsx"
import ListControlRail from "./ListControlRail.jsx"
import DateFilter from "./ListDateFilter.jsx"
import { ActiveButton, COMPACT_TITLE_WRAP_CLASS } from "./ListHeaderControls.jsx"
import { SearchModal } from "./ListSearch.jsx"
import SidebarTrigger from "./SidebarTrigger.jsx"

import CustomTooltip from "@/components/ui/CustomTooltip"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import UndoSlot from "@/components/ui/UndoSlot"
import useContentContext from "@/hooks/useContentContext"
import { polyglotState } from "@/hooks/useLanguage"
import useListHeaderCollapse from "@/hooks/useListHeaderCollapse"
import useScreenWidth from "@/hooks/useScreenWidth"
import useTitleWrap from "@/hooks/useTitleWrap"
import useWindowClass from "@/hooks/useWindowClass"
import {
  contentState,
  dynamicCountState,
  filteredEntriesState,
  listStatusState,
  setActiveContent,
  setFilterString,
} from "@/store/contentState"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import { duplicateHotkeysState, hotkeysState } from "@/store/hotkeysState"
import { searchRequestState } from "@/store/searchRequestState"
import {
  listToolsState,
  settingsState,
  showCountsState,
  updateSettings,
} from "@/store/settingsState"
import { isArticleListDateFilterVisible } from "@/utils/article-list-filter-scope"
import {
  createArticleListSearchScopeKey,
  resolveArticleListSearchInputValue,
} from "@/utils/article-list-search-scope"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { undoNoticeState } from "@/utils/undo-notice"
import "./SearchAndSortBar.css"
import "./ListChrome.css"

const SearchAndSortBar = ({
  fullWidth = false,
  homeMode = false,
  homeRefresh = null,
  // Rail windows: the header scrolls with the list and its buttons go to the control rail.
  railTarget = null,
  docked = false,
  dockToolsRef = null,
  railMode = false,
  selectionAvailable = false,
  selectionMode = false,
  selectedCount = 0,
  selectedUnreadCount = 0,
  selectionBusy = false,
  selectionTriggerRef,
  onEnterSelectionMode,
  onCancelSelection,
  markAllAction,
  onListenSelected,
  onMarkOlderRead,
  onMarkSelectedRead,
  onRefresh,
  onSetSelectedKind,
  onShareSelected,
}) => {
  const {
    articleListError,
    articleListUpdatedAt,
    filterDate,
    filterString,
    infoFrom,
    infoId,
    isArticleListReady,
  } = useStore(contentState, {
    keys: [
      "articleListError",
      "articleListUpdatedAt",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "isArticleListReady",
    ],
  })
  const { orderDirection, showFeedIcon } = useStore(settingsState, {
    keys: ["orderDirection", "showFeedIcon"],
  })
  // The status of the list now: a search has one of its own.
  const showStatus = useStore(listStatusState)
  const listTools = useStore(listToolsState)
  const { polyglot } = useStore(polyglotState)
  const feeds = useStore(catalogFeedsState)
  const categories = useStore(catalogCategoriesState)
  const total = useStore(dynamicCountState)
  const dynamicCount = useStore(showCountsState) || filterString ? total : -1
  const listEntries = useStore(filteredEntriesState)
  const duplicateHotkeys = useStore(duplicateHotkeysState)
  const hotkeys = useStore(hotkeysState)

  const { id } = useParams()
  const navigate = useNavigate()
  const { closeActiveContent, entryListRef } = useContentContext()
  const { isBelowMedium } = useScreenWidth()
  const { isCompact, isDesktop } = useWindowClass()
  const isCompactHeader = isCompact && !homeMode
  const isHomeHeader = homeMode && !isDesktop

  const [searchModalVisible, setSearchModalVisible] = useState(false)
  const [calendarVisible, setCalendarVisible] = useState(false)
  const [railCalendarVisible, setRailCalendarVisible] = useState(false)
  const searchPanelId = `list-search-${useId()}`
  const searchButtonRef = useRef(null)
  // A pending Undo offer with reveal unfolds a folded header while it lasts (a local condition on
  // top of search's own; `isForcedVisible` keeps meaning exactly what it meant for search).
  const undoNotice = useStore(undoNoticeState)
  const undoRevealPending = Boolean(undoNotice?.reveal)
  const isHeaderCollapsed = useListHeaderCollapse({
    enabled: isCompactHeader,
    isForcedVisible: searchModalVisible || calendarVisible || selectionMode || undoRevealPending,
    resetKey: `${infoFrom}:${infoId}:${filterString}:${isArticleListReady}`,
    scrollContainerRef: entryListRef,
  })
  const [modalDraft, setModalDraft] = useState({ scopeKey: null, query: null, value: "" })
  // The search scope is the place only: a change of status keeps the query.
  const searchScopeKey = createArticleListSearchScopeKey({
    from: infoFrom,
    id: infoId,
  })
  const showDateFilter = isArticleListDateFilterVisible({ from: infoFrom, homeMode })
  const modalInputValue = resolveArticleListSearchInputValue({
    activeQuery: filterString,
    activeScopeKey: searchScopeKey,
    draftQuery: modalDraft.query,
    draftScopeKey: modalDraft.scopeKey,
    draftValue: modalDraft.value,
  })

  const searchLabel = filterString
    ? polyglot.t("search.active_query", { query: filterString })
    : polyglot.t("search.search")
  const sortLabel =
    orderDirection === "desc"
      ? polyglot.t("article_list.sort_direction_desc")
      : polyglot.t("article_list.sort_direction_asc")
  const openSearchModalHotkeys = hotkeys.openSearchModal.filter(
    (key) => !duplicateHotkeys.includes(key),
  )

  const { feed, title, count } = useMemo(() => {
    if (id) {
      if (infoFrom === "category") {
        const category = categories.find((c) => c.id === Number(id))
        return { feed: null, title: formatCategoryDisplayName(category), count: dynamicCount }
      }
      if (infoFrom === "feed") {
        const feed = feeds.find((f) => f.id === Number(id))
        return { feed, title: feed?.title, count: dynamicCount }
      }
    }

    const infoMap = {
      all: { key: "sidebar.all", count: dynamicCount },
      today: { key: "sidebar.today", count: dynamicCount },
      starred: { key: "sidebar.starred", count: dynamicCount },
      history: { key: "sidebar.history", count: dynamicCount },
    }

    const info = infoMap[infoFrom] || { key: "", count: 0 }
    return { feed: null, title: info.key ? polyglot.t(info.key) : "", count: info.count }
  }, [infoFrom, id, categories, feeds, dynamicCount, polyglot])
  const compactTitleRef = useRef(null)
  const compactTitleWraps = useTitleWrap(compactTitleRef, {
    enabled: isCompactHeader && !selectionMode,
    title,
    wrapClass: COMPACT_TITLE_WRAP_CLASS,
  })

  const toggleOrderDirection = () => {
    const newOrderDirection = orderDirection === "desc" ? "asc" : "desc"
    updateSettings({ orderDirection: newOrderDirection })
  }

  const openSearchModal = () => {
    setModalDraft({ scopeKey: searchScopeKey, query: filterString, value: filterString })
    setSearchModalVisible(true)
  }

  const handleModalInputChange = (value) => {
    setModalDraft({ scopeKey: searchScopeKey, query: filterString, value })
  }

  useHotkeys(openSearchModalHotkeys, openSearchModal, {
    preventDefault: true,
    useKey: true,
  })

  // A shortcut or control of the phone asked for search: this bar opens it once.
  const openRequestedSearch = useEffectEvent((isRequested) => {
    if (isRequested) {
      searchRequestState.set(false)
      openSearchModal()
    }
  })
  useEffect(() => searchRequestState.subscribe((requested) => openRequestedSearch(requested)), [])

  const closeSearchModal = () => {
    setSearchModalVisible(false)
    if (isCompactHeader) {
      // The inline field unmounts; keep focus on the control that opened it.
      globalThis.requestAnimationFrame(() =>
        searchButtonRef.current?.focus({ preventScroll: true }),
      )
    }
  }

  const countNumber = new Intl.NumberFormat(polyglot.locale()).format(count)
  const getCountLabel = (number = countNumber) => {
    if (infoFrom !== "history" && showStatus === "unread") {
      return polyglot.t("article_list.header_count_unread", { count: number, smart_count: count })
    }
    if (infoFrom === "starred" || showStatus === "starred") {
      return polyglot.t("article_list.header_count_starred", { count: number, smart_count: count })
    }
    return polyglot
      .t("article_list.header_count_stories", { smart_count: count })
      .replace(String(count), number)
  }

  const handleConfirmSearch = (value) => {
    const normalizedQuery = value.trim()
    if (normalizedQuery !== filterString) {
      closeActiveContent()
      entryListRef.current?.getScrollElement()?.scroll({ top: 0 })
      setFilterString(normalizedQuery)
    }
    closeSearchModal()
    if (homeMode) {
      navigate("/all")
    }
  }

  if (isHomeHeader) {
    return (
      <HomeListHeader
        closeSearchModal={closeSearchModal}
        entryListRef={entryListRef}
        filterDate={filterDate}
        filterString={filterString}
        handleConfirmSearch={handleConfirmSearch}
        handleModalInputChange={handleModalInputChange}
        homeRefresh={homeRefresh}
        infoId={infoId}
        modalInputValue={modalInputValue}
        openSearchModal={openSearchModal}
        polyglot={polyglot}
        searchLabel={searchLabel}
        searchModalVisible={searchModalVisible}
      />
    )
  }

  if (isCompactHeader) {
    return (
      <CompactListHeader
        articleListError={articleListError}
        articleListUpdatedAt={articleListUpdatedAt}
        calendarVisible={calendarVisible}
        closeSearchModal={closeSearchModal}
        compactTitleRef={compactTitleRef}
        compactTitleWraps={compactTitleWraps}
        count={count}
        countNumber={countNumber}
        entryListRef={entryListRef}
        feed={feed}
        filterDate={filterDate}
        filterString={filterString}
        getCountLabel={getCountLabel}
        handleConfirmSearch={handleConfirmSearch}
        handleModalInputChange={handleModalInputChange}
        id={id}
        infoFrom={infoFrom}
        infoId={infoId}
        isArticleListReady={isArticleListReady}
        isHeaderCollapsed={isHeaderCollapsed}
        markAllAction={markAllAction}
        modalInputValue={modalInputValue}
        navigate={navigate}
        openSearchModal={openSearchModal}
        orderDirection={orderDirection}
        polyglot={polyglot}
        searchButtonRef={searchButtonRef}
        searchLabel={searchLabel}
        searchModalVisible={searchModalVisible}
        searchPanelId={searchPanelId}
        selectedCount={selectedCount}
        selectedUnreadCount={selectedUnreadCount}
        selectionAvailable={selectionAvailable}
        selectionBusy={selectionBusy}
        selectionMode={selectionMode}
        selectionTriggerRef={selectionTriggerRef}
        setCalendarVisible={setCalendarVisible}
        showDateFilter={showDateFilter}
        showFeedIcon={showFeedIcon}
        sortLabel={sortLabel}
        title={title}
        toggleOrderDirection={toggleOrderDirection}
        onCancelSelection={onCancelSelection}
        onEnterSelectionMode={onEnterSelectionMode}
        onListenSelected={onListenSelected}
        onMarkOlderRead={onMarkOlderRead}
        onMarkSelectedRead={onMarkSelectedRead}
        onRefresh={onRefresh}
        onSetSelectedKind={onSetSelectedKind}
        onShareSelected={onShareSelected}
      />
    )
  }

  if (railMode && !homeMode) {
    return (
      <ListControlRail
        articleListError={articleListError}
        articleListUpdatedAt={articleListUpdatedAt}
        closeSearchModal={closeSearchModal}
        count={count}
        dockToolsRef={dockToolsRef}
        docked={docked}
        entryListRef={entryListRef}
        feed={feed}
        filterDate={filterDate}
        filterString={filterString}
        getCountLabel={getCountLabel}
        handleConfirmSearch={handleConfirmSearch}
        handleModalInputChange={handleModalInputChange}
        id={id}
        infoFrom={infoFrom}
        infoId={infoId}
        isArticleListReady={isArticleListReady}
        listEntries={listEntries}
        listTools={listTools}
        markAllAction={markAllAction}
        modalInputValue={modalInputValue}
        openSearchModal={openSearchModal}
        orderDirection={orderDirection}
        polyglot={polyglot}
        railCalendarVisible={railCalendarVisible}
        railTarget={railTarget}
        searchLabel={searchLabel}
        searchModalVisible={searchModalVisible}
        selectedCount={selectedCount}
        selectedUnreadCount={selectedUnreadCount}
        selectionAvailable={selectionAvailable}
        selectionBusy={selectionBusy}
        selectionMode={selectionMode}
        selectionTriggerRef={selectionTriggerRef}
        setRailCalendarVisible={setRailCalendarVisible}
        showDateFilter={showDateFilter}
        sortLabel={sortLabel}
        title={title}
        toggleOrderDirection={toggleOrderDirection}
        onCancelSelection={onCancelSelection}
        onEnterSelectionMode={onEnterSelectionMode}
        onListenSelected={onListenSelected}
        onMarkOlderRead={onMarkOlderRead}
        onMarkSelectedRead={onMarkSelectedRead}
        onRefresh={onRefresh}
        onSetSelectedKind={onSetSelectedKind}
        onShareSelected={onShareSelected}
      />
    )
  }

  return (
    <div
      className={`search-and-sort-bar${homeMode ? " search-and-sort-bar-home" : ""}${selectionMode ? " search-and-sort-bar-selection" : ""}`}
      style={{ width: isBelowMedium || fullWidth ? "100%" : 370 }}
    >
      <SidebarTrigger />
      {!homeMode && (
        <div className={`page-info${infoFrom === "feed" ? " page-info-feed" : ""}`}>
          {infoFrom === "feed" && showFeedIcon && feed && (
            <FeedSourceMark className="feed-header-source-mark" feed={feed} size={20} />
          )}
          <div className="title-container">
            {title ? (
              <Typography.Ellipsis
                expandable={false}
                showTooltip={!isBelowMedium}
                style={{ fontWeight: 500 }}
              >
                {title}
              </Typography.Ellipsis>
            ) : (
              <div className="placeholder-title"></div>
            )}
          </div>
          {isArticleListReady && !articleListError && count >= 0 && (
            <Typography.Text className="count-label">({count})</Typography.Text>
          )}
        </div>
      )}
      <div className="button-group">
        <ArticleSelectionControls
          available={selectionAvailable}
          busy={selectionBusy}
          disabled={!isArticleListReady || articleListError}
          mode={selectionMode}
          selectTriggerRef={selectionTriggerRef}
          selectedCount={selectedCount}
          selectedUnreadCount={selectedUnreadCount}
          onCancel={onCancelSelection}
          onEnter={onEnterSelectionMode}
          onListen={onListenSelected}
          onMarkAsRead={onMarkSelectedRead}
          onSetKind={onSetSelectedKind}
          onShare={onShareSelected}
        />
        {!selectionMode && (
          <>
            <UndoSlot permanent={!homeMode} />
            <ActiveButton
              active={!!filterString}
              expanded={searchModalVisible}
              icon={<IconSearch aria-hidden="true" />}
              tooltip={searchLabel}
              onClick={openSearchModal}
            />
            {showDateFilter && (
              <DateFilter filterDate={filterDate} from={infoFrom} polyglot={polyglot} />
            )}
            {!homeMode && (
              <CustomTooltip mini content={sortLabel}>
                <Button
                  aria-label={sortLabel}
                  className="nf-glass-control"
                  shape="circle"
                  size="small"
                  icon={
                    orderDirection === "desc" ? (
                      <IconSortDescending aria-hidden="true" />
                    ) : (
                      <IconSortAscending aria-hidden="true" />
                    )
                  }
                  onClick={toggleOrderDirection}
                />
              </CustomTooltip>
            )}
          </>
        )}
      </div>
      {homeRefresh}
      {!homeMode && <ActiveSmartView />}
      <SearchModal
        filterDate={filterDate}
        source={homeMode ? "home" : infoFrom}
        sourceId={infoId}
        value={modalInputValue}
        visible={searchModalVisible}
        onCancel={closeSearchModal}
        onChange={handleModalInputChange}
        onConfirm={handleConfirmSearch}
        onOpenView={() => {
          setActiveContent(null)
          entryListRef.current?.getScrollElement()?.scroll({ top: 0 })
        }}
      />
    </div>
  )
}

export default SearchAndSortBar
