import { IconTool } from "@arco-design/web-react/icon"
import { useId } from "react"

import HomeBalance from "./HomeBalance"
import HomeSheet from "./HomeSheet"

import useModalToggle from "@/hooks/useModalToggle"
import { SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"

/**
 * Single entry point for the Home tools (Essentials preferences and source recommendations). The
 * open state is transient component state owned by HomeEssentials; HomeBalance owns its persistent setting.
 */
export const HomeToolsTrigger = ({ open, polyglot, onToggle }) => (
  <button
    aria-expanded={open}
    aria-haspopup="dialog"
    aria-label={polyglot.t("home_page.tools")}
    className="home-tools-trigger"
    type="button"
    onClick={onToggle}
  >
    <IconTool aria-hidden="true" />
  </button>
)

/** The sheet keeps its content mounted after the first open so opt-in tool state survives closing. */
export const HomeToolsSheet = ({ children, open, polyglot, onClose }) => {
  const { setSettingsModalVisible, setSettingsTabsActiveTab } = useModalToggle()
  const bridgeHeadingId = useId()
  // Bridge to the implicit learning: open Settings straight on the Offline & Data tab, where
  // "Your reading" shows what the reading-signals service learned per source.
  const openYourReading = () => {
    setSettingsTabsActiveTab(SETTINGS_TAB_KEYS.OFFLINE_DATA)
    setSettingsModalVisible(true)
    onClose()
  }
  return (
    <HomeSheet title={polyglot.t("home_page.tools")} visible={open} onClose={onClose}>
      <HomeBalance polyglot={polyglot} />
      {children}
      <section aria-labelledby={bridgeHeadingId} className="home-tools-bridge">
        <h3 className="home-tools-bridge-heading" id={bridgeHeadingId}>
          {polyglot.t("home_page.tools_bridge_title")}
        </h3>
        <p>{polyglot.t("home_page.tools_bridge_note")}</p>
        <button className="home-tools-bridge-link" type="button" onClick={openYourReading}>
          {polyglot.t("home_page.tools_bridge_link")}
        </button>
      </section>
    </HomeSheet>
  )
}
