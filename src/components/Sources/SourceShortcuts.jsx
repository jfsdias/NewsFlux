import { IconBook, IconCompass, IconHighlight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { Link } from "react-router"

import useDiscoverAvailable from "@/hooks/useDiscoverAvailable"
import { polyglotState } from "@/hooks/useLanguage"
import useWindowClass from "@/hooks/useWindowClass"
import { setActiveContent } from "@/store/contentState"
import { accountHighlightsState } from "@/store/highlightsState"
import { desktopSidebarCollapsedState } from "@/store/sidebarState"

/**
 * The Sources page's shortcuts, on one line: the views with no tab of their own. Where the side
 * rail or the desktop sidebar is on screen, Catch up and Discover are already there and only
 * Highlights remains; with nothing to show there is no card.
 */
const SourceShortcuts = () => {
  const { polyglot } = useStore(polyglotState)
  const { isCompact, isDesktop } = useWindowClass()
  const sidebarCollapsed = useStore(desktopSidebarCollapsedState)
  const discoverAvailable = useDiscoverAvailable()
  const hasHighlights = useStore(accountHighlightsState).length > 0
  const inNavigation = !isCompact && !(isDesktop && sidebarCollapsed)
  const shortcuts = [
    !inNavigation && {
      key: "catch-up",
      Icon: IconBook,
      label: polyglot.t("sidebar.morning"),
      to: "/catch-up",
    },
    !inNavigation &&
      discoverAvailable && {
        key: "discover",
        Icon: IconCompass,
        label: polyglot.t("sidebar.discover"),
        to: "/discover",
      },
    hasHighlights && {
      key: "highlights",
      Icon: IconHighlight,
      label: polyglot.t("highlights.title"),
      to: "/highlights",
    },
  ].filter(Boolean)

  if (shortcuts.length === 0) {
    return null
  }

  return (
    <section
      aria-label={polyglot.t("sources.views_title")}
      className="sources-views"
      data-testid="sources-views"
    >
      <ul className="sources-views-list">
        {shortcuts.map(({ key, Icon, label, to }) => (
          <li key={key}>
            <Link
              className="sources-view-link"
              data-testid={`sources-${key}`}
              to={to}
              onClick={() => setActiveContent(null)}
            >
              <span aria-hidden="true" className="sources-view-icon">
                <Icon />
              </span>
              <span>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default SourceShortcuts
