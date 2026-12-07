import { Button } from "@arco-design/web-react"
import { IconMenuUnfold } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import useDesktopSidebar from "@/hooks/useDesktopSidebar"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import "./SidebarTrigger.css"

// Re-opens a collapsed desktop sidebar. Compact and medium widths reach Sources through their own
// navigation (tab bar, rail), so there is nothing to show below the desktop breakpoint.
export default function SidebarTrigger() {
  const { isBelowLarge } = useScreenWidth()
  const { polyglot } = useStore(polyglotState)
  const { expandDesktopSidebar, isDesktopSidebarCollapsed, reopenButtonRef } = useDesktopSidebar()

  if (isBelowLarge || !isDesktopSidebarCollapsed) {
    return null
  }

  const sidebarTriggerLabel = polyglot?.t("sidebar.expand")

  return (
    <div className="brand">
      <CustomTooltip mini content={sidebarTriggerLabel}>
        <Button
          ref={reopenButtonRef}
          aria-controls="desktop-sidebar-navigation"
          aria-expanded={false}
          aria-label={sidebarTriggerLabel}
          className="desktop-sidebar-reopen"
          icon={<IconMenuUnfold aria-hidden="true" />}
          shape="circle"
          size="small"
          type="secondary"
          onClick={expandDesktopSidebar}
        />
      </CustomTooltip>
    </div>
  )
}
