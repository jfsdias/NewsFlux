import { useCallback } from "react"

import { contentState } from "@/store/contentState"
import { requestStoryKind } from "@/store/notNewsState"
import { getSelectedArticles } from "@/utils/article-selection"

/** Asks what the selected stories are; a choice ends the selection, as the other bulk actions do. */
const useSetSelectedKind = (selection) =>
  useCallback(() => {
    const entries = getSelectedArticles(selection.selectedIds, contentState.get().entries)
    if (entries.length > 0) {
      requestStoryKind(entries, () =>
        selection.exitSelectionMode({ restoreFocus: !contentState.get().activeContent }),
      )
    }
  }, [selection])

export default useSetSelectedKind
