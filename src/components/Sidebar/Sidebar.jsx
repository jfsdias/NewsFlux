import { Button, Dropdown, Menu, Popover, Skeleton, Typography } from "@arco-design/web-react"
import {
  IconCalendar,
  IconExclamationCircle,
  IconHistory,
  IconRefresh,
  IconRight,
  IconStar,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router"
import { Virtualizer } from "virtua"

const SidebarNavigationContext = createContext(null)

import AddFeed from "./AddFeed.jsx"
import MoreOptionsDropdown from "./MoreOptionsDropdown.jsx"
import Profile from "./Profile.jsx"
import SavedViewsNav from "./SavedViewsNav.jsx"
import SourceActionModals from "./SourceActionModals.jsx"
import { buildCategoryActionsMenu, buildFeedActionsMenu } from "./SourceMenus.jsx"

import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import CustomTooltip from "@/components/ui/CustomTooltip"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useAppData from "@/hooks/useAppData"
import { polyglotState } from "@/hooks/useLanguage"
import useLongPressContextMenu from "@/hooks/useLongPressContextMenu"
import useScreenWidth from "@/hooks/useScreenWidth"
import useSourceActions from "@/hooks/useSourceActions"
import { contentState, setActiveContent } from "@/store/contentState"
import {
  dataState,
  feedsGroupedByIdState,
  unreadTotalState,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { expandedCategoriesState, setExpandedCategories } from "@/store/sidebarState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { PRODUCT_NAME } from "@/utils/constants"
import { generateReadableDate } from "@/utils/date"
import hasProviderReportedFeedError from "@/utils/feed-health"
import { createEntityHomeTarget, isSameHomeTarget } from "@/utils/home-page"
import {
  formatNavigationCountLabel,
  getCurrentZeroUnreadSource,
  getGroupedUnreadNavigationFeeds,
  getMatchingCategories,
  getSearchExpandedCategoryKeys,
  getVisibleFeedSearchMatches,
} from "@/utils/source-navigation"

import "./Sidebar.css"

const LOGO_URL = `${import.meta.env.BASE_URL}logo192.png`
const MenuItem = Menu.Item

const CategoryTitle = ({
  category,
  path,
  homePageReady,
  homeTarget,
  onDeleteCategory,
  onEditCategory,
  onMarkAllAsRead,
  onRefreshCategory,
  onSetHomePage,
}) => {
  const feedsGroupedById = useStore(feedsGroupedByIdState)
  const unreadCount = feedsGroupedById[category.id]?.reduce(
    (acc, feed) => acc + feed.unreadCount,
    0,
  )

  const { isBelowMedium } = useScreenWidth()
  const { polyglot } = useStore(polyglotState)

  const onNavigate = useContext(SidebarNavigationContext)
  const { dropdownProps, longPressProps } = useLongPressContextMenu()

  const canDelete = !feedsGroupedById[category.id] || feedsGroupedById[category.id].length === 0
  const categoryTarget = createEntityHomeTarget("category", category.id)
  const displayCategoryTitle = formatCategoryDisplayName(category)
  const isHomePage = isSameHomeTarget(homeTarget, categoryTarget)
  const categoryPath = `/category/${category.id}`
  const isCategoryActive = path === categoryPath || path.startsWith(`${categoryPath}/`)
  const categoryClassName = classNames("category-title", {
    "submenu-active": isCategoryActive,
    "submenu-inactive": !isCategoryActive,
  })

  return (
    <Dropdown
      {...dropdownProps}
      position="bl"
      trigger="contextMenu"
      droplist={buildCategoryActionsMenu({
        canDelete,
        category,
        homePageReady,
        isHomePage,
        polyglot,
        onDelete: onDeleteCategory,
        onEdit: onEditCategory,
        onMarkAllAsRead,
        onRefresh: onRefreshCategory,
        onSetHomePage: () => onSetHomePage(categoryTarget, displayCategoryTitle),
      })}
    >
      <Link
        {...longPressProps}
        aria-current={isCategoryActive ? "page" : undefined}
        className={categoryClassName}
        data-category-edit-id={category.id}
        id={`category-link-${category.id}`}
        style={{ cursor: "pointer" }}
        to={categoryPath}
        aria-label={formatNavigationCountLabel(displayCategoryTitle, unreadCount, {
          countType: "unread",
          polyglot,
        })}
        onClick={() => {
          setActiveContent(null)
          onNavigate?.()
        }}
      >
        <Typography.Ellipsis
          expandable={false}
          showTooltip={!isBelowMedium}
          style={{
            width: unreadCount ? "80%" : "100%",
            fontWeight: 500,
          }}
        >
          {displayCategoryTitle}
        </Typography.Ellipsis>
        {unreadCount > 0 && (
          <Typography.Ellipsis
            aria-hidden="true"
            className="unread-count"
            expandable={false}
            style={{ fontWeight: 500 }}
          >
            {unreadCount}
          </Typography.Ellipsis>
        )}
      </Link>
    </Dropdown>
  )
}

const CountDisplay = ({ count }) => {
  return (
    <Typography.Ellipsis aria-hidden="true" className="item-count" expandable={false}>
      {count || ""}
    </Typography.Ellipsis>
  )
}

const SourceNavigationControls = ({
  escapeClearsQuery = true,
  polyglot,
  query,
  setQuery,
  showUnreadFeedsOnly,
}) => {
  return (
    <div className="source-navigation-controls">
      <fieldset
        aria-label={polyglot.t("sidebar.source_navigation_mode")}
        className="source-mode-selector"
        role="radiogroup"
      >
        <legend className="source-navigation-visually-hidden">
          {polyglot.t("sidebar.source_navigation_mode")}
        </legend>
        <label
          className={classNames("source-mode-option", {
            "source-mode-option-selected": showUnreadFeedsOnly,
          })}
        >
          <input
            checked={showUnreadFeedsOnly}
            data-testid="mode-unread"
            name="source-navigation-mode"
            tabIndex={showUnreadFeedsOnly ? 0 : -1}
            type="radio"
            value="unread"
            onChange={() => updateSettings({ showUnreadFeedsOnly: true })}
          />
          <span>{polyglot.t("sidebar.unread_mode")}</span>
        </label>
        <label
          className={classNames("source-mode-option", {
            "source-mode-option-selected": !showUnreadFeedsOnly,
          })}
        >
          <input
            checked={!showUnreadFeedsOnly}
            data-testid="mode-all"
            name="source-navigation-mode"
            tabIndex={showUnreadFeedsOnly ? -1 : 0}
            type="radio"
            value="all"
            onChange={() => updateSettings({ showUnreadFeedsOnly: false })}
          />
          <span>{polyglot.t("sidebar.all_mode")}</span>
        </label>
      </fieldset>
      <div className="source-filter">
        <label className="source-filter-label" htmlFor="source-navigation-filter">
          {polyglot.t("sidebar.source_filter")}
        </label>
        <div className="source-filter-input-row">
          <input
            aria-label={polyglot.t("sidebar.source_filter")}
            autoComplete="off"
            className="source-filter-input"
            data-testid="source-search"
            id="source-navigation-filter"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (escapeClearsQuery && event.key === "Escape" && query) {
                event.preventDefault()
                event.stopPropagation()
                setQuery("")
              }
            }}
          />
          {query && (
            <Button
              aria-label={polyglot.t("sidebar.clear_source_filter")}
              className="source-filter-clear"
              data-testid="clear-source-search"
              size="small"
              type="button"
              onClick={() => setQuery("")}
            >
              <span aria-hidden="true">×</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

const CustomMenuItem = ({ path, Icon, label, count, countType = "unread" }) => {
  const location = useLocation()
  const { polyglot } = useStore(polyglotState)
  const onNavigate = useContext(SidebarNavigationContext)
  const isSelected = location.pathname === path || location.pathname.startsWith(`${path}/`)

  return (
    <Link
      aria-current={isSelected ? "page" : undefined}
      aria-label={formatNavigationCountLabel(label, count, { countType, polyglot })}
      to={path}
      className={classNames("arco-menu-item custom-menu-link", {
        "arco-menu-selected": isSelected,
      })}
      onClick={() => {
        setActiveContent(null)
        onNavigate?.()
      }}
    >
      <div className="custom-menu-item">
        <span>
          <Icon aria-hidden="true" />
          {label}
        </span>
        <CountDisplay count={count} />
      </div>
    </Link>
  )
}

const SidebarMenuItems = () => {
  const { infoFrom } = useStore(contentState, { keys: ["infoFrom"] })
  const { historyCount, starredCount, unreadTodayCount } = useStore(dataState, {
    keys: ["historyCount", "starredCount", "unreadTodayCount"],
  })
  const { polyglot } = useStore(polyglotState)
  const unreadTotal = useStore(unreadTotalState)

  return (
    <>
      <CustomMenuItem
        Icon={IconUnorderedList}
        count={unreadTotal}
        label={polyglot.t("sidebar.all")}
        path="/all"
      />
      <CustomMenuItem
        Icon={IconCalendar}
        count={unreadTodayCount}
        label={polyglot.t("sidebar.today")}
        path="/today"
      />
      <CustomMenuItem
        Icon={IconStar}
        count={infoFrom === "starred" ? starredCount : 0}
        countType="items"
        label={polyglot.t("sidebar.starred")}
        path="/starred"
      />
      <CustomMenuItem
        Icon={IconHistory}
        count={infoFrom === "history" ? historyCount : 0}
        countType="items"
        label={polyglot.t("sidebar.history")}
        path="/history"
      />
    </>
  )
}

const FeedMenuItem = ({
  feed,
  homePageReady,
  homeTarget,
  onDeleteFeed,
  onEditFeed,
  onMarkAllAsRead,
  onRefreshFeed,
  onRetryFeedHealth,
  retryingFeedIds,
  onSetHomePage,
  showZeroCount = false,
  className,
}) => {
  const { showFeedIcon } = useStore(settingsState, { keys: ["showFeedIcon"] })
  const { polyglot } = useStore(polyglotState)

  const { isBelowMedium } = useScreenWidth()

  const onNavigate = useContext(SidebarNavigationContext)
  const location = useLocation()
  const { dropdownProps, longPressProps } = useLongPressContextMenu()
  const navigationRef = useRef(null)
  const healthTriggerRef = useRef(null)
  const [detailsVisible, setDetailsVisible] = useState(false)
  const isSelected =
    location.pathname === `/feed/${feed.id}` || location.pathname.startsWith(`/feed/${feed.id}/`)
  const feedTarget = createEntityHomeTarget("feed", feed.id)
  const isHomePage = isSameHomeTarget(homeTarget, feedTarget)
  const hasFeedHealthError = hasProviderReportedFeedError(feed)
  const retrying = retryingFeedIds?.has(String(feed.id)) ?? false
  const detailsId = `feed-health-details-${feed.id}`
  const detailsLabel = polyglot.t("sidebar.feed_update_error")

  useEffect(() => {
    if (!hasFeedHealthError && detailsVisible) {
      globalThis.requestAnimationFrame(() => {
        setDetailsVisible(false)
        navigationRef.current?.focus({ preventScroll: true })
      })
    }
  }, [detailsVisible, hasFeedHealthError])

  const handleDetailsVisibilityChange = (visible) => {
    setDetailsVisible(visible)
    globalThis.requestAnimationFrame(() => {
      const focusTarget = hasFeedHealthError ? healthTriggerRef.current : navigationRef.current
      focusTarget?.focus({ preventScroll: true })
    })
  }

  const handleDetailsPanelKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      handleDetailsVisibilityChange(false)
    }
  }

  return (
    <Dropdown
      {...dropdownProps}
      position="bl"
      trigger="contextMenu"
      droplist={buildFeedActionsMenu({
        feed,
        homePageReady,
        isHomePage,
        polyglot,
        onDelete: onDeleteFeed,
        onEdit: onEditFeed,
        onMarkAllAsRead,
        onRefresh: onRefreshFeed,
        onSetHomePage: () => onSetHomePage(feedTarget, feed.title),
      })}
    >
      <div className="feed-menu-item-row">
        <Link
          ref={navigationRef}
          {...longPressProps}
          aria-current={isSelected ? "page" : undefined}
          data-feed-edit-id={feed.id}
          to={`/feed/${feed.id}`}
          aria-label={formatNavigationCountLabel(feed.title, feed.unreadCount, {
            countType: "unread",
            polyglot,
            showZero: showZeroCount,
          })}
          className={classNames("arco-menu-item feed-menu-item", className, {
            "arco-menu-selected": isSelected,
          })}
          onClick={(e) => {
            e.stopPropagation()
            setActiveContent(null)
            onNavigate?.()
          }}
        >
          <div className="custom-menu-item">
            <Typography.Ellipsis
              expandable={false}
              showTooltip={!isBelowMedium}
              style={{
                width: feed.unreadCount ? "80%" : "100%",
                paddingLeft: "20px",
                boxSizing: "border-box",
              }}
            >
              {showFeedIcon && (
                <FeedSourceMark className="feed-icon-sidebar" feed={feed} size={16} />
              )}
              {hasFeedHealthError && (
                <span aria-hidden="true" className="feed-health-indicator">
                  <IconExclamationCircle />
                </span>
              )}
              {feed.title}
            </Typography.Ellipsis>
            {(feed.unreadCount !== 0 || showZeroCount) && (
              <Typography.Ellipsis aria-hidden="true" className="item-count" expandable={false}>
                {feed.unreadCount}
              </Typography.Ellipsis>
            )}
          </div>
        </Link>
        {hasFeedHealthError && (
          <Popover
            className="feed-health-popover"
            escToClose={false}
            getPopupContainer={() => document.body}
            popupVisible={detailsVisible}
            position={isBelowMedium ? "bottom" : "rt"}
            trigger="click"
            content={
              <div
                aria-label={`${detailsLabel}: ${feed.title}`}
                className="feed-health-details"
                data-testid={detailsId}
                id={detailsId}
                role="dialog"
                onKeyDownCapture={handleDetailsPanelKeyDown}
              >
                <div className="feed-health-details-title">{detailsLabel}</div>
                <div className="feed-health-error-message">{feed.parsing_error_message}</div>
                {feed.checked_at && (
                  <div className="feed-health-checked-at">
                    <span>{polyglot.t("feed_table.table_checked_at")}</span>
                    <time dateTime={feed.checked_at}>{generateReadableDate(feed.checked_at)}</time>
                  </div>
                )}
                <Button
                  className="feed-health-retry"
                  disabled={retrying}
                  loading={retrying}
                  type="button"
                  onClick={() => onRetryFeedHealth?.(feed)}
                >
                  {polyglot.t("sidebar.context_menu.refresh_feed")}
                </Button>
              </div>
            }
            onVisibleChange={handleDetailsVisibilityChange}
          >
            <Button
              ref={healthTriggerRef}
              aria-controls={detailsId}
              aria-expanded={detailsVisible}
              aria-haspopup="dialog"
              className="feed-health-trigger"
              data-feed-health-trigger={feed.id}
              icon={<IconExclamationCircle aria-hidden="true" />}
              type="button"
              aria-label={polyglot.t("sidebar.feed_update_error_for_feed", {
                feed: feed.title,
              })}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Escape" && detailsVisible) {
                  event.preventDefault()
                  event.stopPropagation()
                  handleDetailsVisibilityChange(false)
                }
              }}
            />
          </Popover>
        )}
      </div>
    </Dropdown>
  )
}

