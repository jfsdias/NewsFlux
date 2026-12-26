import { useStore } from "@nanostores/react"
import classNames from "classnames"

import { showCountsState } from "@/store/settingsState"
import { formatNavigationBadge, RAIL_NAVIGATION_BADGE_MAX } from "@/utils/source-navigation"

import "./CountBadge.css"

// The unread pill used by the Sources page and the sidebar: the exact number up to `max`, then
// "<max>+", hidden at zero (unless `showZero`). `srLabel` carries the exact count for assistive technology;
// without it the badge is decorative because its row already names the count.
const CountBadge = ({
  className,
  count,
  max = RAIL_NAVIGATION_BADGE_MAX,
  showZero = false,
  srLabel,
}) => {
  if (!useStore(showCountsState)) {
    return null
  }
  const text = formatNavigationBadge(count, { max })
  const visibleText = text ?? (showZero && Number(count) === 0 ? "0" : null)
  if (visibleText === null) {
    return null
  }
  return (
    <>
      <span aria-hidden="true" className={classNames("count-badge", className)}>
        {visibleText}
      </span>
      {srLabel && <span className="visually-hidden">{srLabel}</span>}
    </>
  )
}

export default CountBadge
