import { IconCloud } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"

import useWindowClass from "@/hooks/useWindowClass"
import { contentState } from "@/store/contentState"
import { offlineMarkShownState } from "@/store/offlineState"
import { desktopSidebarCollapsedState } from "@/store/sidebarState"
import { shouldShowOfflineMark } from "@/utils/offline-status"

import "./OfflineStatus.css"

/**
 * Renders the 26px offline cloud mark as an ordinary child of whichever bar currently owns it.
 *
 * @param {{ bar: string, className?: string }} props
 */
const OfflineMark = ({ bar, className }) => {
  const { windowClass } = useWindowClass()
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const offlineMarkShown = useStore(offlineMarkShownState)
  const sidebarCollapsed = useStore(desktopSidebarCollapsedState)

  if (
    !shouldShowOfflineMark({
      bar,
      hasActiveContent: Boolean(activeContent),
      offlineMarkShown,
      sidebarCollapsed,
      windowClass,
    })
  ) {
    return null
  }

  return (
    <span aria-hidden="true" className={classNames("offline-mark offline-status--mark", className)}>
      <IconCloud className="offline-status-icon" />
    </span>
  )
}

export default OfflineMark
