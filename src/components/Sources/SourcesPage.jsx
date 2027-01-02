import { Button, Skeleton } from "@arco-design/web-react"
import { IconEmpty, IconExclamation, IconPlus, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useMemo, useRef, useState } from "react"

import AttentionSection from "./AttentionSection"
import CategoryCard from "./CategoryCard"
import { SourceStatusIcon } from "./SourceHealthPill"
import SourceShortcuts from "./SourceShortcuts"

import MoreOptionsDropdown from "@/components/Sidebar/MoreOptionsDropdown"
import Profile from "@/components/Sidebar/Profile"
import SavedViewsNav from "@/components/Sidebar/SavedViewsNav"
import SourceActionModals from "@/components/Sidebar/SourceActionModals"
import StateNotice from "@/components/ui/StateNotice"
import useAppData from "@/hooks/useAppData"
import useFocusAcrossColumns from "@/hooks/useFocusAcrossColumns"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import useReadingAffinity from "@/hooks/useReadingAffinity"
import useSourceActions from "@/hooks/useSourceActions"
import useSourceOverlap from "@/hooks/useSourceOverlap"
import { getKeptView, useDirectoryTabPlace } from "@/hooks/useTabPlace"
import bookFoldState from "@/store/bookFoldState"
import {
  dataState,
  feedsGroupedByIdState,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { settingsState, showCountsState, updateSettings } from "@/store/settingsState"
import { expandedCategoriesState, setExpandedCategories } from "@/store/sidebarState"
import { smartViewsState } from "@/store/smartViewsState"
import sourceHealthByFeedIdState from "@/store/sourceHealthState"
import { getHomeIdentityKey } from "@/utils/home-page"
import { rarelyOpenedByFeed } from "@/utils/reading-affinity"
import { getSmartViews } from "@/utils/smart-views"
import { ATTENTION_VISIBLE_LIMIT, getAttentionItems } from "@/utils/source-attention"
import { matchesSourceHealthFilter, SOURCE_HEALTH_FILTERS } from "@/utils/source-health"
import { getVisibleFeedSearchMatches } from "@/utils/source-navigation"
import countLeftColumnFolders from "@/utils/sources-columns"

import "./SourcesPage.css"

// NF-0907: the learned "Rarely opened" filter, a sibling of the health filters.
const RARELY_OPENED_FILTER = "rarely_opened"
const PAGE = "/sources"

const FilterChip = ({ count, label, pressed, statusIcon, testId, tone, onClick }) => (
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
        {label} {count !== undefined && <b>{count}</b>}
      </span>
    </span>
  </button>
)

// Sources as a full page at every width (R8): the tab bar and the rail open it; the desktop sidebar
// keeps its own Sources section. Every navigation feature has a place here: search, unread and health
// filters, collapsible categories, category and feed actions, Smart Views, OPML and hidden feeds.
const SourcesPage = () => {
  const { polyglot } = useStore(polyglotState)
  const { knownCounts, loadState } = useStore(dataState, { keys: ["knownCounts", "loadState"] })
  const { catalog } = loadState
  const categories = useStore(visibleCategoriesState)
  const visibleFeeds = useStore(visibleFeedsState)
  const feedsGroupedById = useStore(feedsGroupedByIdState)
  const expandedCategories = useStore(expandedCategoriesState)
  const { showUnreadFeedsOnly } = useStore(settingsState, { keys: ["showUnreadFeedsOnly"] })
  const showCounts = useStore(showCountsState)
  const { setAddFeedModalVisible } = useModalToggle()
  const { refreshFeedData } = useAppData()
  const bookFold = useStore(bookFoldState)
  const identity = useStore(homeIdentityState)
  const smartViews = useStore(smartViewsState)
  const actions = useSourceActions({ containerSelector: ".sources-page" })

  // Coming back to the tab, the page shows what it showed, where it was.
  const [kept] = useState(() => getKeptView(PAGE))
  const [query, setQuery] = useState(kept?.query ?? "")
  const [healthFilter, setHealthFilter] = useState(kept?.healthFilter ?? SOURCE_HEALTH_FILTERS.ALL)
  const [attentionExpanded, setAttentionExpanded] = useState(kept?.attentionExpanded ?? false)
  const pageRef = useRef(null)
  useDirectoryTabPlace({
    key: PAGE,
    scrollerRef: pageRef,
    ready: catalog.hasSnapshot,
    view: { query, healthFilter, attentionExpanded },
  })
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

  // What the list still waits for: the sources and, with the Unread filter, their counts. Until the
  // server has given them no source is known to have nothing unread.
  const missing = catalog.hasSnapshot
    ? unreadOnly && !knownCounts.unreadInfo && loadState.counts
    : catalog
  const loading = missing && !missing.error
  const failed = missing && missing.error
  const empty = !missing && categories.length === 0 && visibleFeeds.length === 0

  const attentionShown = !isFiltering && attentionItems.length > 0
  const viewsKey = getHomeIdentityKey(identity)
  // Which folders stay on the left page of the open book. What is open does not count: a folder
  // never changes page because it was opened or closed.
  const leftFolders = bookFold
    ? countLeftColumnFolders({
        attentionCards: attentionShown
          ? attentionExpanded
            ? attentionItems.length
            : Math.min(attentionItems.length, ATTENTION_VISIBLE_LIMIT)
          : 0,
        folderRows: groups.map(({ feeds }) => (isFiltering ? 1 + feeds.length : 1)),
        savedViews: isFiltering || !viewsKey ? 0 : getSmartViews(smartViews, viewsKey).length,
      })
    : groups.length

  const columnsProps = useFocusAcrossColumns()

  const renderFolder = ({ category, feeds, totalFeeds }) => (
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
  )

  return (
    <div ref={pageRef} className="sources-page" data-testid="sources-page">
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
          {/* No number until the server has given it: nothing is not zero. */}
          <FilterChip
            count={catalog.hasSnapshot ? visibleFeeds.length : undefined}
            label={polyglot.t("sources.filter_all")}
            pressed={activeFilter === SOURCE_HEALTH_FILTERS.ALL}
            testId="mode-all"
            onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.ALL)}
          />
          <FilterChip
            label={polyglot.t("sources.filter_unread")}
            pressed={activeFilter === "unread"}
            testId="mode-unread"
            count={
              showCounts && catalog.hasSnapshot && knownCounts.unreadInfo
                ? counts.unread
                : undefined
            }
            onClick={() => selectFilter("unread")}
          />
          {/* Stale and Error only with something to show, or to be left. */}
          {(counts.stale > 0 || activeFilter === SOURCE_HEALTH_FILTERS.STALE) && (
            <FilterChip
              count={counts.stale}
              label={polyglot.t("sources.filter_stale")}
              pressed={activeFilter === SOURCE_HEALTH_FILTERS.STALE}
              statusIcon="stale"
              testId="filter-stale"
              tone="warn"
              onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.STALE)}
            />
          )}
          {(counts.error > 0 || activeFilter === SOURCE_HEALTH_FILTERS.ERROR) && (
            <FilterChip
              count={counts.error}
              label={polyglot.t("sources.filter_error")}
              pressed={activeFilter === SOURCE_HEALTH_FILTERS.ERROR}
              statusIcon="error"
              testId="filter-error"
              tone="err"
              onClick={() => selectFilter(SOURCE_HEALTH_FILTERS.ERROR)}
            />
          )}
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
        {!missing && !empty && (
          <div
            aria-busy={catalog.activity === "refreshing"}
            className="sources-columns"
            {...columnsProps}
          >
            {/* The open book has a column on each page; everywhere else they read as one. */}
            <div className="sources-column">
              {!isFiltering && <SourceShortcuts />}
              {attentionShown && (
                <AttentionSection
                  actions={actions}
                  expanded={attentionExpanded}
                  headingRef={attentionHeadingRef}
                  items={attentionItems}
                  polyglot={polyglot}
                  onResolved={focusAfterResolve}
                  onToggle={() => setAttentionExpanded(!attentionExpanded)}
                />
              )}
              {!isFiltering && <SavedViewsNav variant="page" />}
              {rarelyOnly && (
                <p className="sources-rarely-note" data-testid="rarely-opened-note">
                  {polyglot.t("sources.rarely_opened_note")}
                </p>
              )}
              {groups.slice(0, leftFolders).map((group) => renderFolder(group))}
              {groups.length === 0 && (
                <StateNotice
                  actions={[{ label: polyglot.t("sources.clear_filters"), onClick: clearFilters }]}
                  icon={<IconEmpty />}
                  role="status"
                  title={polyglot.t("sources.no_match")}
                />
              )}
            </div>
            <div className="sources-column">
              {groups.slice(leftFolders).map((group) => renderFolder(group))}
            </div>
          </div>
        )}
      </nav>
      <SourceActionModals {...actions.modalProps} />
    </div>
  )
}

export default SourcesPage
