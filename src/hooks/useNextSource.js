import { useStore } from "@nanostores/react"
import { useNavigate } from "react-router"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { visibleCategoriesState, visibleFeedsState } from "@/store/dataState"
import { showCountsState } from "@/store/settingsState"
import { getNextUnreadSource, getSourcePath } from "@/utils/source-navigation"

/**
 * From a source or folder, the next one with unread stories in the order of Sources: what its button
 * says and what a tap does. Null anywhere else, and when nothing else is unread.
 *
 * @returns {{ id: string, label: string, path: string, onClick: () => void } | null}
 */
const useNextSource = () => {
  const { infoFrom, infoId } = useStore(contentState, { keys: ["infoFrom", "infoId"] })
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const showCounts = useStore(showCountsState)
  const { polyglot } = useStore(polyglotState)
  const navigate = useNavigate()

  if (!["feed", "category"].includes(infoFrom)) {
    return null
  }
  const next = getNextUnreadSource({ type: infoFrom, id: infoId }, categories, feeds)
  if (!next) {
    return null
  }
  const name = polyglot.t("article_list.next_source", { title: next.title })
  const count = polyglot.t("article_list.header_count_unread", {
    count: next.unreadCount,
    smart_count: next.unreadCount,
  })
  const path = getSourcePath(next)
  return {
    id: "next-source",
    label: showCounts ? `${name} · ${count}` : name,
    path,
    onClick: () => void navigate(path),
  }
}

export default useNextSource
