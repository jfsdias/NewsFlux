import { IconCheckCircle, IconCompass, IconUser } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useRef } from "react"
import { Link } from "react-router"

import useDiscoverAvailable from "@/hooks/useDiscoverAvailable"
import useHomeHeaderFit from "@/hooks/useHomeHeaderFit"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import useWindowClass from "@/hooks/useWindowClass"
import { currentDayState } from "@/store/clockState"
import { setActiveContent } from "@/store/contentState"
import { formatHomeDate } from "@/utils/home-essentials"

import "./HomeHeader.css"

/**
 * Home header for compact and medium widths: the date as a small label above the page's only h1
 * ("Home", the same name as the navigation tab; "Today" is a different list) with the time of its
 * last update beside it (`refresh`, passed in), then the search control (passed in, it owns the
 * search dialog) and an account button that opens Settings. The existing
 * Settings entry points (drawer profile menu, desktop sidebar) are unchanged. On phones, where the
 * tab bar shows the destinations picked in Settings (up to 4), Discover (when available) is the
 * compass beside search.
 */
const HomeHeader = ({ polyglot, refresh, search }) => {
  const { setSettingsModalVisible } = useModalToggle()
  const discoverAvailable = useDiscoverAvailable()
  const { isCompact } = useWindowClass()
  // The language actually loaded, so the date matches the interface after an en-US fallback.
  const { language } = useStore(polyglotState, { keys: ["language"] })
  const today = useStore(currentDayState)
  const headerRef = useRef(null)
  useHomeHeaderFit(headerRef)
  return (
    <header ref={headerRef} className="home-header">
      <div className="home-header-title">
        <span className="home-header-date">{formatHomeDate(new Date(today), language)}</span>
        <div className="home-header-name">
          <h1 tabIndex={-1}>{polyglot.t("settings.post_login_page_option_home")}</h1>
          {refresh}
        </div>
      </div>
      <div className="home-header-actions">
        {search}
        {isCompact && (
          <Link
            aria-label={polyglot.t("sidebar.morning")}
            className="home-header-action home-header-catch-up"
            data-testid="home-header-catch-up"
            to="/catch-up"
            onClick={() => setActiveContent(null)}
          >
            <IconCheckCircle aria-hidden="true" />
          </Link>
        )}
        {discoverAvailable && isCompact && (
          <Link
            aria-label={polyglot.t("sidebar.discover")}
            className="home-header-action home-header-discover"
            data-testid="home-header-discover"
            to="/discover"
            onClick={() => setActiveContent(null)}
          >
            <IconCompass aria-hidden="true" />
          </Link>
        )}
        <button
          aria-haspopup="dialog"
          aria-label={polyglot.t("home_page.account_settings")}
          className="home-header-avatar"
          type="button"
          onClick={() => setSettingsModalVisible(true)}
        >
          <span>
            <IconUser aria-hidden="true" />
          </span>
        </button>
      </div>
    </header>
  )
}

export default HomeHeader
