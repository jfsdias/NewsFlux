import { useCallback } from "react"

import { contentState } from "@/store/contentState"
import { requestStoryKind } from "@/store/notNewsState"
import { getSelectedArticles } from "@/utils/article-selection"

/** Asks what the selected stories are; a choice ends the selection, as the other bulk actions do. */
const useSetSelectedKind = (selection) =>
  useCallback(() => {
    const entries = getSelectedArticles(selection.selectedIds, contentState.get().entries)
    if (entries.length > 0) {
      // The sheet is still closing then, and gives the focus to the first of them.
      requestStoryKind(entries, () => selection.exitSelectionMode({ restoreFocus: false }))
    }
  }, [selection])

export default useSetSelectedKind
