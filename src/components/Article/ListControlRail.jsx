import { Button } from "@arco-design/web-react"
import {
  IconCheckSquare,
  IconFolder,
  IconSearch,
  IconSortAscending,
  IconSortDescending,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useRef, useState } from "react"
import { createPortal } from "react-dom"

import ActiveDateFilter from "./ActiveDateFilter.jsx"
import ActiveSearchFilter from "./ActiveSearchFilter.jsx"
import ActiveSmartView from "./ActiveSmartView.jsx"
import ArticleSelectionControls from "./ArticleSelectionControls.jsx"
import ArticleStatusFilter from "./ArticleStatusFilter.jsx"
import DateFilter from "./ListDateFilter.jsx"
import { ActiveButton, UpdatedLabel } from "./ListHeaderControls.jsx"
import ListOptionsMenu from "./ListOptionsMenu.jsx"
import { SearchModal } from "./ListSearch.jsx"
import ListTitlePicker from "./ListTitlePicker.jsx"
import PinnedListName from "./PinnedListName.jsx"
import SidebarTrigger from "./SidebarTrigger.jsx"

import CustomTooltip from "@/components/ui/CustomTooltip"
import RailActionCell from "@/components/ui/RailActionCell"
import SourceHeaderMark from "@/components/ui/SourceHeaderMark"
import useDateLabels from "@/hooks/useDateLabels"
import useListActionHost from "@/hooks/useListActionHost"
import useListLine from "@/hooks/useListLine"
import { listRailWordsState } from "@/hooks/useListRailFit"
import { setActiveContent } from "@/store/contentState"
import { articleListLayoutState } from "@/store/settingsState"
import { openSourceLook } from "@/store/sourceLookState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"
import { resolveListRailTools } from "@/utils/list-rail-buttons"
import { pickHeroImage } from "@/utils/list-views"
import { spokenName } from "@/utils/rail-cell"