const FeedMenuGroup = ({
  categoryId,
  sourceQuery,
  homePageReady,
  homeTarget,
  onDeleteFeed,
  onEditFeed,
  onMarkAllAsRead,
  onRefreshFeed,
  onRetryFeedHealth,
  retryingFeedIds,
  onSetHomePage,
}) => {
  const { compactSidebarGroups } = useStore(settingsState, {
    keys: ["compactSidebarGroups"],
  })
  const feedsGroupedById = useStore(feedsGroupedByIdState)

  const parentRef = useRef(null)
  const scrollableNodeRef = useRef(null)

  const filteredFeeds = useMemo(
    () => getVisibleFeedSearchMatches(feedsGroupedById[categoryId] || [], sourceQuery),
    [feedsGroupedById, categoryId, sourceQuery],
  )

  return (
    <AdaptiveScrollArea
      ref={parentRef}
      style={compactSidebarGroups ? { maxHeight: 400 } : {}}
      scrollableNodeProps={{
        ref: scrollableNodeRef,
        style: { minHeight: "40px" },
      }}
    >
      <Virtualizer bufferSize={200} data={filteredFeeds} scrollRef={scrollableNodeRef}>
        {(feed) => (
          <FeedMenuItem
            key={feed.id}
            feed={feed}
            homePageReady={homePageReady}
            homeTarget={homeTarget}
            retryingFeedIds={retryingFeedIds}
            onDeleteFeed={onDeleteFeed}
            onEditFeed={onEditFeed}
            onMarkAllAsRead={onMarkAllAsRead}
            onRefreshFeed={onRefreshFeed}
            onRetryFeedHealth={onRetryFeedHealth}
            onSetHomePage={onSetHomePage}
          />
        )}
      </Virtualizer>
    </AdaptiveScrollArea>
  )
}

