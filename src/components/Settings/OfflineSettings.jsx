import { Select } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { offlineState } from "@/store/offlineState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { generateRelativeTime } from "@/utils/date"
import { loadOfflineRuntime, syncOfflineCopy } from "@/utils/offline-reading"
import { OFFLINE_ARTICLE_LIMITS } from "@/utils/settings-options"

import "./OfflineSettings.css"

const isSupported = () =>
  "serviceWorker" in globalThis.navigator && Boolean(globalThis.indexedDB && globalThis.caches)

const formatMegabytes = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`

// What is saved now; refreshed whenever a sync ends or the copy appears or goes away.
const useOfflineSummary = (enabled) => {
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
  }, [available, enabled, syncing])

  return enabled ? summary : undefined
}

const handleLimitChange = (value) => {
  updateSettings({ offlineArticleLimit: value })
  void syncOfflineCopy()
}

const OfflineSettings = () => {
  const { polyglot } = useStore(polyglotState)
  const { offlineArticleLimit } = useStore(settingsState, { keys: ["offlineArticleLimit"] })
  const supported = isSupported()
  const summary = useOfflineSummary(supported && offlineArticleLimit > 0)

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
    </SettingSection>
  )
}

export default OfflineSettings
