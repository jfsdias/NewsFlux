import {
  IconCalendar,
  IconFolder,
  IconHighlight,
  IconHome,
  IconStar,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId } from "react"

import PickRows from "./PickRows"

import { polyglotState } from "@/hooks/useLanguage"
import { compactNavDestinationsState, updateSettings } from "@/store/settingsState"
import {
  COMPACT_NAV_DESTINATIONS,
  COMPACT_NAV_MAX_DESTINATIONS,
  COMPACT_NAV_MIN_DESTINATIONS,
  toggleCompactNavDestination,
} from "@/utils/compact-navigation"

import "./BottomBarPicker.css"

// The bar destinations with the same icons and labels the bar itself uses.
const DESTINATION_ROWS = [
  {
    key: COMPACT_NAV_DESTINATIONS.HOME,
    Icon: IconHome,
    labelKey: "settings.post_login_page_option_home",
  },
  {
    key: COMPACT_NAV_DESTINATIONS.ALL,
    Icon: IconUnorderedList,
    labelKey: "sidebar.all",
  },
  {
    key: COMPACT_NAV_DESTINATIONS.TODAY,
    Icon: IconCalendar,
    labelKey: "sidebar.today",
  },
  {
    key: COMPACT_NAV_DESTINATIONS.STARRED,
    Icon: IconStar,
    labelKey: "sidebar.starred",
  },
  {
    key: COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
    Icon: IconHighlight,
    labelKey: "highlights.title",
  },
  {
    key: COMPACT_NAV_DESTINATIONS.SOURCES,
    Icon: IconFolder,
    labelKey: "sidebar.sources",
  },
]

// Settings > Appearance > Bottom bar: which destinations the compact bottom bar shows
// (DESIGN.md §6.1, at most 4). Rows are checkboxes with the bar's own icons; at 4 picks the
// unchecked rows lock ("turn one off to pick another"), at 2 the checked rows lock ("keep at
// least 2"). The bar itself always renders the picks in canonical order.
const BottomBarPicker = () => {
  const { polyglot } = useStore(polyglotState)
  const destinations = useStore(compactNavDestinationsState)
  const hintId = useId()

  const atMax = destinations.length >= COMPACT_NAV_MAX_DESTINATIONS
  const atMin = destinations.length <= COMPACT_NAV_MIN_DESTINATIONS
  const hintKey = atMax
    ? "appearance.bottom_bar_max_hint"
    : atMin
      ? "appearance.bottom_bar_min_hint"
      : null

  const handleToggle = (key) => {
    const next = toggleCompactNavDestination(destinations, key)
    if (next) {
      updateSettings({ compactNavDestinations: next })
    }
  }

  return (
    <div className="bottom-bar-picker">
      <PickRows
        disabledRow={(key, checked) => (checked ? atMin : atMax)}
        groupLabel={polyglot.t("appearance.bottom_bar_title")}
        groupTestId="bottom-bar-picker"
        hintId={hintId}
        rows={DESTINATION_ROWS}
        selected={destinations}
        testIdPrefix="bottom-bar-pick"
        onToggle={handleToggle}
      />
      {hintKey && (
        <p
          className="bottom-bar-picker-hint"
          data-testid="bottom-bar-picker-hint"
          id={hintId}
          role="status"
        >
          {polyglot.t(hintKey)}
        </p>
      )}
    </div>
  )
}

export default BottomBarPicker
