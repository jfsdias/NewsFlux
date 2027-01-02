import {
  IconBook,
  IconCalendar,
  IconCompass,
  IconFolder,
  IconHighlight,
  IconHome,
  IconSettings,
  IconStar,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useMemo } from "react"
import { Link, useLocation } from "react-router"

import OfflineMark from "@/components/ui/OfflineMark"
import useDiscoverAvailable from "@/hooks/useDiscoverAvailable"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import useWindowClass from "@/hooks/useWindowClass"
import { contentState, setActiveContent } from "@/store/contentState"
import { dataState, unreadTotalState } from "@/store/dataState"
import { showCountsState } from "@/store/settingsState"
import { narrowBookState, readerDockedState } from "@/store/splitViewState"
import { COMPACT_NAV_DESTINATIONS, resolveCompactNavActiveKey } from "@/utils/compact-navigation"
import { OFFLINE_MARK_BARS } from "@/utils/offline-status"
import {
  formatNavigationCountLabel,
  navigationIndicator,
  RAIL_NAVIGATION_BADGE_MAX,
} from "@/utils/source-navigation"
import { keepOwnTab } from "@/utils/tab-navigation"

// Catch up is a rail destination only. /morning is matched so the rail keeps its place during
// the redirect.
const isMorningRoute = (pathname) =>
  ["/catch-up", "/morning"].some((root) => pathname === root || pathname.startsWith(`${root}/`))

import "./MediumNavigation.css"

const MediumNavigation = () => {
  const { isMedium } = useWindowClass()
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const isNarrowBook = useStore(narrowBookState)
  const isReaderDocked = useStore(readerDockedState) && !isNarrowBook
  // A docked reader sits beside the list, so the rail stays; a full-size reader covers it.
  const isReaderActive = Boolean(activeContent) && !isReaderDocked
  const location = useLocation()
  // The rail is the only navigation at MEDIUM width, so it carries Settings: list routes (a source,
  // a folder, All, Today, Starred) have no other way to it at this size.
  const { setSettingsModalVisible } = useModalToggle()
  const { polyglot } = useStore(polyglotState)
  const showCounts = useStore(showCountsState)
  const unreadTotal = useStore(unreadTotalState)
  const discoverAvailable = useDiscoverAvailable()
  const { starredCount, unreadTodayCount } = useStore(dataState, {
    keys: ["starredCount", "unreadTodayCount"],
  })

  const activeKey = useMemo(
    () => resolveCompactNavActiveKey(location.pathname),
    [location.pathname],
  )

  if (!isMedium || isReaderActive || !polyglot) {
    return null
  }

  const items = [
    {
      key: COMPACT_NAV_DESTINATIONS.HOME,
      label: polyglot.t("settings.post_login_page_option_home"),
      Icon: IconHome,
      to: "/",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.HOME,
      count: 0,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.ALL,
      label: polyglot.t("sidebar.all"),
      Icon: IconUnorderedList,
      to: "/all",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.ALL,
      count: unreadTotal,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.TODAY,
      label: polyglot.t("sidebar.today"),
      Icon: IconCalendar,
      to: "/today",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.TODAY,
      count: unreadTodayCount,
      countType: "unread",
    },
    {
      key: "morning",
      label: polyglot.t("sidebar.morning"),
      Icon: IconBook,
      to: "/catch-up",
      isActive: isMorningRoute(location.pathname),
      count: 0,
      countType: "unread",
    },
    discoverAvailable && {
      key: "discover",
      label: polyglot.t("sidebar.discover"),
      Icon: IconCompass,
      to: "/discover",
      isActive: location.pathname === "/discover",
      count: 0,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.STARRED,
      label: polyglot.t("sidebar.starred"),
      Icon: IconStar,
      to: "/starred",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.STARRED,
      count: starredCount,
      countType: "items",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
      label: polyglot.t("sidebar.highlights"),
      Icon: IconHighlight,
      to: "/highlights",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
      count: 0,
      countType: "unread",
    },
    {
      key: COMPACT_NAV_DESTINATIONS.SOURCES,
      label: polyglot.t("sidebar.sources"),
      Icon: IconFolder,
      to: "/sources",
      isActive: activeKey === COMPACT_NAV_DESTINATIONS.SOURCES,
      count: 0,
      countType: "unread",
    },
  ].filter(Boolean)

  return (
    <nav
      aria-label={polyglot.t("sidebar.navigation_menu")}
      className="medium-navigation-rail"
      data-testid="medium-navigation-rail"
      data-window-class="MEDIUM"
    >
      <div className="medium-navigation-items">
        {items.map((item) => {
          const { Icon, count, countType, isActive, key, label } = item
          const { badge, dot } = navigationIndicator(
            count,
            countType,
            showCounts,
            RAIL_NAVIGATION_BADGE_MAX,
          )
          const accessibleName = formatNavigationCountLabel(label, showCounts ? count : 0, {
            dot,
            countType,
            polyglot,
          })
          const controlClassName = classNames("medium-navigation-item", {
            "medium-navigation-item-active": isActive,
          })
          const contents = (
            <>
              <span aria-hidden="true" className="medium-navigation-icon-wrapper">
                <Icon />
                {dot && <span aria-hidden="true" className="navigation-unread-dot" />}
                {badge && <span className="medium-navigation-badge">{badge}</span>}
              </span>
              <span className="medium-navigation-label">{label}</span>
            </>
          )

          return (
            <Link
              key={key}
              aria-current={isActive ? "page" : undefined}
              aria-label={accessibleName}
              className={controlClassName}
              data-nav-key={key}
              data-testid={`medium-nav-${key}`}
              to={item.to}
              onClick={(event) => {
                keepOwnTab(event, location.pathname, item.to)
                setActiveContent(null)
              }}
            >
              {contents}
            </Link>
          )
        })}
        <button
          aria-haspopup="dialog"
          aria-label={polyglot.t("sidebar.settings")}
          className="medium-navigation-item medium-navigation-settings"
          data-testid="medium-nav-settings"
          type="button"
          onClick={() => setSettingsModalVisible(true)}
        >
          <span aria-hidden="true" className="medium-navigation-icon-wrapper">
            <IconSettings />
          </span>
          <span className="medium-navigation-label">{polyglot.t("sidebar.settings")}</span>
        </button>
        <OfflineMark bar={OFFLINE_MARK_BARS.MEDIUM_NAV} />
      </div>
    </nav>
  )
}

MediumNavigation.displayName = "MediumNavigation"

export default memo(MediumNavigation)
