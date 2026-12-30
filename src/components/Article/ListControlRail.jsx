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
import SourceHeaderMark from "@/components/ui/SourceHeaderMark"
import useDateLabels from "@/hooks/useDateLabels"
import useListActionHost from "@/hooks/useListActionHost"
import { setActiveContent } from "@/store/contentState"
import { articleListLayoutState } from "@/store/settingsState"
import { openSourceLook } from "@/store/sourceLookState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"
import { LIST_RAIL_BUTTON_ORDER, resolveListRailVisibleButtons } from "@/utils/list-rail-buttons"
import { pickHeroImage } from "@/utils/list-views"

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
  listRailButtons,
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
  const isSourceView = infoFrom === "category" || infoFrom === "feed"
  const showCount = isArticleListReady && !articleListError && count >= 0
  // The magazine shows the first story's photo in the story itself (FeedMagazineItem).
  const isMagazine = useStore(articleListLayoutState) === "editorial" && !filterString?.trim()
  const hero = isSourceView && !isMagazine ? pickHeroImage(listEntries) : null
  const sortIcon =
    orderDirection === "desc" ? (
      <IconSortDescending aria-hidden="true" />
    ) : (
      <IconSortAscending aria-hidden="true" />
    )
  // The owner chooses which buttons stay in the rail (Settings > Appearance > List buttons);
  // the rest move to the rail's More, which closes the first group so Mark all stays last. A
  // button that does not apply to this list today appears neither in the rail nor in More.
  const chosenRailButtons = new Set(resolveListRailVisibleButtons(listRailButtons))
  const selectApplicable = selectionAvailable && !selectionMode
  const railButtonApplicable = {
    "mark-all": infoFrom !== "history",
    date: showDateFilter,
    older: infoFrom !== "history",
    refresh: true,
    search: true,
    select: selectApplicable,
    sort: true,
  }
  const showRailButton = (key) => !docked && railButtonApplicable[key] && chosenRailButtons.has(key)
  const hiddenRailKeys = LIST_RAIL_BUTTON_ORDER.filter(
    (key) =>
      railButtonApplicable[key] && (docked ? key !== "mark-all" : !chosenRailButtons.has(key)),
  )
  const showRailMore = hiddenRailKeys.length > 0
  // An active search or date filter whose button is hidden stays noticeable on More.
  const railMoreActive =
    (!showRailButton("search") && !!filterString) ||
    (!showRailButton("date") && isArticleListDateFilterActive({ from: infoFrom, filterDate }))
  const railMoreKeys = [...hiddenRailKeys, "look", "choose-buttons"]
  const [railMoreTarget, setRailMoreTarget] = useState(null)
  const [dockMoreTarget, setDockMoreTarget] = useState(null)
  // Beside a story on an open book, More stands in the bar of the filters with the rest of the rail.
  const moreHost = useListActionHost(
    showRailMore ? (docked ? dockMoreTarget : railMoreTarget) : null,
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
        />
      )}
      {showRailButton("sort") && (
        <CustomTooltip mini content={sortLabel}>
          <Button
            aria-label={sortLabel}
            className="nf-glass-control list-rail-button"
            icon={sortIcon}
            shape="circle"
            onClick={toggleOrderDirection}
          />
        </CustomTooltip>
      )}
      {showRailButton("select") && (
        <CustomTooltip mini content={polyglot.t("article_selection.select_articles")}>
          {/* Arco's Trigger wraps a disabled Button in a span and moves the button's className onto
              that span, so the button loses the rail's size and glass classes. This slot is the
              tooltip's child instead, and the disabled button keeps its own classes. */}
          <span className="list-rail-button-slot">
            <Button
              ref={selectionTriggerRef}
              aria-label={polyglot.t("article_selection.select_articles")}
              className="nf-glass-control list-rail-button article-selection-trigger"
              disabled={!isArticleListReady || Boolean(articleListError)}
              icon={<IconCheckSquare aria-hidden="true" />}
              shape="circle"
              onClick={onEnterSelectionMode}
            />
          </span>
        </CustomTooltip>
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
        searchLabel={searchLabel}
        searchValue={filterString || undefined}
        selectionAvailable={selectionAvailable}
        showDateFilter={showDateFilter}
        sortIcon={sortIcon}
        sortValue={sortLabel}
        sourceFeed={infoFrom === "feed" ? feed : undefined}
        // Selecting starts here where the rail has no Select: the focus comes back here after it.
        triggerRef={showRailButton("select") ? railMoreTriggerRef : selectionTriggerRef}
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
    <div className="list-title-line">
      <ListTitlePicker current={{ from: infoFrom, id }} title={title} />
      {showCount && !isSourceView && <span className="list-title-count">{getCountLabel()}</span>}
      {!isSourceView && isArticleListReady && !articleListError && (
        <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
      )}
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
            <p className="list-hero-count">
              {showCount && <span>{getCountLabel()}</span>}
              {isArticleListReady && !articleListError && (
                <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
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
