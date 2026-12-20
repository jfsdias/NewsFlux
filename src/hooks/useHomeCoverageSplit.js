import { Button, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { createElement, useCallback } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { splitHomeCoverageEntry, unsplitHomeCoverageEntry } from "@/store/homeCoverageSplitState"
import {
  MARK_ALL_READ_UNDO_DURATION_MS,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "@/utils/mark-all-read-undo"

const getSplitNotificationId = (entryId) => `home-coverage-split-${entryId}`

/**
 * "Show separately" on a grouped Home story: the entry leaves its story group for the session (a
 * plain nanostores atom, never persisted, dropped when the Home snapshot refreshes), so every Home
 * section reprojects at once. The app's Undo toast follows — the same snackbar the row swipe and the
 * mutes use — and Undo puts the entry back into its group. No server write of any kind.
 */
const useHomeCoverageSplit = () => {
  const { polyglot } = useStore(polyglotState)
  return useCallback(
    (entryId) => {
      const id = String(entryId)
      splitHomeCoverageEntry(id)
      const undo = () => {
        unsplitHomeCoverageEntry(id)
        Notification.remove(getSplitNotificationId(id))
      }
      Notification.success({
        id: getSplitNotificationId(id),
        className: UNDO_SNACKBAR_CLASS_NAME,
        title: polyglot.t("home_page.coverage_shown_separately"),
        duration: MARK_ALL_READ_UNDO_DURATION_MS,
        btn: createElement(
          Button,
          { className: UNDO_BUTTON_CLASS_NAME, onClick: undo },
          polyglot.t("actions.undo"),
        ),
      })
    },
    [polyglot],
  )
}

export default useHomeCoverageSplit
