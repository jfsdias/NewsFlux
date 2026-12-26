import { IconClockCircle, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo } from "react"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useDateLabels from "@/hooks/useDateLabels"
import useExcerptLines from "@/hooks/useExcerptLines"
import { articleListItemSettingsState } from "@/store/settingsState"

import "./ArticleListItem.css"

const MAX_LIST_SUMMARY_LENGTH = 240

const getListSummary = (summary) =>
  summary.length > MAX_LIST_SUMMARY_LENGTH
    ? `${summary.slice(0, MAX_LIST_SUMMARY_LENGTH - 1).trimEnd()}…`
    : summary

const ArticleListItem = ({
  displayTitle,
  entry,
  feed,
  hideSource = false,
  metaBadge,
  previewContent,
  sourceDescriptionId,
  sourceName,
}) => {
  const { showDetailedRelativeTime, showEstimatedReadingTime, showFeedIcon, showListSummary } =
    useStore(articleListItemSettingsState)
  const { generateReadingTime } = useDateLabels()
  const listSummary = getListSummary(previewContent)
  // One line, shared with the headline.
  const excerptLines = useExcerptLines(entry, {
    hasImage: false,
    lines: showListSummary ? 1 : 0,
    max: 1,
  })

  return (
    <div
      className={classNames("list-entry-content", { "list-entry-content-no-source": hideSource })}
    >
      <div className="list-entry-source" hidden={hideSource}>
        {showFeedIcon && <FeedSourceMark className="list-entry-feed-icon" feed={feed} size={20} />}
        <span className="list-entry-source-title" id={sourceDescriptionId}>
          {sourceName}
        </span>
      </div>

      <div className="list-entry-story">
        <h3 className="article-entry-title list-entry-title">{displayTitle}</h3>
        {excerptLines > 0 && listSummary && (
          <span className="list-entry-summary">
            <span aria-hidden="true" className="list-entry-summary-separator">
              —
            </span>
            {listSummary}
          </span>
        )}
      </div>

      <div className="list-entry-meta">
        {metaBadge}
        {showEstimatedReadingTime && (
          <span className="list-entry-reading-time">
            <IconClockCircle aria-hidden="true" />
            <span>{generateReadingTime(entry.reading_time)}</span>
          </span>
        )}
        <IconStarFill
          aria-hidden="true"
          className="list-entry-star"
          style={{ opacity: entry.starred ? 1 : 0 }}
        />
        <TimeLabel
          className="list-entry-time"
          detailed={showDetailedRelativeTime}
          value={entry.published_at}
        />
      </div>
    </div>
  )
}

export default memo(ArticleListItem)
