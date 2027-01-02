import { Dropdown } from "@arco-design/web-react"
import { IconDown, IconMoreVertical } from "@arco-design/web-react/icon"
import classNames from "classnames"
import { Link, useNavigate } from "react-router"

import { SourceErrorPill, SourceHealthPill, SourceStatusIcon } from "./SourceHealthPill"

import { buildCategoryActionsMenu, buildFeedActionsMenu } from "@/components/Sidebar/SourceMenus"
import CountBadge from "@/components/ui/CountBadge"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { setActiveContent } from "@/store/contentState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { createEntityHomeTarget, isSameHomeTarget } from "@/utils/home-page"
import { isSourcePinned } from "@/utils/pinned-sources"
import { formatShortAge } from "@/utils/source-health"
import { SOURCES_BADGE_MAX } from "@/utils/source-navigation"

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
          <span className="sources-feed-title" data-tab-anchor={`feed:${feed.id}`}>
            {feed.title}
          </span>
          <span className="sources-feed-meta">{feedMeta({ health, polyglot, rarely })}</span>
          {rarely && overlap && <FeedOverlap overlap={overlap} polyglot={polyglot} />}
        </span>
        <CountBadge
          className=""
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

// What is inside a closed folder, at a glance: its first sources' marks. Decoration only, as many
// as fit beside the words (SourcesPage.css); each one asks for its icon and nothing else.
const MARKS_LIMIT = 5

const FolderMarks = ({ feeds }) => (
  <span aria-hidden="true" className="sources-category-marks">
    {feeds.slice(0, MARKS_LIMIT).map((feed) => (
      <FeedSourceMark key={feed.id} className="sources-category-mark" feed={feed} size={20} />
    ))}
  </span>
)

// One folder: its header (the folder's sources open under it) and its rows.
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
        <span className="sources-category-name" data-tab-anchor={`category:${category.id}`}>
          {name}
        </span>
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
          {!expanded && feeds.length > 0 && <FolderMarks feeds={feeds} />}
        </span>
      </span>
      <CountBadge
        className=""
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
            <IconDown aria-hidden="true" />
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

export default CategoryCard