const ListControlRail = ({
  articleListError,
  articleListUpdatedAt,
  closeSearchModal,
  count,
  docked,
  dockToolsRef,
  entryListRef,
  feed,
  filterDate,
  filterString,
  getCountLabel,
  handleConfirmSearch,
  handleModalInputChange,
  id,
  infoFrom,
  infoId,
  isArticleListReady,
  listEntries,
  listTools,
  markAllAction,
  modalInputValue,
  openSearchModal,
  orderDirection,
  polyglot,
  railCalendarVisible,
  railTarget,
  searchLabel,
  searchModalVisible,
  selectedCount,
  selectedUnreadCount,
  selectionAvailable,
  selectionBusy,
  selectionMode,
  selectionTriggerRef,
  setRailCalendarVisible,
  showDateFilter,
  sortLabel,
  title,
  toggleOrderDirection,
  onCancelSelection,
  onEnterSelectionMode,
  onListenSelected,
  onMarkOlderRead,
  onMarkSelectedRead,
  onRefresh,
  onSetSelectedKind,
  onShareSelected,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  const { formatListDate } = useDateLabels()
  const railMoreTriggerRef = useRef(null)
  const hasWords = useStore(listRailWordsState)
  const isSourceView = infoFrom === "category" || infoFrom === "feed"
  const showCount = isArticleListReady && !articleListError && count >= 0
  const [lineRef, said] = useListLine()
  const saidLine = said && (
    <span aria-hidden="true" className="list-said">
      {said}
    </span>
  )
  // The magazine shows the first story's photo in the story itself (FeedMagazineItem).
  const isMagazine = useStore(articleListLayoutState) === "editorial" && !filterString?.trim()
  const hero = isSourceView && !isMagazine ? pickHeroImage(listEntries) : null
  const sortIcon =
    orderDirection === "desc" ? (
      <IconSortDescending aria-hidden="true" />
    ) : (
      <IconSortAscending aria-hidden="true" />
    )
  const { visible, menu } = resolveListRailTools(listTools, {
    source: infoFrom,
    date: showDateFilter,
    select: selectionAvailable && !selectionMode,
    docked,
  })
  const showRailButton = (key) => visible.includes(key)
  const railWord = (key) => polyglot.t(`article_list.rail.${key}`)
  const selectLabel = polyglot.t("article_selection.select_articles")
  // An active search or date filter whose button is hidden stays noticeable on More.
  const railMoreActive =
    (!showRailButton("search") && !!filterString) ||
    (!showRailButton("date") && isArticleListDateFilterActive({ from: infoFrom, filterDate }))
  const railMoreKeys = [...menu, "listen-list", "look", "choose-buttons"]
  const [railMoreTarget, setRailMoreTarget] = useState(null)
  const [dockMoreTarget, setDockMoreTarget] = useState(null)
  // Beside a story on an open book, More stands in the bar of the filters with the rest of the rail.
  const moreHost = useListActionHost(
    menu.length > 0 ? (docked ? dockMoreTarget : railMoreTarget) : null,
    () => railTarget?.querySelector("button:not(:disabled)"),
  )
  const railButtons = (
    <>
      {showRailButton("search") && (
        <ActiveButton
          active={!!filterString}
          className="list-rail-button"
          expanded={searchModalVisible}
          icon={<IconSearch aria-hidden="true" />}
          railWord={railWord("search")}
          tooltip={searchLabel}
          onClick={openSearchModal}
        />
      )}
      {showRailButton("date") && (
        <DateFilter
          className="list-rail-button"
          filterDate={filterDate}
          from={infoFrom}
          polyglot={polyglot}
          railWord={railWord("date")}
        />
      )}
      {showRailButton("sort") && (
        <RailActionCell word={railWord("sort")}>
          <CustomTooltip mini content={sortLabel}>
            <Button
              aria-label={spokenName(sortLabel, railWord("sort"))}
              className="nf-glass-control list-rail-button"
              icon={sortIcon}
              shape="circle"
              onClick={toggleOrderDirection}
            />
          </CustomTooltip>
        </RailActionCell>
      )}
      {showRailButton("select") && (
        <RailActionCell word={railWord("select")}>
          <CustomTooltip mini content={selectLabel} disabled={hasWords}>
            {/* Arco's Trigger wraps a disabled Button in a span and moves the button's className onto
                that span, so the button loses the rail's size and glass classes. This slot is the
                tooltip's child instead, and the disabled button keeps its own classes. */}
            <span className="list-rail-button-slot">
              <Button
                ref={selectionTriggerRef}
                aria-label={spokenName(selectLabel, railWord("select"))}
                className="nf-glass-control list-rail-button article-selection-trigger"
                disabled={!isArticleListReady || Boolean(articleListError)}
                icon={<IconCheckSquare aria-hidden="true" />}
                shape="circle"
                onClick={onEnterSelectionMode}
              />
            </span>
          </CustomTooltip>
        </RailActionCell>
      )}
      <span ref={setRailMoreTarget} className="list-rail-more-wrap" />
    </>
  )
  const more = (
    <>
      <ListOptionsMenu
        railTrigger
        active={railMoreActive}
        canMarkOlder={infoFrom !== "history"}
        canOpenHistory={false}
        disabled={!isArticleListReady || Boolean(articleListError)}
        keys={railMoreKeys}
        markAllAction={markAllAction}
        polyglot={polyglot}
        railWord={docked ? null : railWord("more")}
        searchLabel={searchLabel}
        searchValue={filterString || undefined}
        selectionAvailable={selectionAvailable}
        showDateFilter={showDateFilter}
        sortIcon={sortIcon}
        sortValue={sortLabel}
        sourceFeed={infoFrom === "feed" ? feed : undefined}
        // Selecting starts here where the rail has no Select: the focus comes back here after it.
        triggerRef={showRailButton("select") ? railMoreTriggerRef : selectionTriggerRef}
        updatedAt={articleListUpdatedAt}
        dateValue={
          filterDate ? formatListDate(filterDate) : polyglot.t("article_list.menu_date_any")
        }
        onEnterSelection={onEnterSelectionMode}
        onMarkOlderRead={onMarkOlderRead}
        onOpenDate={() => setRailCalendarVisible(true)}
        onOpenSearch={openSearchModal}
        onRefresh={() => void onRefresh?.()}
        onToggleSort={toggleOrderDirection}
      />
      {showDateFilter && !showRailButton("date") && (
        <DateFilter
          anchored
          filterDate={filterDate}
          from={infoFrom}
          polyglot={polyglot}
          visible={railCalendarVisible}
          onVisibleChange={setRailCalendarVisible}
        />
      )}
    </>
  )
  const titleLine = (
    <div ref={isSourceView ? undefined : lineRef} className="list-title-line">
      <ListTitlePicker current={{ from: infoFrom, id }} title={title} />
      {!isSourceView &&
        (saidLine || (
          <>
            {showCount && <span className="list-title-count">{getCountLabel()}</span>}
            {isArticleListReady && !articleListError && (
              <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
            )}
          </>
        ))}
    </div>
  )

  return (
    <>
      {isSourceView ? (
        <header className={classNames("list-hero", { "list-hero-has-image": Boolean(hero) })}>
          {hero && (
            <div aria-hidden="true" className="list-hero-media">
              <img key={hero.src} alt="" decoding="async" src={hero.src} />
            </div>
          )}
          <div className="list-hero-body">
            <SidebarTrigger />
            {infoFrom === "feed" && feed ? (
              <SourceHeaderMark
                className="list-hero-icon"
                feed={feed}
                label={polyglot.t("article_list.menu_source_look")}
                onClick={(event) => openSourceLook(feed, event)}
              />
            ) : (
              <span aria-hidden="true" className="list-hero-icon">
                <IconFolder />
              </span>
            )}
            {titleLine}
            <p ref={lineRef} className="list-hero-count">
              {saidLine || (
                <>
                  {showCount && <span>{getCountLabel()}</span>}
                  {isArticleListReady && !articleListError && (
                    <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
                  )}
                </>
              )}
            </p>
          </div>
        </header>
      ) : (
        <div className="list-title-row">
          <SidebarTrigger />
          <div className="list-title-block">{titleLine}</div>
        </div>
      )}
      <div className="list-pill-bar" data-dock-tools={docked && !selectionMode ? "" : undefined}>
        {selectionMode ? (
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
        ) : (
          <>
            <div className="list-pill-filters">
              {infoFrom !== "history" && <ArticleStatusFilter source={infoFrom} variant="pills" />}
              <ActiveSearchFilter
                onClear={() => handleConfirmSearch("")}
                onOpen={openSearchModal}
              />
              <ActiveDateFilter />
            </div>
            <PinnedListName
              feed={infoFrom === "feed" ? feed : null}
              isFolder={infoFrom === "category"}
              title={title}
              onBackToTop={() => entryListRef.current?.getScrollElement()?.scroll({ top: 0 })}
            />
          </>
        )}
        <div
          aria-label={polyglot.t("article_list.controls_label")}
          className="list-dock-tools"
          hidden={!docked || selectionMode}
          role="group"
        >
          <span ref={setDockMoreTarget} className="list-rail-more-wrap" />
          <span ref={dockToolsRef} className="list-dock-mark-tools" />
        </div>
      </div>
      <ActiveSmartView />
      {createPortal(more, moreHost)}
      {railTarget && createPortal(railButtons, railTarget)}
      <SearchModal
        filterDate={filterDate}
        source={infoFrom}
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
    </>
  )
}

export default ListControlRail
