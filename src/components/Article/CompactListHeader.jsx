import { IconSearch, IconSortAscending, IconSortDescending } from "@arco-design/web-react/icon"

import ActiveDateFilter from "./ActiveDateFilter.jsx"
import ActiveSmartView from "./ActiveSmartView.jsx"
import ArticleSelectionControls from "./ArticleSelectionControls.jsx"
import ArticleStatusFilter from "./ArticleStatusFilter.jsx"
import DateFilter from "./ListDateFilter.jsx"
import { ActiveButton, COMPACT_TITLE_WRAP_CLASS, UpdatedLabel } from "./ListHeaderControls.jsx"
import ListOptionsMenu from "./ListOptionsMenu.jsx"
import { CompactSearchPanel } from "./ListSearch.jsx"
import ListTitlePicker from "./ListTitlePicker.jsx"

import SourceHeaderMark from "@/components/ui/SourceHeaderMark"
import UndoSlot from "@/components/ui/UndoSlot"
import useDateLabels from "@/hooks/useDateLabels"
import { setActiveContent } from "@/store/contentState"

const CompactListHeader = ({
  articleListError,
  articleListUpdatedAt,
  calendarVisible,
  closeSearchModal,
  compactTitleRef,
  compactTitleWraps,
  count,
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
  isHeaderCollapsed,
  markAllAction,
  modalInputValue,
  navigate,
  openSearchModal,
  orderDirection,
  polyglot,
  searchButtonRef,
  searchLabel,
  searchModalVisible,
  searchPanelId,
  selectedCount,
  selectedUnreadCount,
  selectionAvailable,
  selectionBusy,
  selectionMode,
  selectionTriggerRef,
  setCalendarVisible,
  showDateFilter,
  showFeedIcon,
  sortLabel,
  title,
  toggleOrderDirection,
  undoNotice,
  onCancelSelection,
  onEnterSelectionMode,
  onMarkOlderRead,
  onMarkSelectedClickbait,
  onMarkSelectedNotClickbait,
  onMarkSelectedRead,
  onRefresh,
  onShareSelected,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  const { formatListDate } = useDateLabels()
  const sortIcon =
    orderDirection === "desc" ? (
      <IconSortDescending aria-hidden="true" />
    ) : (
      <IconSortAscending aria-hidden="true" />
    )

  return (
    <div
      className={`search-and-sort-bar search-and-sort-bar-compact${selectionMode ? " search-and-sort-bar-selection" : ""}${isHeaderCollapsed ? " list-header-collapsed" : ""}`}
      style={{ width: "100%" }}
    >
      {selectionMode ? (
        <div className="list-header-row list-header-selection">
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
            onMarkClickbait={onMarkSelectedClickbait}
            onMarkNotClickbait={onMarkSelectedNotClickbait}
            onShare={onShareSelected}
          />
        </div>
      ) : (
        <>
          {/* The source's name owns the title row; its count sits with "Updated …" below. */}
          <div className="list-header-row">
            {showFeedIcon && infoFrom === "feed" && feed && (
              <SourceHeaderMark className="list-header-favicon" feed={feed} />
            )}
            <div ref={compactTitleRef} className="list-header-title">
              <ListTitlePicker
                current={{ from: infoFrom, id }}
                title={title}
                className={`list-header-name list-title${
                  compactTitleWraps ? ` ${COMPACT_TITLE_WRAP_CLASS}` : ""
                }`}
              />
            </div>
            <ActiveButton
              plain
              active={!!filterString}
              buttonRef={searchButtonRef}
              controls={searchModalVisible ? searchPanelId : undefined}
              expanded={searchModalVisible}
              hasPopup={null}
              icon={<IconSearch aria-hidden="true" />}
              tooltip={searchLabel}
              onClick={searchModalVisible ? closeSearchModal : openSearchModal}
            />
            <ListOptionsMenu
              canMarkOlder={infoFrom !== "history"}
              canOpenHistory={infoFrom !== "history"}
              disabled={!isArticleListReady || Boolean(articleListError)}
              markAllAction={markAllAction}
              polyglot={polyglot}
              selectionAvailable={selectionAvailable}
              showDateFilter={showDateFilter}
              sortIcon={sortIcon}
              sortValue={sortLabel}
              sourceFeed={infoFrom === "feed" ? feed : null}
              triggerRef={selectionTriggerRef}
              dateValue={
                filterDate ? formatListDate(filterDate) : polyglot.t("article_list.menu_date_any")
              }
              onEnterSelection={onEnterSelectionMode}
              onMarkOlderRead={onMarkOlderRead}
              onOpenDate={() => setCalendarVisible(true)}
              onOpenHistory={() => navigate("/history")}
              onRefresh={() => void onRefresh?.()}
              onToggleSort={toggleOrderDirection}
            />
            {showDateFilter && (
              <DateFilter
                anchored
                filterDate={filterDate}
                from={infoFrom}
                polyglot={polyglot}
                visible={calendarVisible}
                onVisibleChange={setCalendarVisible}
              />
            )}
          </div>
          {searchModalVisible && (
            <CompactSearchPanel
              filterDate={filterDate}
              id={searchPanelId}
              source={infoFrom}
              sourceId={infoId}
              value={modalInputValue}
              onCancel={closeSearchModal}
              onChange={handleModalInputChange}
              onConfirm={handleConfirmSearch}
              onOpenView={() => {
                setActiveContent(null)
                entryListRef.current?.getScrollElement()?.scroll({ top: 0 })
              }}
            />
          )}
          {/* Collapses on scroll down (useListHeaderCollapse); the title row stays. */}
          <div className="list-header-collapsible">
            <div className="list-header-collapsible-inner">
              <div className="list-header-row list-header-row-secondary">
                <ArticleStatusFilter source={infoFrom} variant="pills" />
                {/* The Undo offer has a fixed place: in place of the count / "Updated" block, so
                    neither the row's height nor the filter pills move by a pixel. */}
                <UndoSlot className="list-header-undo-pill" look="pill" />
                {!undoNotice && isArticleListReady && !articleListError && (
                  <div className="list-header-status">
                    {count >= 0 && (
                      <span className="list-header-meta list-header-count">{getCountLabel()}</span>
                    )}
                    <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
                  </div>
                )}
              </div>
              <ActiveDateFilter />
            </div>
          </div>
          <ActiveSmartView />
        </>
      )}
    </div>
  )
}

export default CompactListHeader
