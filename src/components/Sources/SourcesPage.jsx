import { Button, Dropdown, Skeleton } from "@arco-design/web-react"
import {
  IconCheckCircle,
  IconCompass,
  IconEmpty,
  IconExclamation,
  IconHighlight,
  IconMoreVertical,
  IconPlus,
  IconRight,
  IconSearch,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate } from "react-router"

import AttentionSection from "./AttentionSection"
import { SourceErrorPill, SourceHealthPill, SourceStatusIcon } from "./SourceHealthPill"

import MoreOptionsDropdown from "@/components/Sidebar/MoreOptionsDropdown"
import Profile from "@/components/Sidebar/Profile"
import SavedViewsNav from "@/components/Sidebar/SavedViewsNav"
import SourceActionModals from "@/components/Sidebar/SourceActionModals"
import { buildCategoryActionsMenu, buildFeedActionsMenu } from "@/components/Sidebar/SourceMenus"
import CountBadge from "@/components/ui/CountBadge"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import StateNotice from "@/components/ui/StateNotice"
import useAppData from "@/hooks/useAppData"
import useDiscoverAvailable from "@/hooks/useDiscoverAvailable"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import useReadingAffinity from "@/hooks/useReadingAffinity"
import useSourceActions from "@/hooks/useSourceActions"
import useSourceOverlap from "@/hooks/useSourceOverlap"
import { setActiveContent } from "@/store/contentState"
import {
  dataState,
  feedsGroupedByIdState,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { accountHighlightsState } from "@/store/highlightsState"
import { settingsState, showCountsState, updateSettings } from "@/store/settingsState"
import { expandedCategoriesState, setExpandedCategories } from "@/store/sidebarState"
import sourceHealthByFeedIdState from "@/store/sourceHealthState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { createEntityHomeTarget, isSameHomeTarget } from "@/utils/home-page"
import { isSourcePinned } from "@/utils/pinned-sources"
import { rarelyOpenedByFeed } from "@/utils/reading-affinity"
import { getAttentionItems } from "@/utils/source-attention"
import {
  formatShortAge,
  matchesSourceHealthFilter,
  SOURCE_HEALTH_FILTERS,
} from "@/utils/source-health"
import { getVisibleFeedSearchMatches, SOURCES_BADGE_MAX } from "@/utils/source-navigation"

import "./SourcesPage.css"

// NF-0907: the learned "Rarely opened" filter, a sibling of the health filters.
const RARELY_OPENED_FILTER = "rarely_opened"

const feedMeta = ({ health, polyglot, rarely }) => {
  if (rarely) {
    return polyglot.t("sources.meta_rarely_opened", { opened: rarely.opened, seen: rarely.seen })
  }
  switch (health.status) {
    case "error": {
      return polyglot.t("sources.meta_update_failed")
    }
    case "stale": {
      return polyglot.t("sources.meta_stale", { smart_count: health.days })
    }
    case "paused": {
      return polyglot.t("sources.meta_paused")
    }
    case "unchecked": {
      return polyglot.t("sources.meta_unchecked")
    }
    default: {
      return polyglot.t("sources.meta_updated", { age: formatShortAge(health.checkedAt) })
    }
  }
}

// NF-0702: the second line under "Opened 3 of 60": how much of the source the others also ran. The
// line keeps its place, unseen, while the headlines are compared.
const FeedOverlap = ({ overlap: { repeated, total }, polyglot }) => (
  <span
    className={classNames("sources-feed-overlap", repeated === null && "is-pending")}
    data-testid="source-overlap"
  >
    {polyglot.t("sources.meta_overlap", { repeated: repeated ?? total, total })}
  </span>
)

const FilterChip = ({ count, label, pressed, statusIcon, testId, tone, onClick }) => {
  const showCounts = useStore(showCountsState)
  return (
    <button
      aria-pressed={pressed}
      className={classNames("sources-chip", tone && count > 0 && `sources-chip--${tone}`)}
      data-testid={testId}
      type="button"
      onClick={onClick}
    >
      <span>
        <SourceStatusIcon status={statusIcon} />
        <span>
          {label} {showCounts && <b>{count}</b>}
        </span>
      </span>
    </button>
  )
}

const FeedRow = ({ actions, feed, health, homeTarget, overlap, polyglot, rarely }) => {
  const feedTarget = createEntityHomeTarget("feed", feed.id)
  const isHomePage = isSameHomeTarget(homeTarget, feedTarget)
  const retrying = actions.retryingFeedIds?.has(String(feed.id)) ?? false

  return (
    <li className="sources-feed" data-source-health={health.status}>
      <Link
        className="sources-feed-link"
        data-feed-edit-id={feed.id}
        to={`/feed/${feed.id}`}
        onClick={() => setActiveContent(null)}
      >
        <FeedSourceMark className="sources-feed-icon" feed={feed} size={24} />
        <span className="sources-feed-text">
          <span className="sources-feed-title">{feed.title}</span>
          <span className="sources-feed-meta">{feedMeta({ health, polyglot, rarely })}</span>
          {rarely && overlap && <FeedOverlap overlap={overlap} polyglot={polyglot} />}
        </span>
        <CountBadge
          count={feed.unreadCount}
          max={SOURCES_BADGE_MAX}
          srLabel={polyglot.t("sources.unread_count", { smart_count: feed.unreadCount })}
        />
      </Link>
      {health.status === "error" && (
        <SourceErrorPill
          feed={feed}
          polyglot={polyglot}
          retrying={retrying}
          onRetry={actions.retryFeedHealth}
        />
      )}
      {health.status !== "error" && health.status !== "ok" && (
        <SourceHealthPill polyglot={polyglot} status={health.status} />
      )}
      <Dropdown
        position="br"
        trigger="click"
        droplist={buildFeedActionsMenu({
          feed,
          homePageReady: actions.homePageReady,
          isHomePage,
          isPinned: isSourcePinned(actions.pinnedSources, feed.id),
          polyglot,
          onDelete: actions.handleDeleteFeed,
          onEdit: actions.handleEditFeed,
          onMarkAllAsRead: actions.handleMarkAllAsReadFeed,
          onRefresh: actions.handleRefreshFeed,
          onSetHomePage: () => actions.handleSetHomePage(feedTarget, feed.title),
          onTogglePin: actions.handleTogglePinFeed,
        })}
      >
        <button
          aria-haspopup="menu"
          aria-label={polyglot.t("sources.actions_for", { name: feed.title })}
          className="sources-more"
          type="button"
        >
          <IconMoreVertical aria-hidden="true" />
        </button>
      </Dropdown>
    </li>
  )
}

const CategoryCard = ({
  actions,
  category,
  expandable,
  expanded,
  feeds,
  healthByFeed,
  overlapByFeed,
  polyglot,
  rarelyOpened,
  totalFeeds,
  onToggle,
}) => {
  const navigate = useNavigate()
  const name = formatCategoryDisplayName(category)
  const contentId = `sources-category-${category.id}`
  const unread = feeds.reduce((sum, feed) => sum + feed.unreadCount, 0)
  const categoryTarget = createEntityHomeTarget("category", category.id)
  const isHomePage = isSameHomeTarget(actions.homeTarget, categoryTarget)
  const stale = feeds.filter((feed) => healthByFeed.get(feed.id)?.status === "stale").length
  const errors = feeds.filter((feed) => healthByFeed.get(feed.id)?.status === "error").length
  const meta = polyglot.t("sources.feed_count", { smart_count: totalFeeds })
  const chevronLabel = polyglot.t(
    expanded ? "home_page.collapse_category" : "home_page.expand_category",
    { name },
  )
  const summary = (
    <>
      <span className="sources-category-text">
        <span className="sources-category-name">{name}</span>
        <span className="sources-category-details">
          <span className="sources-category-meta">{meta}</span>
          {!expanded && errors > 0 && (
            <span className="source-pill source-pill--error">
              <SourceStatusIcon status="error" />
              {polyglot.t("sources.category_errors", { smart_count: errors })}
            </span>
          )}
          {!expanded && stale > 0 && (
            <span className="source-pill source-pill--stale">
              <SourceStatusIcon status="stale" />
              {polyglot.t("sources.category_stale", { smart_count: stale })}
            </span>
          )}
        </span>
      </span>
      <CountBadge
        count={unread}
        max={SOURCES_BADGE_MAX}
        srLabel={polyglot.t("sources.unread_count", { smart_count: unread })}
      />
    </>
  )

  return (
    <section
      aria-labelledby={`${contentId}-heading`}
      className="sources-category"
      data-expanded={expanded}
    >
      <div className="sources-category-header">
        <h2 className="sources-category-heading" id={`${contentId}-heading`}>
          {expandable ? (
            <button
              aria-controls={contentId}
              aria-expanded={expanded}
              className="sources-category-toggle"
              data-category-disclosure={category.id}
              type="button"
              onClick={onToggle}
            >
              {summary}
            </button>
          ) : (
            <div className="sources-category-toggle">{summary}</div>
          )}
        </h2>
        <Dropdown
          position="br"
          trigger="click"
          droplist={buildCategoryActionsMenu({
            canDelete: totalFeeds === 0,
            category,
            homePageReady: actions.homePageReady,
            isHomePage,
            polyglot,
            onDelete: actions.handleDeleteCategory,
            onEdit: actions.handleEditCategory,
            onMarkAllAsRead: actions.handleMarkAllAsReadCategory,
            onOpen: () => {
              setActiveContent(null)
              navigate(`/category/${category.id}`)
            },
            onRefresh: actions.handleRefreshCategory,
            onSetHomePage: () => actions.handleSetHomePage(categoryTarget, name),
          })}
        >
          <button
            aria-haspopup="menu"
            aria-label={polyglot.t("sources.actions_for", { name })}
            className="sources-more sources-category-more"
            data-category-edit-id={category.id}
            type="button"
          >
            <IconMoreVertical aria-hidden="true" />
          </button>
        </Dropdown>
        {expandable && (
          <button
            aria-controls={contentId}
            aria-expanded={expanded}
            aria-label={chevronLabel}
            className="sources-category-chevron"
            data-category-chevron={category.id}
            type="button"
            onClick={onToggle}
          >
            <IconRight aria-hidden="true" />
          </button>
        )}
      </div>
      <ul
        aria-labelledby={`${contentId}-heading`}
        className="sources-feed-list"
        hidden={!expanded}
        id={contentId}
      >
        {feeds.map((feed) => (
          <FeedRow
            key={feed.id}
            actions={actions}
            feed={feed}
            health={healthByFeed.get(feed.id)}
            homeTarget={actions.homeTarget}
            overlap={overlapByFeed?.get(String(feed.id)) ?? null}
            polyglot={polyglot}
            rarely={rarelyOpened?.get(String(feed.id)) ?? null}
          />
        ))}
        {feeds.length === 0 && (
          <li className="sources-feed-empty">{polyglot.t("sources.category_empty")}</li>
        )}
      </ul>
    </section>
  )
}

// Sources as a full page at every width (R8): the tab bar and the rail open it; the desktop sidebar
// keeps its own Sources section. Every navigation feature has a place here: search, unread and health
// filters, collapsible categories, category and feed actions, Smart Views, OPML and hidden feeds.
const SourcesPage = () => {
  const { polyglot } = useStore(polyglotState)
  const { loadState } = useStore(dataState, { keys: ["loadState"] })
  const { catalog } = loadState
  const categories = useStore(visibleCategoriesState)
  const visibleFeeds = useStore(visibleFeedsState)
  const feedsGroupedById = useStore(feedsGroupedByIdState)
  const expandedCategories = useStore(expandedCategoriesState)
  const { showUnreadFeedsOnly } = useStore(settingsState, { keys: ["showUnreadFeedsOnly"] })
  const { setAddFeedModalVisible } = useModalToggle()
  const { refreshFeedData } = useAppData()
  const discoverAvailable = useDiscoverAvailable()
  const hasHighlights = useStore(accountHighlightsState).length > 0
  const actions = useSourceActions({ containerSelector: ".sources-page" })

  const [query, setQuery] = useState("")
  const [healthFilter, setHealthFilter] = useState(SOURCE_HEALTH_FILTERS.ALL)
  const titleRef = useRef(null)
  const attentionHeadingRef = useRef(null)

  // Opening the page from the tab bar moves focus to its heading.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true })
  }, [])

  const healthByFeed = useStore(sourceHealthByFeedIdState)
  // NF-0907: one GET of the affinity on page open, only while learning is on. It starts from the
  // session's last answer so the chip is there on the first paint and does not move the list.
  const rarelyOpened = useReadingAffinity(true, rarelyOpenedByFeed, { startFromLast: true })
  const counts = useMemo(() => {
    const result = { stale: 0, error: 0, unread: 0, rarely: 0 }
    for (const feed of visibleFeeds) {
      const { status } = healthByFeed.get(feed.id)
      if (status === "stale" || status === "error") {
        result[status] += 1
      }
      if (feed.unreadCount > 0) {
        result.unread += 1
      }
      if (rarelyOpened?.has(String(feed.id))) {
        result.rarely += 1
      }
    }
    return result
  }, [healthByFeed, rarelyOpened, visibleFeeds])

  const attentionItems = useMemo(
    () => getAttentionItems(visibleFeeds, healthByFeed),
    [healthByFeed, visibleFeeds],
  )

  const unreadOnly = showUnreadFeedsOnly && healthFilter === SOURCE_HEALTH_FILTERS.ALL
  // NF-0907: a rarely-opened filter whose count fell to zero (learning off, source deleted)
  // falls back to All, derived here during render — no effect writes the filter back.
  const requestedFilter = unreadOnly ? "unread" : healthFilter
  const activeFilter =
    requestedFilter === RARELY_OPENED_FILTER && counts.rarely === 0
      ? SOURCE_HEALTH_FILTERS.ALL
      : requestedFilter
  const rarelyOnly = activeFilter === RARELY_OPENED_FILTER
  const overlapByFeed = useSourceOverlap(rarelyOnly)
  // The health filter the list applies: "unread" and the rarely-opened filter are handled
  // separately, everything else is a health filter (All after the fallback above).
  const listHealthFilter =
    activeFilter === "unread" || rarelyOnly ? SOURCE_HEALTH_FILTERS.ALL : activeFilter
  const isFiltering =
    query.trim() !== "" || activeFilter !== SOURCE_HEALTH_FILTERS.ALL || unreadOnly

  const groups = useMemo(() => {
    const result = []
    for (const category of categories) {
      const allFeeds = feedsGroupedById[category.id] ?? []
      const feeds = getVisibleFeedSearchMatches(allFeeds, query).filter((feed) => {
        if (rarelyOnly) {
          return rarelyOpened?.has(String(feed.id)) ?? false
        }
        return (
          matchesSourceHealthFilter(healthByFeed.get(feed.id), listHealthFilter) &&
          (!unreadOnly || feed.unreadCount > 0)
        )
      })
      if (!isFiltering || feeds.length > 0) {
        result.push({ category, feeds, totalFeeds: allFeeds.length })
      }
    }
    return result
  }, [
    categories,
    feedsGroupedById,
    healthByFeed,
    isFiltering,
    listHealthFilter,
    query,
    rarelyOnly,
    rarelyOpened,
    unreadOnly,
  ])

  const selectFilter = (filter) => {
    updateSettings({ showUnreadFeedsOnly: filter === "unread" })
    setHealthFilter(filter === "unread" ? SOURCE_HEALTH_FILTERS.ALL : filter)
  }

  const toggleCategory = (categoryPath) => {
    const expanded = expandedCategoriesState.get()
    setExpandedCategories(
      expanded.includes(categoryPath)
        ? expanded.filter((key) => key !== categoryPath)
        : [...expanded, categoryPath],
    )
  }

  const clearFilters = () => {
    setQuery("")
    selectFilter(SOURCE_HEALTH_FILTERS.ALL)
  }

  // A card that recovers, pauses or resumes leaves the list: keep keyboard focus on the section
  // (or the page title once it is gone) instead of dropping it to the document.
  const focusAfterResolve = () => {
    globalThis.requestAnimationFrame(() =>
      (attentionHeadingRef.current ?? titleRef.current)?.focus({ preventScroll: true }),
    )
  }

  const loading = !catalog.hasSnapshot && !catalog.error
  const failed = !catalog.hasSnapshot && catalog.error
  const empty = catalog.hasSnapshot && categories.length === 0 && visibleFeeds.length === 0

  return (
    <div className="sources-page" data-testid="sources-page">
      <header className="sources-header">
        <div className="sources-title-row">
          <div className="sources-title-block">
            <h1 ref={titleRef} className="sources-title" tabIndex={-1}>
              {polyglot.t("sources.title")}
            </h1>
            {catalog.hasSnapshot && (
              <span className="sources-count">
                {polyglot.t("sources.feed_count", { smart_count: visibleFeeds.length })}
              </span>
            )}
          </div>
          <Button
            aria-haspopup="dialog"
            className="sources-add"
            data-testid="sources-add-feed"
            icon={<IconPlus aria-hidden="true" />}
            shape="round"
            onClick={() => setAddFeedModalVisible(true)}
          >
            {polyglot.t("sources.add_source")}
          </Button>
          <MoreOptionsDropdown buttonClassName="sources-icon-button" buttonStyle={{ margin: 0 }} />
          <Profile />
        </div>
        <label className="sources-search">
          <IconSearch aria-hidden="true" />
          <input
            aria-label={polyglot.t("sources.search_label")}
            autoComplete="off"
            data-testid="source-search"
            placeholder={polyglot.t("sources.search_label")}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault()
                setQuery("")
              }
            }}
          />
        </label>
        <div aria-label={polyglot.t("sources.filter_group")} className="sources-chips" role="group">
          <FilterChip
            count={visibleFeeds.length}
            label={polyglot.t("sources.filter_all")}
            pressed={activeFilter === SOURCE_HEALTH_FILTERS.ALL}
            testId="mode-all"
            onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.ALL)}
          />
          <FilterChip
            count={counts.unread}
            label={polyglot.t("sources.filter_unread")}
            pressed={activeFilter === "unread"}
            testId="mode-unread"
            onClick={() => selectFilter("unread")}
          />
          <FilterChip
            count={counts.stale}
            label={polyglot.t("sources.filter_stale")}
            pressed={activeFilter === SOURCE_HEALTH_FILTERS.STALE}
            statusIcon="stale"
            testId="filter-stale"
            tone="warn"
            onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.STALE)}
          />
          <FilterChip
            count={counts.error}
            label={polyglot.t("sources.filter_error")}
            pressed={activeFilter === SOURCE_HEALTH_FILTERS.ERROR}
            statusIcon="error"
            testId="filter-error"
            tone="err"
            onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.ERROR)}
          />
          {counts.rarely > 0 && (
            <FilterChip
              count={counts.rarely}
              label={polyglot.t("sources.filter_rarely_opened")}
              pressed={rarelyOnly}
              testId="filter-rarely-opened"
              onClick={() => selectFilter(RARELY_OPENED_FILTER)}
            />
          )}
        </div>
      </header>

      <nav aria-label={polyglot.t("sources.title")} className="sources-body">
        <Skeleton animation loading={loading} text={{ rows: 6 }} />
        {failed && (
          <StateNotice
            problem
            icon={<IconExclamation />}
            role="alert"
            title={polyglot.t("sidebar.load_error")}
            actions={[
              {
                label: polyglot.t("actions.retry"),
                onClick: () => refreshFeedData().catch(() => null),
              },
            ]}
          />
        )}
        {empty && (
          <StateNotice
            icon={<IconEmpty />}
            role="status"
            title={polyglot.t("sources.empty")}
            actions={[
              {
                label: polyglot.t("sources.add_source"),
                onClick: () => setAddFeedModalVisible(true),
              },
            ]}
          />
        )}
        {catalog.hasSnapshot && !empty && (
          <div aria-busy={catalog.activity === "refreshing"}>
            {!isFiltering && attentionItems.length > 0 && (
              <AttentionSection
                actions={actions}
                headingRef={attentionHeadingRef}
                items={attentionItems}
                polyglot={polyglot}
                onResolved={focusAfterResolve}
              />
            )}
            {!isFiltering && (
              <section
                aria-labelledby="sources-views-heading"
                className="sources-views"
                data-testid="sources-views"
              >
                <h2 className="sources-section-title" id="sources-views-heading">
                  {polyglot.t("sources.views_title")}
                </h2>
                <ul className="sources-views-list">
                  <li>
                    <Link
                      className="sources-view-link"
                      data-testid="sources-catch-up"
                      to="/catch-up"
                      onClick={() => setActiveContent(null)}
                    >
                      <span aria-hidden="true" className="sources-view-icon">
                        <IconCheckCircle />
                      </span>
                      <span className="sources-view-label">{polyglot.t("sidebar.morning")}</span>
                      <IconRight aria-hidden="true" className="sources-view-chevron" />
                    </Link>
                  </li>
                  {discoverAvailable && (
                    <li>
                      <Link
                        className="sources-view-link"
                        data-testid="sources-discover"
                        to="/discover"
                        onClick={() => setActiveContent(null)}
                      >
                        <span aria-hidden="true" className="sources-view-icon">
                          <IconCompass />
                        </span>
                        <span className="sources-view-label">{polyglot.t("sidebar.discover")}</span>
                        <IconRight aria-hidden="true" className="sources-view-chevron" />
                      </Link>
                    </li>
                  )}
                  {hasHighlights && (
                    <li>
                      <Link
                        className="sources-view-link"
                        data-testid="sources-highlights"
                        to="/highlights"
                        onClick={() => setActiveContent(null)}
                      >
                        <span aria-hidden="true" className="sources-view-icon">
                          <IconHighlight />
                        </span>
                        <span className="sources-view-label">{polyglot.t("highlights.title")}</span>
                        <IconRight aria-hidden="true" className="sources-view-chevron" />
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            )}
            {!isFiltering && <SavedViewsNav variant="page" />}
            {rarelyOnly && (
              <p className="sources-rarely-note" data-testid="rarely-opened-note">
                {polyglot.t("sources.rarely_opened_note")}
              </p>
            )}
            {groups.map(({ category, feeds, totalFeeds }) => (
              <CategoryCard
                key={category.id}
                actions={actions}
                category={category}
                expandable={!isFiltering}
                expanded={isFiltering || expandedCategories.includes(`/category/${category.id}`)}
                feeds={feeds}
                healthByFeed={healthByFeed}
                overlapByFeed={overlapByFeed}
                polyglot={polyglot}
                rarelyOpened={rarelyOnly ? rarelyOpened : null}
                totalFeeds={totalFeeds}
                onToggle={() => toggleCategory(`/category/${category.id}`)}
              />
            ))}
            {groups.length === 0 && (
              <StateNotice
                actions={[{ label: polyglot.t("sources.clear_filters"), onClick: clearFilters }]}
                icon={<IconEmpty />}
                role="status"
                title={polyglot.t("sources.no_match")}
              />
            )}
          </div>
        )}
      </nav>
      <SourceActionModals {...actions.modalProps} />
    </div>
  )
}

export default SourcesPage
