import { Button, Divider, Dropdown, Menu, Notification } from "@arco-design/web-react"
import {
  IconDownload,
  IconEye,
  IconEyeInvisible,
  IconMoreVertical,
  IconUpload,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import { exportOPML, importOPML } from "@/apis"
import useAppData from "@/hooks/useAppData"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import { settingsState, updateSettings } from "@/store/settingsState"
import { downloadFile, readFileAsText } from "@/utils/file"

const MenuItem = Menu.Item

const SIDEBAR_BUTTON_STYLE = { marginTop: "1em", marginBottom: "0.5em" }

const MoreOptionsDropdown = ({
  buttonClassName = "sidebar-section-action",
  buttonStyle = SIDEBAR_BUTTON_STYLE,
}) => {
  const { showHiddenFeeds } = useStore(settingsState, {
    keys: ["showHiddenFeeds"],
  })
  const { polyglot } = useStore(polyglotState)
  const [menuVisible, setMenuVisible] = useState(false)

  const { refreshFeedData } = useAppData()
  const refreshCounts = useRefreshCounts()

  const handleToggleFeedsVisibility = () => {
    updateSettings({ showHiddenFeeds: !showHiddenFeeds })
    void refreshCounts({ force: true })
  }

  const handleImportOPML = async (e) => {
    const file = e.target.files[0]
    if (!file) {
      return
    }

    try {
      const fileContent = await readFileAsText(file)
      const response = await importOPML(fileContent)

      if (response.status === 201) {
        Notification.success({
          title: polyglot.t("sidebar.import_opml_success"),
        })
        await refreshFeedData({ force: true }).catch((error) => {
          console.error("Failed to refresh data after OPML import:", error)
        })
      } else {
        Notification.error({
          title: polyglot.t("sidebar.import_opml_error"),
        })
      }
    } catch {
      Notification.error({
        title: polyglot.t("sidebar.import_opml_error"),
      })
    }
  }

  const handleExportOPML = async () => {
    try {
      const opmlContent = await exportOPML()
      if (await downloadFile(opmlContent, "feeds.opml", "text/xml")) {
        Notification.success({
          title: polyglot.t("sidebar.export_opml_success"),
        })
      }
    } catch {
      Notification.error({
        title: polyglot.t("sidebar.export_opml_error"),
      })
    }
  }

  return (
    <>
      <Dropdown
        popupVisible={menuVisible}
        position="br"
        trigger="click"
        droplist={
          <Menu className="mobile-action-menu">
            <MenuItem key="1" onClick={handleToggleFeedsVisibility}>
              {showHiddenFeeds ? (
                <IconEyeInvisible className="icon-right" />
              ) : (
                <IconEye className="icon-right" />
              )}
              {showHiddenFeeds
                ? polyglot.t("sidebar.hide_hidden_sources")
                : polyglot.t("sidebar.show_hidden_sources")}
            </MenuItem>
            <Divider style={{ margin: "4px 0" }} />
            <MenuItem key="2" onClick={() => document.querySelector("#opmlInput").click()}>
              <IconUpload className="icon-right" />
              {polyglot.t("sidebar.import_opml")}
            </MenuItem>
            <MenuItem key="3" onClick={handleExportOPML}>
              <IconDownload className="icon-right" />
              {polyglot.t("sidebar.export_opml")}
            </MenuItem>
          </Menu>
        }
        onVisibleChange={setMenuVisible}
      >
        <Button
          aria-expanded={menuVisible}
          aria-haspopup="menu"
          aria-label={polyglot.t("sidebar.more_options")}
          className={buttonClassName}
          icon={<IconMoreVertical aria-hidden="true" />}
          shape="circle"
          size="small"
          style={buttonStyle}
        />
      </Dropdown>
      <input
        accept=".opml,.xml"
        id="opmlInput"
        style={{ display: "none" }}
        type="file"
        onChange={handleImportOPML}
      />
    </>
  )
}

export default MoreOptionsDropdown
