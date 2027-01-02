import { Message, Modal, Notification } from "@arco-design/web-react"
import { IconInfoCircleFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import SettingSection from "./SettingSection"

import { fetchReadingAffinity } from "@/apis/reading-signals"
import SharedChoicesWarning from "@/components/ui/SharedChoicesWarning"
import { polyglotState } from "@/hooks/useLanguage"
import { choicesSyncState, eraseChoicesOnServer } from "@/store/choicesSyncState"
import { resetSettings } from "@/store/contentBrowsingDirectionState"
import { catalogFeedsByIdState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { offlineState } from "@/store/offlineState"
import { clearReadingContinuity } from "@/store/readingContinuityState"
import { learnFromReadingState, resetReadingSignals } from "@/store/readingSignalsState"
import { setSharedPlaces } from "@/store/sharedPlacesState"
import { confirmDialogProps, destructiveConfirmButtonProps } from "@/utils/confirm-dialog"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { getHomeIdentityKey } from "@/utils/home-page"
import { clearOfflineData } from "@/utils/offline-reading"
import { buildAffinityRows } from "@/utils/reading-affinity"

import "./DataSettings.css"

// How many sources the learning service holds data for. `count` is null while unknown (off,
// loading or failed): the reset stays available unless the count is known to be zero, so the
// action never disables itself under a tap while the count loads.
const useLearningSourceCount = (enabled, polyglot) => {
  const feedsById = useStore(catalogFeedsByIdState)
  const [{ payload, status }, setState] = useState({ payload: null, status: "idle" })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) {
      return
    }
    const controller = new AbortController()
    const load = async () => {
      setState({ payload: null, status: "loading" })
      try {
        const data = await fetchReadingAffinity({ signal: controller.signal })
        if (!controller.signal.aborted) {
          setState({ payload: data, status: "ready" })
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ payload: null, status: "error" })
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [enabled, attempt])

  const count = useMemo(
    () => (status === "ready" ? buildAffinityRows(payload, feedsById, polyglot).length : null),
    [feedsById, payload, polyglot, status],
  )
  const refresh = useCallback(() => setAttempt((value) => value + 1), [])

  return { count, refresh, status: enabled ? status : "off" }
}

const SEEN_RATIO = 0.9

// True once `ref`'s element has scrolled into view, whole: a strip of it under the fading edge of the
// panel is not seen. The learning count is read from the service only then, so opening Reading never
// requests it while the Data group is out of sight.
const useHasBeenVisible = (ref) => {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio >= SEEN_RATIO) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { threshold: SEEN_RATIO },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])

  return visible
}

const DataAction = ({ disabled = false, label, ref, value, onClick }) => (
  <button ref={ref} className="data-action" disabled={disabled} type="button" onClick={onClick}>
    <span className="data-action-label">{label}</span>
    {value && <span className="data-action-value">{value}</span>}
  </button>
)

