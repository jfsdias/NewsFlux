import { Button, Message, Select } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { useTimeLabels } from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { isNative } from "@/platform/runtime"
import { offlineState } from "@/store/offlineState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { isBrowserOffline, loadOfflineRuntime, syncOfflineCopy } from "@/utils/offline-reading"
import { OFFLINE_ARTICLE_LIMITS } from "@/utils/settings-options"

import "./OfflineSettings.css"

const isSupported = () =>
  (isNative || "serviceWorker" in globalThis.navigator) &&
  Boolean(globalThis.indexedDB && globalThis.caches)

const formatMegabytes = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`

// Follows the browser's online/offline events so the explicit sync action only appears while a
// sync can actually reach the server.
const useOnlineStatus = () => {
  const [online, setOnline] = useState(() => !isBrowserOffline())
  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    globalThis.addEventListener("online", handleOnline)
    globalThis.addEventListener("offline", handleOffline)
    return () => {
      globalThis.removeEventListener("online", handleOnline)
      globalThis.removeEventListener("offline", handleOffline)
    }
  }, [])
  return online
}

// What is saved now; refreshed whenever a sync ends, the copy appears or goes away, or the user
// asked for a sync (`refreshKey`).
const useOfflineSummary = (enabled, refreshKey = 0) => {
  const { available, syncing } = useStore(offlineState, { keys: ["available", "syncing"] })
  // `undefined` while loading, `null` when the saved articles cannot be read.
  const [summary, setSummary] = useState()

  useEffect(() => {
    if (!enabled || syncing) {
      return
    }
    let active = true
    void loadOfflineRuntime()
      .then((runtime) => runtime.getSummary())
      .then(
        (nextSummary) => active && setSummary(nextSummary),
        () => active && setSummary(null),
      )
    return () => {
      active = false
    }
  }, [available, enabled, refreshKey, syncing])

  return enabled ? summary : undefined
}

const handleLimitChange = (value) => {
  updateSettings({ offlineArticleLimit: value })
  void syncOfflineCopy()
}

const OfflineSettings = () => {
  const { polyglot } = useStore(polyglotState)
  const { offlineArticleLimit } = useStore(settingsState, { keys: ["offlineArticleLimit"] })
  const { syncing } = useStore(offlineState, { keys: ["syncing"] })
  const { generateRelativeTime } = useTimeLabels()
  const supported = isSupported()
  const online = useOnlineStatus()
  const [manualSync, setManualSync] = useState(false)
  const [summaryRefresh, setSummaryRefresh] = useState(0)
  const enabled = supported && offlineArticleLimit > 0
  const summary = useOfflineSummary(enabled, summaryRefresh)
  const syncBusy = syncing || manualSync

  // Explicit sync: the same runtime path the background refresh uses, with visible feedback that
  // says what the sync actually did.
  const handleSyncNow = async () => {
    if (syncBusy) {
      return
    }
    setManualSync(true)
    try {
      const status = await syncOfflineCopy()
      if (isBrowserOffline()) {
        Message.info(polyglot.t("settings.offline_sync_skipped_offline"))
      } else if (status === "synced") {
        Message.success(polyglot.t("settings.offline_sync_done"))
      } else if (status === "failed") {
        Message.error(polyglot.t("settings.offline_sync_failed"))
      } else {
        Message.info(polyglot.t("settings.offline_sync_skipped"))
      }
    } finally {
      setManualSync(false)
      setSummaryRefresh((count) => count + 1)
    }
  }

  let status = null
  if (!supported) {
    status = polyglot.t("settings.offline_status_unsupported")
  } else if (summary?.syncedAt && summary.entryCount > 0) {
    status = [
      polyglot.t("settings.offline_status_saved", {
        smart_count: summary.entryCount,
        size: formatMegabytes(summary.imageBytes),
        time: generateRelativeTime(new Date(summary.syncedAt).toISOString(), false),
      }),
      polyglot.t(
        summary.persisted
          ? "settings.offline_storage_persistent"
          : "settings.offline_storage_best_effort",
      ),
    ].join(" ")
  } else if (summary === null) {
    status = polyglot.t("settings.offline_status_error")
  } else if (summary) {
    status = polyglot.t("settings.offline_status_empty")
  } else if (offlineArticleLimit > 0) {
    status = polyglot.t("settings.offline_status_loading")
  }

  return (
    <SettingSection
      title={polyglot.t("settings.section_offline")}
      footer={
        status && (
          <p className="offline-settings-status" role="status">
            {status}
          </p>
        )
      }
    >
      <SettingItem
        description={polyglot.t("settings.offline_articles_description")}
        title={polyglot.t("settings.offline_articles_label")}
      >
        <Select
          className="input-select"
          disabled={!supported}
          value={offlineArticleLimit}
          onChange={handleLimitChange}
        >
          {OFFLINE_ARTICLE_LIMITS.map((limit) => (
            <Select.Option key={limit} value={limit}>
              {limit === 0
                ? polyglot.t("settings.offline_articles_option_off")
                : polyglot.t("settings.offline_articles_option_count", { smart_count: limit })}
            </Select.Option>
          ))}
        </Select>
      </SettingItem>
      {enabled && online && (
        <SettingItem
          description={polyglot.t("settings.offline_sync_description")}
          title={polyglot.t("settings.offline_sync_label")}
        >
          <Button
            aria-busy={syncBusy}
            className="offline-sync-button"
            disabled={syncBusy}
            loading={syncBusy}
            type="primary"
            onClick={handleSyncNow}
          >
            {polyglot.t("settings.offline_sync_now")}
          </Button>
        </SettingItem>
      )}
    </SettingSection>
  )
}

export default OfflineSettings
