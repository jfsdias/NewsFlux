import {
  IconCalendar,
  IconFolder,
  IconHighlight,
  IconHome,
  IconStar,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useCallback, useMemo, useRef } from "react"
import { useLocation, useNavigate } from "react-router"

import OfflineMark from "@/components/ui/OfflineMark"
import useBottomBarPill from "@/hooks/useBottomBarPill"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import { isPhotoSliderVisibleState } from "@/hooks/usePhotoSlider"
import useWindowClass from "@/hooks/useWindowClass"
import { contentState, setActiveContent } from "@/store/contentState"
import { dataState, unreadTotalState } from "@/store/dataState"
import { compactNavDestinationsState, showCountsState } from "@/store/settingsState"
import {
  COMPACT_NAV_DESTINATIONS,
  resolveCompactNavActiveKey,
  resolveCompactNavVisibleDestinations,
  shouldRenderCompactNavigation,
} from "@/utils/compact-navigation"
import { OFFLINE_MARK_BARS } from "@/utils/offline-status"
import { formatNavigationCountLabel, navigationIndicator } from "@/utils/source-navigation"
import { tapOwnTab } from "@/utils/tab-navigation"

import "./CompactNavigation.css"

const CompactNavigation = () => {
  const { windowClass } = useWindowClass()
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const isReaderActive = Boolean(activeContent)

  const isVisible = shouldRenderCompactNavigation({ windowClass, isReaderActive })

  const location = useLocation()
  const navigate = useNavigate()
  const { polyglot } = useStore(polyglotState)

  const showCounts = useStore(showCountsState)
  const unreadTotal = useStore(unreadTotalState)
  const { starredCount, unreadTodayCount } = useStore(dataState, {
    keys: ["starredCount", "unreadTodayCount"],
  })
  // The owner's bottom-bar pick (DESIGN.md §6.1: at most 4 destinations). The bar renders them
  // in canonical order; a hidden destination keeps its route reachable elsewhere and simply gets
  // no tab here.
  const compactNavDestinations = useStore(compactNavDestinationsState)
  const visibleDestinationKeys = useMemo(
    () => resolveCompactNavVisibleDestinations(compactNavDestinations),
    [compactNavDestinations],
  )
  // Sheets and menus keep the bar fully shown (DESIGN.md §6.1 pill rule): the settings sheet, the
  // add-feed sheet, the photo slider and any Arco overlay the pill hook detects in the DOM.
  const { addFeedModalVisible, settingsModalVisible } = useModalToggle()
  const isPhotoSliderVisible = useStore(isPhotoSliderVisibleState)

  const navRef = useRef(/** @type {HTMLElement | null} */ (null))
  const { isPill, restore } = useBottomBarPill({
    enabled: isVisible,
    isForcedVisible: settingsModalVisible || addFeedModalVisible || isPhotoSliderVisible,
    navRef,
    resetKey: location.pathname,
  })

  const activeKey = useMemo(
    () => resolveCompactNavActiveKey(location.pathname),
    [location.pathname],
  )

  const handleNavigate = useCallback(
    (path) => {
      if (!tapOwnTab(location.pathname, path)) {
        navigate(path)
        setActiveContent(null)
      }
      restore()
    },
    [location.pathname, navigate, restore],
  )

  // A tap on the pill brings the full bar back (DESIGN.md §6.1) and does not navigate: in the
  // pill the bar shows only the active destination (icon + one-word label + badge, like a
  // minimized tab bar — DESIGN.md §6.1 forbids icon-only navigation), so the pill's button and its
  // padding both just expand the bar.
  // The pill is disabled on routes with no active destination (e.g. /history) and when the
  // active destination is hidden by the owner's pick: the full bar stays (with no active item)
  // and every shown button navigates.
  const isActiveDestinationVisible = activeKey != null && visibleDestinationKeys.includes(activeKey)
  const showPill = isPill && isActiveDestinationVisible
  const handlePillTap = useCallback(() => {
    if (showPill) {
      restore()
    }
  }, [showPill, restore])

  if (!isVisible || !polyglot) {
    return null
  }

  const items = [
    {
      key: COMPACT_NAV_DESTINATIONS.HOME,
      label: polyglot.t("settings.post_login_page_option_home"),
      Icon: IconHome,
      onClick: () => handleNavigate("/"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.HOME,
      count: 0,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.ALL,
      label: polyglot.t("sidebar.all"),
      Icon: IconUnorderedList,
      onClick: () => handleNavigate("/all"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.ALL,
      count: unreadTotal,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.TODAY,
      label: polyglot.t("sidebar.today"),
      Icon: IconCalendar,
      onClick: () => handleNavigate("/today"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.TODAY,
      count: unreadTodayCount,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.STARRED,
      label: polyglot.t("sidebar.starred"),
      Icon: IconStar,
      onClick: () => handleNavigate("/starred"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.STARRED,
      count: starredCount,
      countType: "items",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
      label: polyglot.t("sidebar.highlights"),
      Icon: IconHighlight,
      onClick: () => handleNavigate("/highlights"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
      count: 0,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.SOURCES,
      label: polyglot.t("sidebar.sources"),
      Icon: IconFolder,
      onClick: () => handleNavigate("/sources"),
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.SOURCES,
      count: 0,
      countType: "unread",
    },
  ]

  const navAriaLabel = polyglot.t("sidebar.navigation_menu")

  // Pill content (lead decision; DESIGN.md §6.1 forbids icon-only navigation): in the pill the bar
  // shows ONLY the active destination — icon + its one-word label (+ its unread badge) in a
  // compact glass capsule, like a minimized tab bar. A tap anywhere on the pill restores the full
  // bar and does NOT navigate. The pill is disabled when no shown destination is active (e.g.
  // /history, or a hidden active destination): the full bar stays and every button navigates.
  const barItems = items.filter((item) => visibleDestinationKeys.includes(item.key))
  const pillItems = barItems.filter((item) => item.isActive)
  const visibleItems = showPill && pillItems.length > 0 ? pillItems : barItems

  return (
    <nav
      ref={navRef}
      aria-label={navAriaLabel}
      className={classNames("compact-nav-bar", { "compact-nav-bar-pill": showPill })}
      data-pill={showPill ? "true" : undefined}
      data-testid="compact-nav-bar"
      data-window-class={windowClass}
    >
      <div
        className="compact-nav-items nf-glass-bar"
        data-testid="compact-nav-items"
        onClick={handlePillTap}
      >
        {visibleItems.map((item) => {
          const { Icon, count, countType, isActive, key, label, onClick } = item
          const { badge, dot } = navigationIndicator(count, countType, showCounts)
          const accessibleName = formatNavigationCountLabel(label, showCounts ? count : 0, {
            dot,
            countType,
            polyglot,
          })
          // The pill's button says what it does ("Show navigation (All)", pt-BR "Mostrar
          // navegação (Todos)") and is not aria-current: it restores the bar, it does not mark a
          // page. The full bar keeps aria-current="page" on the active destination.
          const pillButton = showPill && isActive

          return (
            <button
              key={key}
              aria-current={!pillButton && isActive ? "page" : undefined}
              aria-expanded={pillButton ? "false" : undefined}
              data-nav-key={key}
              data-testid={`compact-nav-${key}`}
              type="button"
              aria-label={
                pillButton ? polyglot.t("sidebar.show_navigation", { label }) : accessibleName
              }
              className={classNames("compact-nav-item", {
                "compact-nav-item-active": isActive,
              })}
              onClick={showPill ? restore : onClick}
            >
              <div className="compact-nav-icon-wrapper">
                <Icon aria-hidden="true" />
                {dot && <span aria-hidden="true" className="navigation-unread-dot" />}
                {badge && (
                  <span aria-hidden="true" className="compact-nav-badge">
                    {badge}
                  </span>
                )}
              </div>
              <span className="compact-nav-label">{label}</span>
            </button>
          )
        })}
        <OfflineMark bar={OFFLINE_MARK_BARS.COMPACT_NAV} />
      </div>
    </nav>
  )
}

CompactNavigation.displayName = "CompactNavigation"

export default memo(CompactNavigation)
