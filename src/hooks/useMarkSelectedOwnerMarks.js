import { useStore } from "@nanostores/react"
import { useCallback, useRef, useState } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import {
  OWNER_MARK_CLICKBAIT,
  restoreOwnerMarks,
  setOwnerMark,
  snapshotOwnerMarks,
} from "@/store/ownerMarksState"
import { getEligibleArticleSelectionIds } from "@/utils/article-selection"
import { showOwnerMarkToast } from "@/utils/owner-mark-feedback"

/**
 * Bulk owner marks from the multi-select bar: the action applies to every selected entry and
 * exits selection mode, like the other bulk actions. Marking never touches the read status and
 * never sends anything to the server; Undo (toast, ~4 s) restores each entry's previous mark.
 */
const useMarkSelectedOwnerMarks = (selection) => {
  const { polyglot } = useStore(polyglotState)
  const [isBusy, setIsBusy] = useState(false)
  const busyRef = useRef(false)

  const applySelectedMarks = useCallback(
    (mark) => {
      if (busyRef.current) {
        return { status: "busy" }
      }
      const content = contentState.get()
      const scopeKey = selection.getCurrentScopeKey()
      if (!selection.isSelectionMode || content.activeContent || selection.scopeKey !== scopeKey) {
        return { status: "stale" }
      }
      const eligibleIds = getEligibleArticleSelectionIds(content.entries)
      const targets = [...selection.selectedIds]
        .filter((entryId) => eligibleIds.has(entryId))
        .map((entryId) => {
          const entry = content.entries.find((item) => item.id === entryId)
          return { id: entryId, feedId: entry?.feed?.id ?? entry?.feed_id ?? null }
        })
      if (targets.length === 0) {
        return { status: "empty" }
      }

      busyRef.current = true
      setIsBusy(true)
      selection.setSelectionLocked(true)
      try {
        // One snapshot of the whole map before the batch: Undo restores it wholesale, so even
        // records the cap evicted mid-batch come back.
        const before = snapshotOwnerMarks()
        let changed = false
        for (const { id, feedId } of targets) {
          changed = setOwnerMark(id, mark, feedId) || changed
        }
        if (!changed) {
          selection.exitSelectionMode({ restoreFocus: !contentState.get().activeContent })
          return { status: "noop" }
        }
        showOwnerMarkToast({
          polyglot,
          titleKey:
            mark === OWNER_MARK_CLICKBAIT
              ? "owner_marks.marked_clickbait"
              : "owner_marks.marked_not_clickbait",
          smartCount: targets.length,
          undo: () => restoreOwnerMarks(before),
        })
        selection.exitSelectionMode({ restoreFocus: !contentState.get().activeContent })
        return { status: "success", count: targets.length }
      } finally {
        busyRef.current = false
        selection.setSelectionLocked(false)
        setIsBusy(false)
      }
    },
    [polyglot, selection],
  )

  return { isBusy, applySelectedMarks }
}

export default useMarkSelectedOwnerMarks
