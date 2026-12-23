import { Button, Divider, Dropdown, Input, Menu, Tooltip, Typography } from "@arco-design/web-react"
import {
  IconCalendar,
  IconCheck,
  IconCheckSquare,
  IconClockCircle,
  IconDown,
  IconFolder,
  IconHistory,
  IconLeft,
  IconMore,
  IconQuestionCircle,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSortAscending,
  IconSortDescending,
  IconUp,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import {
  Fragment,
  lazy,
  memo,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { useHotkeys } from "react-hotkeys-hook"
import { useNavigate, useParams } from "react-router"

import ActiveSmartView from "./ActiveSmartView.jsx"
import ArticleSelectionControls from "./ArticleSelectionControls.jsx"
import ArticleStatusFilter from "./ArticleStatusFilter.jsx"
import ListTitlePicker from "./ListTitlePicker.jsx"
import SidebarTrigger from "./SidebarTrigger.jsx"
import SmartViews from "./SmartViews.jsx"

import HomeHeader from "@/components/Home/HomeHeader"
import AccessibleModal from "@/components/ui/AccessibleModal"
import CustomTooltip from "@/components/ui/CustomTooltip"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import UndoSlot from "@/components/ui/UndoSlot"
import useContentContext from "@/hooks/useContentContext"
import { polyglotState } from "@/hooks/useLanguage"
import useListHeaderCollapse from "@/hooks/useListHeaderCollapse"
import useModalToggle from "@/hooks/useModalToggle"
import useScreenWidth from "@/hooks/useScreenWidth"
import useTitleWrap from "@/hooks/useTitleWrap"
import useWindowClass from "@/hooks/useWindowClass"
import {
  contentState,
  dynamicCountState,
  filteredEntriesState,
  setActiveContent,
  setFilterDate,
  setFilterString,
} from "@/store/contentState"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import { duplicateHotkeysState, hotkeysState } from "@/store/hotkeysState"
import { searchRequestState } from "@/store/searchRequestState"
import { listRailButtonsState, settingsState, updateSettings } from "@/store/settingsState"
import { AGE_BASED_READ_PRESETS } from "@/utils/age-based-mark-read"
import {
  isArticleListDateFilterActive,
  isArticleListDateFilterVisible,
} from "@/utils/article-list-filter-scope"
import {
  createArticleListSearchScopeKey,
  resolveArticleListSearchInputValue,
} from "@/utils/article-list-search-scope"
import { fallbackTint } from "@/utils/card-tint"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { formatLocalizedDate, generateRelativeTime, getStartOfToday } from "@/utils/date"
import { LIST_RAIL_BUTTON_ORDER, resolveListRailVisibleButtons } from "@/utils/list-rail-buttons"
import { pickHeroImage } from "@/utils/list-views"
import { SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"
import { undoNoticeState } from "@/utils/undo-notice"
import "./SearchAndSortBar.css"
import "./ListChrome.css"

// The query field shared by the search dialog and the compact inline search: same label, syntax
// help and Enter-to-search, so both keep the existing search semantics.
const SearchQueryInput = ({ inputRef, value, onCancel, onChange, onConfirm }) => {
  const { polyglot } = useStore(polyglotState)
  const tooltipLines = polyglot.t("search.article_tooltip").split("\n")

  const handleKeyDown = (event) => {
    if (event.key === "Enter") {
      onConfirm(value)
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }

  return (
    <Input.Search
      ref={inputRef}
      allowClear
      aria-label={polyglot.t("search.article_input_label")}
      placeholder={polyglot.t("search.article_placeholder")}
      value={value}
      prefix={
        <Tooltip
          mini
          trigger={["hover", "click"]}
          content={
            <div>
              {tooltipLines.map((line, index) => (
                <Fragment key={`tooltip-line-${index}`}>
                  {line}
                  {index < tooltipLines.length - 1 && <br />}
                </Fragment>
              ))}
            </div>
          }
        >
          <Button
            aria-label={polyglot.t("search.syntax_help")}
            className="search-syntax-help"
            icon={<IconQuestionCircle aria-hidden="true" />}
            shape="circle"
            size="mini"
            type="text"
          />
        </Tooltip>
      }
      onChange={onChange}
      onKeyDown={handleKeyDown}
    />
  )
}

const SearchModal = memo(
  ({ value, visible, onCancel, onConfirm, onChange, source, sourceId, filterDate, onOpenView }) => {
    const { polyglot } = useStore(polyglotState)
    const searchInputRef = useRef(null)

    const handleAfterOpen = () => searchInputRef.current?.focus()

    const modalTitle = polyglot.t("search.search")

    return (
      <AccessibleModal
        afterOpen={handleAfterOpen}
        className="search-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
        title={modalTitle}
        visible={visible}
        footer={
          <>
            <Button onClick={onCancel}>{polyglot.t("search.cancel")}</Button>
            <Button type="primary" onClick={() => onConfirm(value)}>
              {polyglot.t("search.confirm")}
            </Button>
          </>
        }
        onCancel={onCancel}
      >
        <div className="search-modal-content">
          <SearchQueryInput
            inputRef={searchInputRef}
            value={value}
            onChange={onChange}
            onConfirm={onConfirm}
          />
        </div>
        {visible && (
          <SmartViews
            filterDate={filterDate}
            query={value}
            source={source}
            sourceId={sourceId}
            onClose={onCancel}
            onOpenView={onOpenView}
          />
        )}
      </AccessibleModal>
    )
  },
)
SearchModal.displayName = "SearchModal"

// Compact lists search in place: the field sits at the top of the list instead of in a dialog,
// and saved views stay one tap away, collapsed below it.
const CompactSearchPanel = ({
  filterDate,
  id,
  source,
  sourceId,
  value,
  onCancel,
  onChange,
  onConfirm,
  onOpenView,
}) => {
  const { polyglot } = useStore(polyglotState)
  const [viewsOpen, setViewsOpen] = useState(false)
  const viewsId = useId()
  const inputRef = useRef(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  return (
    <div className="list-search-panel" id={id} role="search">
      <div className="list-search-row">
        <SearchQueryInput
          inputRef={inputRef}
          value={value}
          onCancel={onCancel}
          onChange={onChange}
          onConfirm={onConfirm}
        />
        <Button className="list-search-cancel" type="text" onClick={onCancel}>
          {polyglot.t("search.cancel")}
        </Button>
      </div>
      <Button
        aria-controls={viewsId}
        aria-expanded={viewsOpen}
        className="list-search-views-toggle"
        icon={viewsOpen ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
        type="text"
        onClick={() => setViewsOpen((open) => !open)}
      >
        {polyglot.t("search.saved_views")}
      </Button>
      <div hidden={!viewsOpen} id={viewsId}>
        {viewsOpen && (
          <SmartViews
            filterDate={filterDate}
            query={value}
            source={source}
            sourceId={sourceId}
            onClose={onCancel}
            onOpenView={onOpenView}
          />
        )}
      </div>
    </div>
  )
}

const ActiveButton = ({
  active,
  buttonRef,
  className,
  controls,
  expanded,
  hasPopup = "dialog",
  icon,
  plain = false,
  tooltip,
  onClick,
}) => (
  <CustomTooltip mini content={tooltip}>
    <Button
      ref={buttonRef}
      aria-controls={controls}
      aria-expanded={expanded}
      aria-haspopup={hasPopup}
      aria-label={tooltip}
      icon={icon}
      shape="circle"
      size="small"
      className={classNames(
        plain ? "list-header-button" : "nf-glass-control",
        {
          "list-header-button-active": plain && active,
          "nf-glass-control-active": !plain && active,
        },
        className,
      )}
      onClick={onClick}
    />
  </CustomTooltip>
)

// The date picker is large and only opens on demand. Its trigger renders immediately and the
// picker module is requested as soon as the browser is idle, so it is normally ready before use.
const loadDatePicker = () => import("@/arco-date-picker")
const DatePicker = lazy(loadDatePicker)

const DateFilter = ({
  anchored = false,
  className,
  filterDate,
  from,
  polyglot,
  onVisibleChange,
  visible,
}) => {
  // Anchored: the compact list menu owns the open state and the picker hangs off an invisible anchor.
  const [ownVisible, setOwnVisible] = useState(false)
  const calendarVisible = anchored ? visible : ownVisible
  const setCalendarVisible = anchored ? onVisibleChange : setOwnVisible
  const selectDateLabel = polyglot.t("search.select_date")

  useEffect(() => {
    const request = globalThis.requestIdleCallback ?? ((callback) => setTimeout(callback, 200))
    const cancel = globalThis.cancelIdleCallback ?? clearTimeout
    const handle = request(() => void loadDatePicker())
    return () => cancel(handle)
  }, [])

  const setDateAndClose = (date) => {
    setFilterDate(date)
    setCalendarVisible(false)
  }

  const calendarTrigger = (onClick) =>
    anchored ? (
      <span aria-hidden="true" className="list-header-date-anchor" />
    ) : (
      <CustomTooltip mini content={selectDateLabel}>
        <Button
          aria-expanded={calendarVisible}
          aria-haspopup="dialog"
          aria-label={selectDateLabel}
          icon={<IconCalendar aria-hidden="true" />}
          shape="circle"
          size="small"
          className={classNames("nf-glass-control", className, {
            "nf-glass-control-active": isArticleListDateFilterActive({ from, filterDate }),
          })}
          onClick={onClick}
        />
      </CustomTooltip>
    )

  return (
    // The fallback is the same trigger, so nothing shifts while the picker loads; a click made
    // before then opens the picker as soon as it arrives.
    <Suspense fallback={calendarTrigger(() => setCalendarVisible(true))}>
      <DatePicker
        popupVisible={calendarVisible}
        position={anchored ? "br" : className ? "left" : "bottom"}
        showNowBtn={false}
        triggerElement={calendarTrigger()}
        value={filterDate}
        extra={
          <div className="calendar-actions">
            <Button
              long
              size="mini"
              type="primary"
              onClick={() => setDateAndClose(getStartOfToday())}
            >
              {polyglot.t("search.today")}
            </Button>
            <Button long size="mini" onClick={() => setDateAndClose(null)}>
              {polyglot.t("search.clear_date")}
            </Button>
          </div>
        }
        triggerProps={{
          boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
          className: "mobile-date-picker-popup",
        }}
        onChange={setFilterDate}
        onVisibleChange={setCalendarVisible}
      />
    </Suspense>
  )
}

// Phones: a source name that does not fit its row at full size steps down a size and may take two
// lines instead of being cut to "MUNDO M…" beside the search and options buttons (useTitleWrap
// measures the row; the character count cannot tell).
const COMPACT_TITLE_WRAP_CLASS = "list-header-name-long"

// "Updated 2 minutes ago", refreshed every 30 seconds without touching the list itself.
const UpdatedLabel = ({ polyglot, updatedAt }) => {
  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = globalThis.setInterval(() => setTick((tick) => tick + 1), 30_000)
    return () => globalThis.clearInterval(timer)
  }, [])

  if (!updatedAt) {
    return null
  }

  return (
    <span className="list-header-meta list-header-updated">
      {polyglot.t("article_list.updated_at", {
        time: generateRelativeTime(new Date(updatedAt).toISOString(), false),
      })}
    </span>
  )
}

const ListMenuItem = ({ icon, label, value }) => (
  <div className="list-menu-item">
    {icon}
    <span className="list-menu-item-label">{label}</span>
    {value && <span className="list-menu-item-value">{value}</span>}
  </div>
)

// Compact lists group bulk actions in More; the rail's More (wide windows) shows only the
// actions the owner moved out of the rail, plus Search when hidden, and "Choose buttons" last.
// `keys` picks the items; the phone menu passes none and gets today's full set.
const ListOptionsMenu = ({
  active = false,
  canMarkOlder,
  canOpenHistory,
  dateValue,
  disabled,
  keys,
  polyglot,
  railTrigger = false,
  searchLabel,
  searchValue,
  selectionAvailable,
  showDateFilter,
  sortIcon,
  sortValue,
  triggerRef,
  onEnterSelection,
  markAllAction,
  onMarkOlderRead,
  onOpenDate,
  onOpenHistory,
  onOpenSearch,
  onRefresh,
  onToggleSort,
}) => {
  const { setSettingsModalVisible, setSettingsTabsActiveTab } = useModalToggle()
  const [visible, setVisible] = useState(false)
  const [view, setView] = useState("main")
  const keepOpenRef = useRef(false)
  const menuId = `list-options-menu-${useId()}`
  const menuLabel = polyglot.t("article_list.menu_label")

  useEffect(() => {
    if (!visible) {
      return
    }
    const frame = globalThis.requestAnimationFrame(() => {
      document
        .querySelector(`#${CSS.escape(menuId)}`)
        ?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
        ?.focus({ preventScroll: true })
    })
    return () => globalThis.cancelAnimationFrame(frame)
  }, [menuId, view, visible])

  useEffect(() => {
    if (!visible) {
      return
    }
    const handleEscape = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault()
        setVisible(false)
        setView("main")
        globalThis.requestAnimationFrame(() => triggerRef?.current?.focus({ preventScroll: true }))
      }
    }
    document.addEventListener("keydown", handleEscape)
    return () => document.removeEventListener("keydown", handleEscape)
  }, [triggerRef, visible])

  const handleVisibleChange = (nextVisible) => {
    if (!nextVisible && keepOpenRef.current) {
      keepOpenRef.current = false
      return
    }
    setVisible(nextVisible)
    if (!nextVisible) {
      setView("main")
      globalThis.requestAnimationFrame(() => triggerRef?.current?.focus({ preventScroll: true }))
    }
  }

  const handleClickItem = (key) => {
    if (key === "older" || key === "back") {
      keepOpenRef.current = true
      setView(key === "older" ? "older" : "main")
      return
    }
    setVisible(false)
    setView("main")
    switch (key) {
      case "search": {
        onOpenSearch?.()

        break
      }
      case "choose-buttons": {
        setSettingsTabsActiveTab(SETTINGS_TAB_KEYS.APPEARANCE)
        setSettingsModalVisible(true)

        break
      }
      case "refresh": {
        onRefresh()

        break
      }
      case "select": {
        onEnterSelection()

        break
      }
      case "date": {
        onOpenDate()

        break
      }
      case "sort": {
        onToggleSort()

        break
      }
      case "history": {
        onOpenHistory()

        break
      }
      case "mark-all": {
        markAllAction?.run()

        break
      }
      case "settings": {
        setSettingsModalVisible(true)

        break
      }
      default: {
        if (key.startsWith("older-")) {
          onMarkOlderRead(Number(key.slice("older-".length)))
        }
      }
    }
  }

  // Arco's Menu reads its direct children, so the items are plain arrays rather than fragments.
  // The item groups keep the phone menu's dividers; a group with no item leaves no divider behind.
  const itemGroups = [
    ["search"],
    ["refresh", "mark-all", "select"],
    ["date", "sort", "older"],
    ["history", "settings", "choose-buttons"],
  ]
  const activeKeys = keys ?? [
    "refresh",
    "mark-all",
    "select",
    "date",
    "sort",
    "older",
    "history",
    "settings",
  ]
  const buildItem = (key) => {
    switch (key) {
      case "search": {
        return (
          <Menu.Item key="search">
            <ListMenuItem
              icon={<IconSearch aria-hidden="true" />}
              label={searchLabel ?? polyglot.t("search.search")}
              value={searchValue}
            />
          </Menu.Item>
        )
      }
      case "refresh": {
        return (
          <Menu.Item key="refresh" disabled={disabled}>
            <ListMenuItem
              icon={<IconRefresh aria-hidden="true" />}
              label={polyglot.t("article_list.refresh_tooltip")}
            />
          </Menu.Item>
        )
      }
      case "mark-all": {
        return (
          canMarkOlder && (
            <Menu.Item key="mark-all" aria-disabled={!markAllAction} disabled={!markAllAction}>
              <ListMenuItem
                icon={<IconCheck aria-hidden="true" />}
                label={polyglot.t("article_list.mark_all_as_read_tooltip")}
              />
            </Menu.Item>
          )
        )
      }
      case "select": {
        return (
          selectionAvailable && (
            <Menu.Item key="select" disabled={disabled}>
              <ListMenuItem
                icon={<IconCheckSquare aria-hidden="true" />}
                label={polyglot.t("article_selection.select_articles")}
              />
            </Menu.Item>
          )
        )
      }
      case "date": {
        return (
          showDateFilter && (
            <Menu.Item key="date">
              <ListMenuItem
                icon={<IconCalendar aria-hidden="true" />}
                label={polyglot.t("article_list.menu_date")}
                value={dateValue}
              />
            </Menu.Item>
          )
        )
      }
      case "sort": {
        return (
          <Menu.Item key="sort">
            <ListMenuItem
              icon={sortIcon}
              label={polyglot.t("article_list.menu_sort")}
              value={sortValue}
            />
          </Menu.Item>
        )
      }
      case "older": {
        return (
          canMarkOlder && (
            <Menu.Item key="older" disabled={disabled}>
              <ListMenuItem
                icon={<IconClockCircle aria-hidden="true" />}
                label={polyglot.t("article_list.mark_older_as_read_tooltip")}
              />
            </Menu.Item>
          )
        )
      }
      case "history": {
        return (
          canOpenHistory && (
            <Menu.Item key="history">
              <ListMenuItem
                icon={<IconHistory aria-hidden="true" />}
                label={polyglot.t("sidebar.history")}
              />
            </Menu.Item>
          )
        )
      }
      case "settings": {
        return (
          <Menu.Item key="settings" aria-haspopup="dialog">
            <ListMenuItem
              icon={<IconSettings aria-hidden="true" />}
              label={polyglot.t("sidebar.settings")}
            />
          </Menu.Item>
        )
      }
      case "choose-buttons": {
        return (
          <Menu.Item key="choose-buttons" aria-haspopup="dialog">
            <ListMenuItem
              icon={<IconSettings aria-hidden="true" />}
              label={polyglot.t("article_list.menu_choose_buttons")}
            />
          </Menu.Item>
        )
      }
      default: {
        return null
      }
    }
  }
  const mainItems = []
  for (const group of itemGroups) {
    const groupItems = group
      .filter((key) => activeKeys.includes(key))
      .map((key) => buildItem(key))
      .filter(Boolean)
    if (groupItems.length === 0) {
      continue
    }
    if (mainItems.length > 0) {
      mainItems.push(<Divider key={`divider-${mainItems.length}`} className="list-menu-divider" />)
    }
    mainItems.push(...groupItems)
  }
  const olderItems = [
    <Menu.Item key="back">
      <ListMenuItem
        icon={<IconLeft aria-hidden="true" />}
        label={polyglot.t("article_list.menu_back")}
      />
    </Menu.Item>,
    <Divider key="divider-presets" className="list-menu-divider" />,
    ...AGE_BASED_READ_PRESETS.map((days) => (
      <Menu.Item key={`older-${days}`}>
        <ListMenuItem
          label={polyglot.t("article_list.mark_older_as_read_preset", {
            age: polyglot.t("date.days", days),
          })}
        />
      </Menu.Item>
    )),
  ]

  return (
    <Dropdown
      popupVisible={visible}
      position="br"
      trigger="click"
      droplist={
        <Menu
          className="mobile-action-menu list-options-menu"
          id={menuId}
          onClickMenuItem={handleClickItem}
        >
          {view === "older" ? olderItems : mainItems}
        </Menu>
      }
      onVisibleChange={handleVisibleChange}
    >
      <Button
        ref={triggerRef}
        aria-controls={visible ? menuId : undefined}
        aria-expanded={visible}
        aria-haspopup="menu"
        aria-label={menuLabel}
        icon={<IconMore aria-hidden="true" />}
        shape="circle"
        size="small"
        className={classNames(
          railTrigger
            ? "nf-glass-control list-rail-button list-options-trigger"
            : "list-header-button list-options-trigger mark-older-read-trigger",
          { "nf-glass-control-active": railTrigger && active },
        )}
      />
    </Dropdown>
  )
}

const SearchAndSortBar = ({
  fullWidth = false,
  homeMode = false,
  // Rail windows: the header scrolls with the list and its buttons go to the control rail.
  railTarget = null,
  railMode = false,
  selectionAvailable = false,
  selectionMode = false,
  selectedCount = 0,
  selectionBusy = false,
  selectionTriggerRef,
  onEnterSelectionMode,
  onCancelSelection,
  markAllAction,
  onMarkOlderRead,
  onMarkSelectedRead,
  onMarkSelectedClickbait,
  onMarkSelectedNotClickbait,
  onRefresh,
}) => {
  const {
    activeContent,
    articleListError,
    articleListUpdatedAt,
    filterDate,
    filterString,
    infoFrom,
    infoId,
    isArticleListReady,
  } = useStore(contentState, {
    keys: [
      "activeContent",
      "articleListError",
      "articleListUpdatedAt",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "isArticleListReady",
    ],
  })
  const { orderDirection, showFeedIcon, showStatus } = useStore(settingsState, {
    keys: ["orderDirection", "showFeedIcon", "showStatus"],
  })
  const listRailButtons = useStore(listRailButtonsState)
  const { polyglot } = useStore(polyglotState)
  const feeds = useStore(catalogFeedsState)
  const categories = useStore(catalogCategoriesState)
  const dynamicCount = useStore(dynamicCountState)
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
  const railMoreTriggerRef = useRef(null)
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
  const searchScopeKey = createArticleListSearchScopeKey({
    from: infoFrom,
    id: infoId,
    showStatus,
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

  const getCountLabel = () => {
    if (infoFrom !== "history" && showStatus === "unread") {
      return polyglot.t("article_list.header_count_unread", { count })
    }
    if (infoFrom === "starred" || showStatus === "starred") {
      return polyglot.t("article_list.header_count_starred", { count })
    }
    return polyglot.t("article_list.header_count_stories", { smart_count: count })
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
      <div className="search-and-sort-bar search-and-sort-bar-home search-and-sort-bar-home-header">
        <HomeHeader
          polyglot={polyglot}
          search={
            <>
              <UndoSlot plain look="round" />
              <ActiveButton
                plain
                active={!!filterString}
                expanded={searchModalVisible}
                icon={<IconSearch aria-hidden="true" />}
                tooltip={searchLabel}
                onClick={openSearchModal}
              />
            </>
          }
        />
        <SearchModal
          filterDate={filterDate}
          source="home"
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

  if (isCompactHeader) {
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
              onCancel={onCancelSelection}
              onEnter={onEnterSelectionMode}
              onMarkAsRead={onMarkSelectedRead}
              onMarkClickbait={onMarkSelectedClickbait}
              onMarkNotClickbait={onMarkSelectedNotClickbait}
            />
          </div>
        ) : (
          <>
            {/* The source's name owns the title row; its count sits with "Updated …" below. */}
            <div className="list-header-row">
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
                triggerRef={selectionTriggerRef}
                dateValue={
                  filterDate
                    ? formatLocalizedDate(filterDate)
                    : polyglot.t("article_list.menu_date_any")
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
                  {undoNotice ? (
                    // The Undo offer has a fixed place: in place of the count / "Updated" block,
                    // so neither the row's height nor the filter pills move by a pixel.
                    <UndoSlot className="list-header-undo-pill" look="pill" />
                  ) : (
                    isArticleListReady &&
                    !articleListError && (
                      <div className="list-header-status">
                        {count >= 0 && (
                          <span className="list-header-meta list-header-count">
                            {getCountLabel()}
                          </span>
                        )}
                        <UpdatedLabel polyglot={polyglot} updatedAt={articleListUpdatedAt} />
                      </div>
                    )
                  )}
                </div>
              </div>
            </div>
            <ActiveSmartView />
          </>
        )}
      </div>
    )
  }

  if (railMode && !homeMode) {
    const isSourceView = infoFrom === "category" || infoFrom === "feed"
    const showCount = isArticleListReady && !articleListError && count >= 0
    const hero = isSourceView ? pickHeroImage(listEntries) : null
    const sourceTint = fallbackTint(Number(id)).tint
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
      "mark-all": infoFrom !== "history" && !activeContent,
      date: showDateFilter,
      older: infoFrom !== "history",
      refresh: true,
      search: true,
      select: selectApplicable,
      sort: true,
    }
    const showRailButton = (key) => railButtonApplicable[key] && chosenRailButtons.has(key)
    const hiddenRailKeys = LIST_RAIL_BUTTON_ORDER.filter(
      (key) => railButtonApplicable[key] && !chosenRailButtons.has(key),
    )
    const showRailMore = hiddenRailKeys.length > 0
    // An active search or date filter whose button is hidden stays noticeable on More.
    const railMoreActive =
      (!showRailButton("search") && !!filterString) ||
      (!showRailButton("date") && isArticleListDateFilterActive({ from: infoFrom, filterDate }))
    const railMoreKeys = [...hiddenRailKeys, "choose-buttons"]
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
        {showRailMore && (
          <span className="list-rail-more-wrap">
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
              triggerRef={railMoreTriggerRef}
              dateValue={
                filterDate
                  ? formatLocalizedDate(filterDate)
                  : polyglot.t("article_list.menu_date_any")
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
          </span>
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
          <header
            className={classNames("list-hero", { "list-hero-has-image": Boolean(hero) })}
            style={{ "--list-hero-tint": sourceTint }}
          >
            {hero && (
              <div aria-hidden="true" className="list-hero-media">
                <img key={hero.src} alt="" decoding="async" src={hero.src} />
              </div>
            )}
            <div className="list-hero-body">
              <SidebarTrigger />
              <span aria-hidden="true" className="list-hero-icon">
                {infoFrom === "feed" && feed ? (
                  <FeedSourceMark className="list-hero-favicon" feed={feed} size={28} />
                ) : (
                  <IconFolder />
                )}
              </span>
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
        <div className="list-pill-bar">
          {selectionMode ? (
            <ArticleSelectionControls
              available={selectionAvailable}
              busy={selectionBusy}
              disabled={!isArticleListReady || articleListError}
              mode={selectionMode}
              selectTriggerRef={selectionTriggerRef}
              selectedCount={selectedCount}
              onCancel={onCancelSelection}
              onEnter={onEnterSelectionMode}
              onMarkAsRead={onMarkSelectedRead}
              onMarkClickbait={onMarkSelectedClickbait}
              onMarkNotClickbait={onMarkSelectedNotClickbait}
            />
          ) : (
            infoFrom !== "history" && <ArticleStatusFilter source={infoFrom} variant="pills" />
          )}
        </div>
        <ActiveSmartView />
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
          onCancel={onCancelSelection}
          onEnter={onEnterSelectionMode}
          onMarkAsRead={onMarkSelectedRead}
          onMarkClickbait={onMarkSelectedClickbait}
          onMarkNotClickbait={onMarkSelectedNotClickbait}
        />
        {!selectionMode && (
          <>
            <UndoSlot look="round" />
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