// Destructive actions live together at the end of Reading. Each one keeps its own confirmation.
const DataSettings = () => {
  const { polyglot } = useStore(polyglotState)
  const identity = useStore(homeIdentityState)
  const learning = useStore(learnFromReadingState)
  const learningActionRef = useRef(null)
  const learningActionSeen = useHasBeenVisible(learningActionRef)
  const sources = useLearningSourceCount(learning && learningActionSeen, polyglot)
  const identityKey = getHomeIdentityKey(identity)
  const { isOn: isSharingChoices } = useStore(choicesSyncState)
  const { available: hasOfflineArticles } = useStore(offlineState, { keys: ["available"] })

  const handleClearPositions = () => {
    if (!identityKey) {
      return
    }
    Modal.confirm({
      ...confirmDialogProps,
      title: polyglot.t("settings.clear_positions_title"),
      content: (
        <>
          <p>{polyglot.t("settings.clear_positions_content")}</p>
          <SharedChoicesWarning phrase="choices.positions_also" />
        </>
      ),
      okText: polyglot.t("settings.clear_positions_confirm"),
      cancelText: polyglot.t("search.cancel"),
      onOk: async () => {
        const account = await continuityFingerprint(identityKey)
        if (account) {
          clearReadingContinuity(account)
        }
        if (choicesSyncState.get().isOn) {
          setSharedPlaces(identityKey, [])
        }
      },
    })
  }

  const handleRemoveOfflineArticles = () => {
    Modal.confirm({
      ...confirmDialogProps,
      title: polyglot.t("settings.offline_remove_title"),
      content: <p>{polyglot.t("settings.offline_remove_content")}</p>,
      okText: polyglot.t("settings.offline_remove_confirm"),
      okButtonProps: destructiveConfirmButtonProps,
      cancelText: polyglot.t("search.cancel"),
      onOk: () => clearOfflineData(),
    })
  }

  const handleResetLearning = () => {
    Modal.confirm({
      ...confirmDialogProps,
      title: polyglot.t("settings.learn_from_reading_reset_title"),
      content: <p>{polyglot.t("settings.learn_from_reading_reset_content")}</p>,
      okText: polyglot.t("settings.learn_from_reading_reset_confirm"),
      okButtonProps: destructiveConfirmButtonProps,
      cancelText: polyglot.t("search.cancel"),
      onOk: async () => {
        try {
          await resetReadingSignals()
          Message.success(polyglot.t("settings.learn_from_reading_reset_done"))
          sources.refresh()
        } catch {
          Message.error(polyglot.t("settings.learn_from_reading_reset_error"))
        }
      },
    })
  }

  const handleEraseChoices = () => {
    Modal.confirm({
      ...confirmDialogProps,
      title: polyglot.t("choices.erase_title"),
      content: <p>{polyglot.t("choices.erase_content")}</p>,
      okText: polyglot.t("choices.erase_confirm"),
      okButtonProps: destructiveConfirmButtonProps,
      cancelText: polyglot.t("search.cancel"),
      onOk: async () => {
        try {
          await eraseChoicesOnServer()
          Message.success(polyglot.t("choices.erase_done"))
        } catch {
          Message.error(polyglot.t("choices.erase_error"))
        }
      },
    })
  }

  const handleResetSettings = () => {
    Modal.confirm({
      ...confirmDialogProps,
      cancelText: polyglot.t("search.cancel"),
      content: (
        <>
          <p>{polyglot.t("sidebar.settings_reset_description")}</p>
          <SharedChoicesWarning phrase="choices.reset_also" />
        </>
      ),
      icon: <IconInfoCircleFill />,
      okButtonProps: { ...destructiveConfirmButtonProps, status: "danger" },
      okText: polyglot.t("sidebar.reset_settings"),
      title: polyglot.t("sidebar.settings_reset_confirm"),
      onOk: () => {
        const { conflicts } = resetSettings()
        if (conflicts.length > 0) {
          Notification.error({
            title: polyglot.t("settings.content_browsing_direction_conflict_title"),
            content: polyglot.t("settings.settings_reset_hotkey_conflict_description", {
              keys: conflicts.join(", "),
            }),
          })
        }
      },
    })
  }

  let learningValue = null
  if (!learning) {
    learningValue = polyglot.t("settings.learn_from_reading_off")
  } else if (sources.status === "ready") {
    learningValue =
      sources.count === 0
        ? polyglot.t("settings.learn_from_reading_no_data")
        : polyglot.t("settings.learn_from_reading_sources", { smart_count: sources.count })
  }
  const learningDisabled = !learning || sources.count === 0

  return (
    <SettingSection
      footer={<p className="data-actions-note">{polyglot.t("settings.data_actions_note")}</p>}
      title={polyglot.t("settings.section_data")}
    >
      <DataAction
        disabled={!identityKey}
        label={polyglot.t("settings.clear_positions_label")}
        onClick={handleClearPositions}
      />
      <DataAction
        disabled={!hasOfflineArticles}
        label={polyglot.t("settings.offline_remove_label")}
        onClick={handleRemoveOfflineArticles}
      />
      <DataAction
        ref={learningActionRef}
        disabled={learningDisabled}
        label={polyglot.t("settings.learn_from_reading_reset_label")}
        value={learningValue}
        onClick={handleResetLearning}
      />
      {/* Open while sharing is off too: the server may still hold a copy. */}
      <DataAction
        label={polyglot.t("choices.erase_label")}
        value={isSharingChoices ? undefined : polyglot.t("choices.off")}
        onClick={handleEraseChoices}
      />
      <DataAction label={polyglot.t("sidebar.reset_settings")} onClick={handleResetSettings} />
    </SettingSection>
  )
}

export default DataSettings
