import { useStore } from "@nanostores/react"
import { useCallback } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { splitHomeCoverageEntry, unsplitHomeCoverageEntry } from "@/store/homeCoverageSplitState"
import { MARK_ALL_READ_UNDO_DURATION_MS } from "@/utils/mark-all-read-undo"
import { showUndoNotice } from "@/utils/undo-notice"

const getSplitNotificationId = (entryId) => `home-coverage-split-${entryId}`

/**
 * "Show separately" on a grouped Home story: the entry leaves its story group for the session (a
 * plain nanostores atom, never persisted, dropped when the Home snapshot refreshes), so every Home
 * section reprojects at once. The app's Undo offer follows in the Home header's own chrome — the
 * snackbar only when no slot is mounted — and Undo puts the entry back into its group. No server
 * write of any kind.
 */
const useHomeCoverageSplit = () => {
  const { polyglot } = useStore(polyglotState)
  return useCallback(
    (entryId) => {
      const id = String(entryId)
      splitHomeCoverageEntry(id)
      showUndoNotice({
        id: getSplitNotificationId(id),
        message: polyglot.t("home_page.coverage_shown_separately"),
        duration: MARK_ALL_READ_UNDO_DURATION_MS,
        undoLabel: polyglot.t("actions.undo"),
        onUndo: () => unsplitHomeCoverageEntry(id),
      })
    },
    [polyglot],
  )
}

export default useHomeCoverageSplit