const CategoryGroup = ({
  displayedExpandedCategories,
  sourceQuery,
  homePageReady,
  homeTarget,
  onDeleteCategory,
  onDeleteFeed,
  onEditCategory,
  onEditFeed,
  onMarkAllAsReadCategory,
  onMarkAllAsReadFeed,
  onRefreshCategory,
  onRefreshFeed,
  onRetryFeedHealth,
  retryingFeedIds,
  onSetHomePage,
  onToggleCategory,
}) => {
  const feedsGroupedById = useStore(feedsGroupedByIdState)
  const categories = useStore(visibleCategoriesState)

  const location = useLocation()
  const currentPath = location.pathname

  return getMatchingCategories(categories, feedsGroupedById, sourceQuery).map((category) => {
    const categoryPath = `/category/${category.id}`
    const contentId = `category-feeds-${category.id}`
    const isExpanded = displayedExpandedCategories.includes(categoryPath)
    const displayCategoryTitle = formatCategoryDisplayName(category)

    return (
      <div
        key={category.id}
        style={{ position: "relative", overflow: "hidden" }}
        className={classNames("arco-collapse-item", {
          "arco-collapse-item-active": isExpanded,
        })}
      >
        <div className="arco-collapse-item-header category-disclosure-header">
          <button
            aria-controls={contentId}
            aria-expanded={isExpanded}
            aria-label={displayCategoryTitle}
            className="arco-collapse-item-icon-hover category-disclosure-button"
            data-category-disclosure={category.id}
            type="button"
            onClick={() => onToggleCategory(categoryPath)}
          >
            <span
              aria-hidden="true"
              className={classNames("arco-collapse-item-header-icon", {
                "arco-collapse-item-header-icon-down": isExpanded,
              })}
            >
              <IconRight />
            </span>
          </button>
          <div className="arco-collapse-item-header-title">
            <CategoryTitle
              category={category}
              homePageReady={homePageReady}
              homeTarget={homeTarget}
              path={currentPath}
              onDeleteCategory={onDeleteCategory}
              onEditCategory={onEditCategory}
              onMarkAllAsRead={onMarkAllAsReadCategory}
              onRefreshCategory={onRefreshCategory}
              onSetHomePage={onSetHomePage}
            />
          </div>
        </div>
        <div
          aria-labelledby={`category-link-${category.id}`}
          hidden={!isExpanded}
          id={contentId}
          className={classNames("arco-collapse-item-content", {
            "arco-collapse-item-content-expanded": isExpanded,
          })}
        >
          <div className="arco-collapse-item-content-box">
            <FeedMenuGroup
              categoryId={category.id}
              homePageReady={homePageReady}
              homeTarget={homeTarget}
              retryingFeedIds={retryingFeedIds}
              sourceQuery={sourceQuery}
              onDeleteFeed={onDeleteFeed}
              onEditFeed={onEditFeed}
              onMarkAllAsRead={onMarkAllAsReadFeed}
              onRefreshFeed={onRefreshFeed}
              onRetryFeedHealth={onRetryFeedHealth}
              onSetHomePage={onSetHomePage}
            />
          </div>
        </div>
      </div>
    )
  })
}

