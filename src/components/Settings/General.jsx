import { Button, Message, Modal, Switch } from "@arco-design/web-react"
import {
  IconDownload,
  IconInfoCircleFill,
  IconPoweroff,
  IconUpload,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useRef, useState } from "react"
import { useNavigate } from "react-router"

import Notifications from "./Notifications"
import PhoneSettings from "./PhoneSettings"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"
import TroubleRecord from "./TroubleRecord"

import SharedChoicesWarning from "@/components/ui/SharedChoicesWarning"
import { polyglotState } from "@/hooks/useLanguage"
import { closeSettings } from "@/hooks/useModalToggle"
import { isNative } from "@/platform/runtime"
import { ensureCurrentHomePage } from "@/store/homePageState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { confirmDialogProps, destructiveConfirmButtonProps } from "@/utils/confirm-dialog"
import { downloadFile, readFileAsText } from "@/utils/file"
import { confirmLogout } from "@/utils/logout"
import {
  applySettingsBackup,
  buildSettingsBackup,
  formatSettingsBackupFilename,
  MAX_SETTINGS_BACKUP_FILE_SIZE,
  parseSettingsBackup,
  SETTINGS_IMPORT_ERROR_CODES,
} from "@/utils/settings-transfer"

const General = () => {
  const navigate = useNavigate()
  const { checkForUpdates } = useStore(settingsState, {
    keys: ["checkForUpdates"],
  })
  const { polyglot } = useStore(polyglotState)
  const importInputRef = useRef(/** @type {HTMLInputElement | null} */ (null))
  const [isImportingSettings, setIsImportingSettings] = useState(false)

  const handleSettingsExport = async () => {
    try {
      const isSaved = await downloadFile(
        buildSettingsBackup(),
        formatSettingsBackupFilename(),
        "application/json;charset=utf-8",
      )
      if (isSaved) {
        Message.success(polyglot.t("settings.settings_export_success"))
      }
    } catch {
      Message.error(polyglot.t("settings.settings_export_error"))
    }
  }

  const applyImportedSettings = (snapshot) => {
    try {
      applySettingsBackup(snapshot)
      ensureCurrentHomePage()
      Message.success(polyglot.t("settings.settings_import_success"))
      globalThis.setTimeout(() => globalThis.location.reload(), 600)
    } catch (error) {
      Message.error(getSettingsImportErrorMessage(error))
      return Promise.reject(error)
    }
  }

  const getSettingsImportErrorMessage = (error) => {
    if (error?.code === SETTINGS_IMPORT_ERROR_CODES.UNSUPPORTED_VERSION) {
      return polyglot.t("settings.settings_import_unsupported_version")
    }

    if (error?.code === SETTINGS_IMPORT_ERROR_CODES.HIGHLIGHTS_FULL) {
      return polyglot.t("highlights.full")
    }

    if (error?.code === SETTINGS_IMPORT_ERROR_CODES.INVALID_FILE) {
      return polyglot.t("settings.settings_import_invalid_file")
    }

    return polyglot.t("settings.settings_import_error")
  }

  const handleSettingsImport = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""

    if (!file) {
      return
    }

    if (file.size > MAX_SETTINGS_BACKUP_FILE_SIZE) {
      Message.error(polyglot.t("settings.settings_import_file_too_large"))
      return
    }

    setIsImportingSettings(true)

    try {
      const importedSnapshot = parseSettingsBackup(await readFileAsText(file))

      Modal.confirm({
        ...confirmDialogProps,
        cancelText: polyglot.t("search.cancel"),
        content: (
          <>
            <p>{polyglot.t("settings.settings_import_description")}</p>
            <SharedChoicesWarning phrase="choices.import_also" />
          </>
        ),
        icon: <IconInfoCircleFill aria-hidden="true" />,
        okButtonProps: { ...destructiveConfirmButtonProps, status: "danger" },
        okText: polyglot.t("settings.import_settings"),
        title: polyglot.t("settings.settings_import_confirm"),
        onOk: () => applyImportedSettings(importedSnapshot),
      })
    } catch (error) {
      Message.error(getSettingsImportErrorMessage(error))
    } finally {
      setIsImportingSettings(false)
    }
  }

  return (
    <>
      {isNative ? <PhoneSettings /> : <Notifications />}

      <SettingSection title={polyglot.t("settings.section_data_maintenance")}>
        <SettingItem
          description={polyglot.t("settings.check_for_updates_description")}
          title={polyglot.t("settings.check_for_updates_label")}
        >
          <Switch
            checked={checkForUpdates}
            onChange={(value) => updateSettings({ checkForUpdates: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.settings_transfer_description")}
          title={polyglot.t("settings.settings_transfer_label")}
        >
          <div className="setting-actions">
            <Button
              icon={<IconUpload aria-hidden="true" />}
              loading={isImportingSettings}
              onClick={() => importInputRef.current?.click()}
            >
              {polyglot.t("settings.import_settings")}
            </Button>
            <Button icon={<IconDownload aria-hidden="true" />} onClick={handleSettingsExport}>
              {polyglot.t("settings.export_settings")}
            </Button>
            <input
              ref={importInputRef}
              accept=".json,application/json"
              aria-hidden="true"
              style={{ display: "none" }}
              tabIndex={-1}
              type="file"
              onChange={handleSettingsImport}
            />
          </div>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.logout_description")}
          title={polyglot.t("sidebar.logout")}
        >
          <div className="setting-actions">
            <Button
              icon={<IconPoweroff aria-hidden="true" />}
              status="danger"
              onClick={() => confirmLogout({ navigate, onBeforeNavigate: closeSettings, polyglot })}
            >
              {polyglot.t("sidebar.logout")}
            </Button>
          </div>
        </SettingItem>
      </SettingSection>
      {isNative && <TroubleRecord polyglot={polyglot} />}
    </>
  )
}

export default General
