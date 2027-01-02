import { IconCheck, IconEmpty } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import StateNotice from "@/components/ui/StateNotice"
import useDateLabels from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import useNextSource from "@/hooks/useNextSource"
import { contentState, setFilterString, setSearchStatus } from "@/store/contentState"
import { dataState, unreadTotalState } from "@/store/dataState"
import { updateSettings } from "@/store/settingsState"

const EMPTY_MESSAGE_KEYS = {
  "no-articles": "article_list.no_articles",
  "no-feeds": "article_list.no_feeds",
  "no-filter-results": "article_list.no_filter_results",
  "no-search-results": "article_list.no_search_results",
  "no-starred-articles": "article_list.no_starred_articles",
  "no-unread-articles": "article_list.no_unread_stories",
}

// What an empty list is for, or what to do next. A search or filter names its terms instead. "All
// caught up" is only said when it is known that no source has anything unread.
const getEmptyHintKey = (reason, source, canPullToRefresh, isAllRead) => {
  if (reason === "no-unread-articles" && !isAllRead) {
    return canPullToRefresh ? "article_list.no_unread_here_hint" : null
  }
  if (reason === "no-unread-articles") {
    return canPullToRefresh ? "article_list.no_unread_hint" : "article_list.no_unread_hint_short"
  }
  if (reason === "no-starred-articles") {
    return "article_list.no_starred_hint"
  }
  return reason === "no-articles" && source === "history" ? "article_list.no_history_hint" : null
}

const getEmptyStateSummary = ({ date, query, status }, polyglot, formatListDate) => {
  if (!query && !date) {
    return null
  }

  const summaryParts = []
  if (status === "unread") {
    summaryParts.push(polyglot.t("article_list.filter_status_unread"))
  } else if (status === "starred") {
    summaryParts.push(polyglot.t("article_list.filter_status_starred"))
  }
  if (query) {
    summaryParts.push(polyglot.t("search.active_query", { query }))
  }
  if (date) {
    summaryParts.push(formatListDate(date))
  }

  return summaryParts.join(" · ")
}

/** Why the list is empty and the way on: the next source with unread stories, then the actions. */
const EmptyListNotice = ({ canPullToRefresh, emptyState: { actions = [], filters, reason } }) => {
  const { polyglot } = useStore(polyglotState)
  const { infoFrom } = useStore(contentState, { keys: ["infoFrom"] })
  const { formatListDate } = useDateLabels()
  const { knownCounts } = useStore(dataState, { keys: ["knownCounts"] })
  const isAllRead = useStore(unreadTotalState) === 0 && Boolean(knownCounts.unreadInfo)
  const isDone = reason === "no-unread-articles"
  const nextSource = useNextSource()
  const next = isDone ? nextSource : null
  const hintKey = getEmptyHintKey(reason, infoFrom, canPullToRefresh, isAllRead)
  const summary = getEmptyStateSummary(filters, polyglot, formatListDate)

  // The empty state's actions, by id. "Search all stories" widens the search to every status and
  // keeps the query; "Clear search" ends it; the two "show…" ones change the saved filter, as
  // "Show all" always did.
  const buildAction = (id) => {
    switch (id) {
      case "show-all": {
        return {
          id,
          label: polyglot.t("article_list.show_all"),
          onClick: () => updateSettings({ showStatus: "all" }),
          quiet: next !== null,
        }
      }
      case "search-all": {
        return {
          id,
          label: polyglot.t("article_list.search_all_stories"),
          onClick: () => setSearchStatus("all"),
        }
      }
      case "clear-search": {
        return {
          id,
          label: polyglot.t("search.clear_search"),
          onClick: () => setFilterString(""),
        }
      }
      case "show-read-too": {
        return {
          id,
          label: polyglot.t("article_list.show_read_stories_too"),
          onClick: () => updateSettings({ showStatus: "all" }),
        }
      }
      default: {
        return null
      }
    }
  }
  /** @type {Array<{ id: string, label: string, onClick: () => void, quiet?: boolean }>} */
  const noticeActions = [...(next ? [next] : [])]
  for (const id of actions) {
    const action = buildAction(id)
    if (action) {
      noticeActions.push(action)
    }
  }

  return (
    <StateNotice
      actions={noticeActions}
      body={hintKey ? polyglot.t(hintKey) : undefined}
      className="article-list-state"
      icon={isDone ? <IconCheck /> : <IconEmpty />}
      role="status"
      title={polyglot.t(EMPTY_MESSAGE_KEYS[reason] ?? "article_list.no_articles")}
    >
      {summary && <p className="article-list-state-summary">{summary}</p>}
    </StateNotice>
  )
}

export default EmptyListNotice
