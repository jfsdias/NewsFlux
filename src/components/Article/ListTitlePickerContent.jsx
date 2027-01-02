import { Divider, Input } from "@arco-design/web-react"
import {
  IconCalendar,
  IconCheck,
  IconFolder,
  IconHighlight,
  IconHome,
  IconList,
  IconPushpin,
  IconStar,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId, useLayoutEffect, useRef, useState } from "react"

import ListTitlePickerFolder from "./ListTitlePickerFolder"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { polyglotState } from "@/hooks/useLanguage"
import {
  dataState,
  feedsGroupedByIdState,
  knownUnreadTotalState,
  unreadTotalState,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import {
  compactNavDestinationsState,
  pinnedSourcesState,
  settingsState,
  showCountsState,
  updateSettings,
} from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import {
  COMPACT_NAV_DESTINATIONS,
  resolveCompactNavHiddenDestinations,
} from "@/utils/compact-navigation"
import {
  isSourcePinned,
  movePinnedSource,
  orderPinnedSourcesAs,
  resolvePinnedFeeds,
  searchPickerDestinations,
  togglePinnedSource,
} from "@/utils/pinned-sources"
import { formatNavigationCountLabel } from "@/utils/source-navigation"

const formatCount = (count) => new Intl.NumberFormat().format(count)

// The bar destinations as picker rows: same icon, label, count and route as the bottom bar
// itself. "all" is deliberately absent — when it is hidden from the bar, the picker's own
// "All folders" row already navigates to /all, so it is never duplicated.
const NAV_DESTINATION_ROWS = {
  [COMPACT_NAV_DESTINATIONS.HOME]: {
    Icon: IconHome,
    labelKey: "settings.post_login_page_option_home",
    path: "/",
    count: 0,
    countType: "unread",
  },
  [COMPACT_NAV_DESTINATIONS.TODAY]: {
    Icon: IconCalendar,
    labelKey: "sidebar.today",
    path: "/today",
    countFrom: "unreadTodayCount",
    countType: "unread",
  },
  [COMPACT_NAV_DESTINATIONS.STARRED]: {
    Icon: IconStar,
    labelKey: "sidebar.starred",
    path: "/starred",
    countFrom: "starredCount",
    countType: "items",
  },
  [COMPACT_NAV_DESTINATIONS.HIGHLIGHTS]: {
    Icon: IconHighlight,
    labelKey: "highlights.title",
    path: "/highlights",
    count: 0,
    countType: "unread",
  },
  [COMPACT_NAV_DESTINATIONS.SOURCES]: {
    Icon: IconFolder,
    labelKey: "sidebar.sources",
    path: "/sources",
    count: 0,
    countType: "unread",
  },
}

const DestinationButton = ({ option, onSelect }) => {
  const showCounts = useStore(showCountsState)
  return (
    <button
      aria-current={option.selected ? "page" : undefined}
      className="list-title-picker-item"
      data-testid={option.navKey ? `list-title-pick-${option.navKey}` : undefined}
      type="button"
      aria-label={
        showCounts
          ? option.navKey
            ? formatNavigationCountLabel(option.label, option.count, {
                countType: option.countType,
                polyglot: option.polyglot,
              })
            : option.ariaLabel
          : option.label
      }
      onClick={() => onSelect(option)}
    >
      {option.icon}
      <span className="list-title-picker-name">{option.label}</span>
      {showCounts && option.showCount !== false && (
        <span className="list-title-picker-count">({formatCount(option.count)})</span>
      )}
      <span className="list-title-picker-check">
        {option.selected && <IconCheck aria-hidden="true" />}
      </span>
    </button>
  )
}

/**
 * @param {{
 *   canMoveDown?: boolean,
 *   canMoveUp?: boolean,
 *   feed: any,
 *   folderLabel?: string,
 *   isPinned: boolean,
 *   onMove?: (feedId: number, direction: number) => void,
 *   polyglot: any,
 *   reordering?: boolean,
 *   selected: boolean,
 *   onSelect: (target: { path: string, selected: boolean }) => void,
 *   onTogglePin: (feedId: number) => void,
 * }} props
 */
const SourceRow = ({
  canMoveDown = false,
  canMoveUp = false,
  feed,
  folderLabel = "",
  isPinned,
  onMove,
  polyglot,
  reordering = false,
  selected,
  onSelect,
  onTogglePin,
}) => {
  const countsKnown = useStore(knownUnreadTotalState) !== undefined
  const showCounts = useStore(showCountsState) && countsKnown
  const name = folderLabel ? [feed.title, folderLabel].join(", ") : feed.title
  const count = feed.unreadCount ?? 0
  const pinLabel = polyglot.t(
    isPinned ? "article_list.view_picker_unpin" : "article_list.view_picker_pin",
    { name: feed.title },
  )

  return (
    <li className="list-title-picker-source-row">
      <button
        aria-current={selected ? "page" : undefined}
        className="list-title-picker-item list-title-picker-source-action"
        type="button"
        aria-label={
          showCounts ? polyglot.t("article_list.view_picker_option", { name, count }) : name
        }
        onClick={() => onSelect({ path: `/feed/${feed.id}`, selected })}
      >
        <FeedSourceMark className="list-title-picker-source-mark" feed={feed} size={18} />
        <span className="list-title-picker-text">
          <span className="list-title-picker-name">{feed.title}</span>
          {folderLabel && <span className="list-title-picker-folder">{folderLabel}</span>}
        </span>
        {showCounts && <span className="list-title-picker-count">({formatCount(count)})</span>}
        <span className="list-title-picker-check">
          {selected && <IconCheck aria-hidden="true" />}
        </span>
      </button>
      {reordering && isPinned && onMove ? (
        <div className="list-title-picker-reorder-actions">
          <button
            aria-label={polyglot.t("smart_views.move_up_named", { name: feed.title })}
            className="list-title-picker-reorder-btn"
            disabled={!canMoveUp}
            type="button"
            onClick={() => onMove(feed.id, -1)}
          >
            ↑
          </button>
          <button
            aria-label={polyglot.t("smart_views.move_down_named", { name: feed.title })}
            className="list-title-picker-reorder-btn"
            disabled={!canMoveDown}
            type="button"
            onClick={() => onMove(feed.id, 1)}
          >
            ↓
          </button>
        </div>
      ) : (
        <button
          aria-label={pinLabel}
          aria-pressed={isPinned}
          className="list-title-picker-pin"
          type="button"
          onClick={() => onTogglePin(feed.id)}
        >
          <IconPushpin aria-hidden="true" fill={isPinned ? "currentColor" : "none"} />
        </button>
      )}
    </li>
  )
}

const togglePin = (feedId) =>
  updateSettings({ pinnedSources: togglePinnedSource(pinnedSourcesState.get(), feedId) })

// The row of what is on screen, brought into the menu's own view; the page never moves. Offsets,
// not boxes: the sheet and the popover are still growing into place.
const showCurrentRow = (scroller) => {
  const row = scroller.querySelector('[aria-current="page"]')
  if (!row) {
    return
  }
  let top = 0
  for (let node = row; node && node !== scroller; node = node.offsetParent) {
    top += node.offsetTop
  }
  const { clientHeight, scrollTop } = scroller
  if (top < scrollTop || top + row.offsetHeight > scrollTop + clientHeight) {
    scroller.scrollTop = top - (clientHeight - row.offsetHeight) / 2
  }
}

/**
 * What the list title opens, the same in the phones' bottom sheet and in the wide windows' popover:
 * the hidden bottom-bar destinations (compact widths), the pinned sources, "All folders" and the
 * folders, each of which opens its sources in place; while the reader types, one flat list of the
 * folders and sources that match. It is mounted anew each time the picker opens: the search starts
 * empty, only the folder on screen starts open, and a source just unpinned keeps its row until
 * then, so no row moves under the finger.
 */
const ListTitlePickerContent = ({
  current,
  id,
  isCompact,
  onSelect,
  searchInputRef,
  showSearch,
  touchUi,
}) => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const visibleFeeds = useStore(visibleFeedsState)
  const feedsByFolder = useStore(feedsGroupedByIdState)
  const unreadTotal = useStore(unreadTotalState)
  const countsKnown = useStore(knownUnreadTotalState) !== undefined
  const compactNavDestinations = useStore(compactNavDestinationsState)
  const pinnedSources = useStore(pinnedSourcesState)
  const { language } = useStore(settingsState, { keys: ["language"] })
  const { knownCounts, starredCount, unreadTodayCount } = useStore(dataState, {
    keys: ["knownCounts", "starredCount", "unreadTodayCount"],
  })
  const pinnedHeadingId = useId()
  const [query, setQuery] = useState("")
  const [pinnedOnOpen, setPinnedOnOpen] = useState(pinnedSources)
  const [reorderingPinned, setReorderingPinned] = useState(false)
  // The folders the reader opened or closed since the menu opened.
  const [toggled, setToggled] = useState({})
  const scrollRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const groupsRef = useRef(/** @type {HTMLDivElement | null} */ (null))

  useLayoutEffect(() => {
    if (!isCompact && !touchUi && showSearch) {
      searchInputRef.current?.focus({ preventScroll: true })
    }
  }, [isCompact, searchInputRef, showSearch, touchUi])

  // The results of a search start at the top; without one, the current row is in sight.
  const searchText = query.trim()
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    scroller.scrollTop = 0
    if (!searchText) {
      showCurrentRow(scroller)
    }
  }, [searchText])

  const isCurrent = (from, id) => current.from === from && String(current.id) === String(id)

  const renderDestination = (option) => (
    <li key={option.key}>
      <DestinationButton option={option} onSelect={onSelect} />
    </li>
  )

  // No number until the server has given it: nothing is not zero.
  const nameWithCount = (name, count) =>
    countsKnown ? polyglot.t("article_list.view_picker_option", { name, count }) : name

  const folderOption = (category) => {
    const label = formatCategoryDisplayName(category)
    const count = category.unreadCount ?? 0
    return {
      key: `category-${category.id}`,
      ariaLabel: nameWithCount(label, count),
      icon: <IconFolder aria-hidden="true" />,
      label,
      count,
      showCount: countsKnown,
      path: `/category/${category.id}`,
      selected: isCurrent("category", category.id),
    }
  }

  const renderSource = (feed, folderLabel) => (
    <SourceRow
      key={`feed-${feed.id}`}
      feed={feed}
      folderLabel={folderLabel}
      isPinned={isSourcePinned(pinnedSources, feed.id)}
      polyglot={polyglot}
      selected={isCurrent("feed", feed.id)}
      onSelect={onSelect}
      onTogglePin={togglePin}
    />
  )

  const currentFolderId =
    current.from === "category"
      ? current.id
      : current.from === "feed"
        ? visibleFeeds.find((feed) => isCurrent("feed", feed.id))?.category.id
        : undefined
  const isFolderOpen = (folderId) =>
    toggled[folderId] ?? (categories.length === 1 || String(folderId) === String(currentFolderId))

  // Closing a folder near the end would shorten the list and pull its row down: the list keeps the
  // height that is in view, and gives it back as the reader scrolls up.
  const keepHeightInView = ({ onlyLess = false } = {}) => {
    const [groups, scroller] = [groupsRef.current, scrollRef.current]
    if (!groups || !scroller) {
      return
    }
    const height = scroller.scrollTop + scroller.clientHeight
    if (!onlyLess || Number.parseFloat(groups.style.minHeight) > height) {
      groups.style.minHeight = scroller.scrollTop > 0 ? `${height}px` : ""
    }
  }

  const toggleFolder = (folderId) => {
    keepHeightInView()
    const open = !isFolderOpen(folderId)
    setToggled((previous) => ({ ...previous, [folderId]: open }))
  }

  const renderBranch = (category) => {
    const option = folderOption(category)
    const feeds = feedsByFolder[category.id] ?? []
    const open = isFolderOpen(category.id)
    return (
      <ListTitlePickerFolder
        key={option.key}
        expandable={feeds.length > 0}
        open={open}
        row={<DestinationButton option={option} onSelect={onSelect} />}
        label={polyglot.t(open ? "home_page.collapse_category" : "home_page.expand_category", {
          name: option.label,
        })}
        onToggle={() => toggleFolder(category.id)}
      >
        {open && feeds.map((feed) => renderSource(feed))}
      </ListTitlePickerFolder>
    )
  }

  const renderResults = () => {
    const results = searchPickerDestinations({
      categories,
      feeds: visibleFeeds,
      language,
      pinnedIds: pinnedOnOpen,
      query,
    })
    return results.categories.length + results.feeds.length === 0 ? (
      <div className="list-title-picker-empty" role="status">
        {polyglot.t("article_list.view_picker_empty")}
      </div>
    ) : (
      <ul className="list-title-picker-list">
        {results.categories.map((category) => renderDestination(folderOption(category)))}
        {results.feeds.map((feed) => renderSource(feed, formatCategoryDisplayName(feed.category)))}
      </ul>
    )
  }

  const renderGroups = () => {
    const navCounts = { starredCount, unreadTodayCount }
    const hiddenNavKeys = isCompact
      ? resolveCompactNavHiddenDestinations(compactNavDestinations).filter(
          (key) => key !== COMPACT_NAV_DESTINATIONS.ALL,
        )
      : []
    const pinnedFeeds = resolvePinnedFeeds(pinnedOnOpen, visibleFeeds)
    const activePinnedIds = pinnedFeeds
      .filter((feed) => isSourcePinned(pinnedSources, feed.id))
      .map((feed) => feed.id)
    const canReorderPinned = activePinnedIds.length > 1
    const showPinnedReorder = canReorderPinned && reorderingPinned
    const movePin = (feedId, direction) => {
      const shownIds = movePinnedSource(pinnedOnOpen, feedId, direction, activePinnedIds)
      setPinnedOnOpen(shownIds)
      updateSettings({ pinnedSources: orderPinnedSourcesAs(pinnedSourcesState.get(), shownIds) })
    }
    const allLabel = polyglot.t("article_list.view_picker_all")
    return (
      <>
        {hiddenNavKeys.length > 0 && (
          <>
            <ul className="list-title-picker-list">
              {hiddenNavKeys.map((key) => {
                const row = NAV_DESTINATION_ROWS[key]
                return renderDestination({
                  key: `nav-${key}`,
                  navKey: key,
                  icon: <row.Icon aria-hidden="true" />,
                  label: polyglot.t(row.labelKey),
                  count: row.countFrom ? navCounts[row.countFrom] : row.count,
                  countType: row.countType,
                  polyglot,
                  showCount: row.countFrom !== undefined && Boolean(knownCounts[row.countFrom]),
                  path: row.path,
                  selected: current.from === key,
                })
              })}
            </ul>
            <Divider className="list-menu-divider" />
          </>
        )}

        {pinnedFeeds.length > 0 && (
          <>
            <div aria-labelledby={pinnedHeadingId} className="list-title-picker-group" role="group">
              <div className="list-title-picker-heading">
                <span id={pinnedHeadingId}>{polyglot.t("article_list.view_picker_pinned")}</span>
                {canReorderPinned && (
                  <button
                    aria-pressed={showPinnedReorder}
                    className="list-title-picker-order-toggle"
                    type="button"
                    onClick={() => setReorderingPinned((previous) => !previous)}
                  >
                    {polyglot.t(
                      showPinnedReorder
                        ? "article_list.view_picker_done"
                        : "article_list.view_picker_reorder",
                    )}
                  </button>
                )}
              </div>
              <ul className="list-title-picker-list">
                {pinnedFeeds.map((feed) => {
                  const activeIndex = activePinnedIds.indexOf(feed.id)
                  return (
                    <SourceRow
                      key={`pinned-feed-${feed.id}`}
                      canMoveDown={activeIndex !== -1 && activeIndex < activePinnedIds.length - 1}
                      canMoveUp={activeIndex > 0}
                      feed={feed}
                      isPinned={activeIndex !== -1}
                      polyglot={polyglot}
                      reordering={showPinnedReorder}
                      selected={isCurrent("feed", feed.id)}
                      onMove={movePin}
                      onSelect={onSelect}
                      onTogglePin={togglePin}
                    />
                  )
                })}
              </ul>
            </div>
            <Divider className="list-menu-divider" />
          </>
        )}

        <ul className="list-title-picker-list">
          {renderDestination({
            key: "all",
            ariaLabel: nameWithCount(allLabel, unreadTotal),
            icon: <IconList aria-hidden="true" />,
            label: allLabel,
            count: unreadTotal,
            showCount: countsKnown,
            path: "/all",
            selected: current.from === "all",
          })}
        </ul>

        {categories.length > 0 && (
          <>
            <Divider className="list-menu-divider" />
            <ul className="list-title-picker-list">
              {categories.map((category) => renderBranch(category))}
            </ul>
          </>
        )}
      </>
    )
  }

  const searchLabel = polyglot.t("article_list.view_picker_search")

  return (
    // The sheet's focus starts on its close button: on the search field, its first control, it would
    // open the keyboard over the list.
    <div data-no-autofocus className="list-title-picker-content" id={id}>
      {showSearch && (
        <div className="list-title-picker-search">
          <Input.Search
            ref={searchInputRef}
            allowClear
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={setQuery}
            // On touch the keyboard covers the end of the list: its own key puts it away.
            onPressEnter={touchUi ? (event) => event.target.blur() : undefined}
          />
        </div>
      )}
      <div
        ref={scrollRef}
        className="list-title-picker-scroll"
        onScroll={() => keepHeightInView({ onlyLess: true })}
      >
        {searchText ? (
          renderResults()
        ) : (
          // Its own key: what is kept on this box must not pass to the results.
          <div key="groups" ref={groupsRef}>
            {renderGroups()}
          </div>
        )}
      </div>
    </div>
  )
}

export default ListTitlePickerContent