const Sidebar = ({ headerAction, isDrawer = false, onNavigate }) => {
  const { catalog: catalogLoadState } = useStore(dataState, { keys: ["loadState"] }).loadState
  const { polyglot } = useStore(polyglotState)
  const expandedCategories = useStore(expandedCategoriesState)
  const { showUnreadFeedsOnly } = useStore(settingsState, { keys: ["showUnreadFeedsOnly"] })
  const visibleFeeds = useStore(visibleFeedsState)
  const visibleCategories = useStore(visibleCategoriesState)
  const feedsGroupedById = useStore(feedsGroupedByIdState)

  const [sourceQuery, setSourceQuery] = useState("")
  const {
    handleDeleteCategory,
    handleDeleteFeed,
    handleEditCategory,
    handleEditFeed,
    handleMarkAllAsReadCategory,
    handleMarkAllAsReadFeed,
    handleRefreshCategory,
    handleRefreshFeed,
    handleSetHomePage,
    homePageReady,
    homeTarget,
    modalProps,
    retryFeedHealth,
    retryingFeedIds,
  } = useSourceActions({ containerSelector: ".sidebar-container" })

  const location = useLocation()
  const navigate = useNavigate()
  const currentPath = location.pathname
  const currentFeedRouteMatch = currentPath.match(/^\/feed\/([^/]+)(?:\/|$)/)
  const currentFeedId = currentFeedRouteMatch?.[1] ?? null
  const currentFeed = visibleFeeds.find((feed) => String(feed.id) === currentFeedId)
  const currentFeedUnreadCount = currentFeed?.unreadCount
  const [currentFeedContextState, setCurrentFeedContextState] = useState(() => ({
    feedId: currentFeedId,
    unreadCount: currentFeedUnreadCount,
    showUnreadFeedsOnly,
    retainedFeedId: null,
  }))
  let nextCurrentFeedContextState = currentFeedContextState

  if (currentFeedContextState.feedId !== currentFeedId) {
    nextCurrentFeedContextState = {
      feedId: currentFeedId,
      unreadCount: currentFeedUnreadCount,
      showUnreadFeedsOnly,
      retainedFeedId: null,
    }
  } else if (
    currentFeedContextState.showUnreadFeedsOnly &&
    showUnreadFeedsOnly &&
    currentFeedContextState.unreadCount > 0 &&
    currentFeedUnreadCount === 0
  ) {
    nextCurrentFeedContextState = {
      feedId: currentFeedId,
      unreadCount: currentFeedUnreadCount,
      showUnreadFeedsOnly,
      retainedFeedId: currentFeedId,
    }
  } else if (currentFeedContextState.retainedFeedId !== null && currentFeedUnreadCount > 0) {
    nextCurrentFeedContextState = {
      feedId: currentFeedId,
      unreadCount: currentFeedUnreadCount,
      showUnreadFeedsOnly,
      retainedFeedId: null,
    }
  } else if (
    currentFeedContextState.unreadCount !== currentFeedUnreadCount ||
    currentFeedContextState.showUnreadFeedsOnly !== showUnreadFeedsOnly
  ) {
    nextCurrentFeedContextState = {
      ...currentFeedContextState,
      unreadCount: currentFeedUnreadCount,
      showUnreadFeedsOnly,
    }
  }

  if (nextCurrentFeedContextState !== currentFeedContextState) {
    setCurrentFeedContextState(nextCurrentFeedContextState)
  }

  const currentZeroUnreadSource = getCurrentZeroUnreadSource(
    visibleFeeds,
    currentFeedId,
    showUnreadFeedsOnly,
    nextCurrentFeedContextState.retainedFeedId,
  )
  const groupedUnreadNavigationFeeds = useMemo(
    () => getGroupedUnreadNavigationFeeds(visibleCategories, visibleFeeds, sourceQuery),
    [visibleCategories, visibleFeeds, sourceQuery],
  )
  const hasVisibleUnreadFeeds = visibleFeeds.some((feed) => feed.unreadCount > 0)
  const searchMatchingCategoryKeys = useMemo(
    () =>
      getMatchingCategories(visibleCategories, feedsGroupedById, sourceQuery).map(
        (category) => `/category/${category.id}`,
      ),
    [visibleCategories, feedsGroupedById, sourceQuery],
  )
  const displayedExpandedCategories = useMemo(
    () =>
      getSearchExpandedCategoryKeys(expandedCategories, searchMatchingCategoryKeys, sourceQuery),
    [expandedCategories, searchMatchingCategoryKeys, sourceQuery],
  )

  const { refreshFeedData } = useAppData()

  const homePageActionLabel = polyglot.t("home_page.go_to", {
    name: polyglot.t("settings.post_login_page_option_home"),
  })

  const handleHomeNavigation = () => {
    navigate("/")
    setActiveContent(null)
    onNavigate?.()
  }

  return (
    <SidebarNavigationContext.Provider value={onNavigate}>
      <nav aria-label={PRODUCT_NAME} className="sidebar-container">
        <AdaptiveScrollArea style={{ maxHeight: "100%" }}>
          <Menu hasCollapseButton={false} role="none">
            <div className="menu-header">
              <CustomTooltip content={homePageActionLabel} position="bottom">
                <span className="home-brand-tooltip-anchor">
                  <button
                    aria-label={homePageActionLabel}
                    className="home-brand"
                    type="button"
                    onClick={handleHomeNavigation}
                  >
                    <img
                      alt=""
                      className="home-brand-logo"
                      decoding="async"
                      height="32"
                      src={LOGO_URL}
                      width="32"
                    />
                    <span className="home-brand-title">{PRODUCT_NAME}</span>
                  </button>
                </span>
              </CustomTooltip>
              <div className="menu-header-actions">
                <Profile />
                {headerAction}
              </div>
            </div>
            <Typography.Title className="section-title" heading={6} style={{ paddingLeft: "12px" }}>
              {polyglot.t("sidebar.articles")}
            </Typography.Title>
            <SidebarMenuItems />
            <SavedViewsNav onNavigate={onNavigate} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Typography.Title
                className="section-title"
                heading={6}
                style={{ paddingLeft: "12px" }}
              >
                {polyglot.t("sidebar.feeds")}
              </Typography.Title>
              <div style={{ display: "flex", gap: "8px", marginRight: "8px" }}>
                <AddFeed />
                <MoreOptionsDropdown />
              </div>
            </div>
            <SourceNavigationControls
              escapeClearsQuery={!isDrawer}
              polyglot={polyglot}
              query={sourceQuery}
              setQuery={setSourceQuery}
              showUnreadFeedsOnly={showUnreadFeedsOnly}
            />
            <Skeleton
              animation
              loading={!catalogLoadState.hasSnapshot && !catalogLoadState.error}
              text={{ rows: 6 }}
            />
            {!catalogLoadState.hasSnapshot && catalogLoadState.error && (
              <div className="sidebar-load-error" role="alert">
                <Typography.Text>{polyglot.t("sidebar.load_error")}</Typography.Text>
                <Button
                  icon={<IconRefresh aria-hidden="true" />}
                  size="small"
                  onClick={() => refreshFeedData().catch(() => null)}
                >
                  {polyglot.t("actions.retry")}
                </Button>
              </div>
            )}
            {catalogLoadState.hasSnapshot &&
              (showUnreadFeedsOnly ? (
                <div aria-busy={catalogLoadState.activity === "refreshing"}>
                  {groupedUnreadNavigationFeeds.length > 0 ? (
                    <section
                      aria-label={polyglot.t("sidebar.unread_sources")}
                      className="source-navigation-list"
                    >
                      <Typography.Title className="section-title source-list-title" heading={6}>
                        {polyglot.t("sidebar.unread_sources")}
                      </Typography.Title>
                      {groupedUnreadNavigationFeeds.map(({ category, feeds }) => {
                        const displayCategoryTitle = formatCategoryDisplayName(category)

                        return (
                          <section
                            key={category.id}
                            aria-label={displayCategoryTitle}
                            className="unread-category-group"
                          >
                            <div className="unread-category-header">
                              <Typography.Title className="unread-category-title" heading={6}>
                                {displayCategoryTitle}
                              </Typography.Title>
                            </div>
                            {feeds.map((feed) => (
                              <FeedMenuItem
                                key={feed.id}
                                feed={feed}
                                homePageReady={homePageReady}
                                homeTarget={homeTarget}
                                retryingFeedIds={retryingFeedIds}
                                onDeleteFeed={handleDeleteFeed}
                                onEditFeed={handleEditFeed}
                                onMarkAllAsRead={handleMarkAllAsReadFeed}
                                onRefreshFeed={handleRefreshFeed}
                                onRetryFeedHealth={retryFeedHealth}
                                onSetHomePage={handleSetHomePage}
                              />
                            ))}
                          </section>
                        )
                      })}
                    </section>
                  ) : (
                    <div className="source-navigation-empty" role="status">
                      {polyglot.t(
                        hasVisibleUnreadFeeds
                          ? "sidebar.no_matching_sources"
                          : "sidebar.no_unread_sources",
                      )}
                    </div>
                  )}
                  {currentZeroUnreadSource && (
                    <section
                      aria-label={polyglot.t("sidebar.current_source")}
                      className="current-source-section"
                    >
                      <Typography.Title className="section-title source-list-title" heading={6}>
                        {polyglot.t("sidebar.current_source")}
                      </Typography.Title>
                      <FeedMenuItem
                        showZeroCount
                        className="current-source-feed"
                        feed={currentZeroUnreadSource}
                        homePageReady={homePageReady}
                        homeTarget={homeTarget}
                        retryingFeedIds={retryingFeedIds}
                        onDeleteFeed={handleDeleteFeed}
                        onEditFeed={handleEditFeed}
                        onMarkAllAsRead={handleMarkAllAsReadFeed}
                        onRefreshFeed={handleRefreshFeed}
                        onRetryFeedHealth={retryFeedHealth}
                        onSetHomePage={handleSetHomePage}
                      />
                    </section>
                  )}
                </div>
              ) : (
                <div aria-busy={catalogLoadState.activity === "refreshing"}>
                  <div className="arco-collapse arco-collapse-borderless">
                    <CategoryGroup
                      displayedExpandedCategories={displayedExpandedCategories}
                      homePageReady={homePageReady}
                      homeTarget={homeTarget}
                      retryingFeedIds={retryingFeedIds}
                      sourceQuery={sourceQuery}
                      onDeleteCategory={handleDeleteCategory}
                      onDeleteFeed={handleDeleteFeed}
                      onEditCategory={handleEditCategory}
                      onEditFeed={handleEditFeed}
                      onMarkAllAsReadCategory={handleMarkAllAsReadCategory}
                      onMarkAllAsReadFeed={handleMarkAllAsReadFeed}
                      onRefreshCategory={handleRefreshCategory}
                      onRefreshFeed={handleRefreshFeed}
                      onRetryFeedHealth={retryFeedHealth}
                      onSetHomePage={handleSetHomePage}
                      onToggleCategory={(categoryPath) => {
                        if (sourceQuery.trim()) {
                          return
                        }
                        const expanded = expandedCategoriesState.get()
                        setExpandedCategories(
                          expanded.includes(categoryPath)
                            ? expanded.filter((key) => key !== categoryPath)
                            : [...expanded, categoryPath],
                        )
                      }}
                    />
                  </div>
                </div>
              ))}
          </Menu>
        </AdaptiveScrollArea>

        <SourceActionModals {...modalProps} />
      </nav>
    </SidebarNavigationContext.Provider>
  )
}

export default Sidebar
