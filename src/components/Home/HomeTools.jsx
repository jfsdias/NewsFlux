import { IconTool } from "@arco-design/web-react/icon"

import HomeSheet from "./HomeSheet"

/**
 * Single entry point for the Home tools (Essentials preferences and source recommendations). The
 * open state is transient component state owned by HomeEssentials; nothing here is persisted.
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
export const HomeToolsSheet = ({ children, open, polyglot, onClose }) => (
  <HomeSheet title={polyglot.t("home_page.tools")} visible={open} onClose={onClose}>
    {children}
  </HomeSheet>
)
