import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback, useRef } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { canShareLinks, shareLink } from "@/platform/bridge"
import { contentState } from "@/store/contentState"
import { getSelectedArticles } from "@/utils/article-selection"
import { copyTextToClipboard } from "@/utils/reader-action-bar"
import buildShareContent from "@/utils/share-articles"

/**
 * Hands the selected stories to another app through the system share sheet, or to the clipboard
 * where there is none. NewsFlux sends and keeps nothing. The selection stays, so the same stories
 * can be marked as read next.
 */
const useShareSelected = (selection) => {
  const { polyglot } = useStore(polyglotState)
  const openRef = useRef(false)
  const { getCurrentScopeKey, isSelectionMode, scopeKey, selectedIds } = selection

  return useCallback(async () => {
    if (openRef.current || !isSelectionMode || scopeKey !== getCurrentScopeKey()) {
      return
    }
    const articles = getSelectedArticles(selectedIds, contentState.get().entries)
    const content = buildShareContent(
      articles,
      polyglot.t("article_list.header_count_stories", { smart_count: articles.length }),
    )
    if (!content) {
      return
    }

    openRef.current = true
    try {
      if (canShareLinks()) {
        await shareLink(content)
        return
      }
    } catch (error) {
      // The sheet did not open: the links still leave through the clipboard.
      console.error("Error sharing articles:", error)
    } finally {
      openRef.current = false
    }
    if (await copyTextToClipboard(content.text ?? content.url ?? "")) {
      Message.success(polyglot.t("article_selection.links_copied"))
    } else {
      Message.error(polyglot.t("actions.copy_failed"))
    }
  }, [getCurrentScopeKey, isSelectionMode, polyglot, scopeKey, selectedIds])
}

export default useShareSelected
