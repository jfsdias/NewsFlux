import { useStore } from "@nanostores/react"
import { useCallback } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { restoreOwnerMarks, setStoriesKind, snapshotOwnerMarks } from "@/store/ownerMarksState"
import { showOwnerMarkToast } from "@/utils/owner-mark-feedback"

/**
 * The reader's word on what some stories are (a kind, or null for news). It takes effect at once,
 * offers Undo, never marks anything read and never leaves the device.
 */
const useSetStoriesKind = () => {
  const { polyglot } = useStore(polyglotState)

  return useCallback(
    (entries, kind) => {
      const before = snapshotOwnerMarks()
      const { articleListUpdatedAt: loadedAt } = contentState.get()
      if (!setStoriesKind(entries, kind, { loadedAt })) {
        return
      }
      showOwnerMarkToast({
        message: polyglot.t(kind ? "owner_marks.marked_kind" : "owner_marks.marked_news", {
          kind: kind && polyglot.t(`not_news.badges.${kind}`),
          smart_count: entries.length,
        }),
        undo: () => restoreOwnerMarks(before),
        undoLabel: polyglot.t("actions.undo"),
      })
    },
    [polyglot],
  )
}

export default useSetStoriesKind
