import { IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo } from "react"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { articleCardSettingsState } from "@/store/settingsState"
import { generateCompactRelativeTime, generateRelativeTime } from "@/utils/date"

// Editorial "brief": a dense, text-only row for items that were already read when laid out.
const EditorialBrief = ({
  displayTitle,
  entry,
  feed,
  metaBadge,
  quickActions,
  sourceDescriptionId,
  sourceName,
}) => {
  const { showDetailedRelativeTime, showFeedIcon } = useStore(articleCardSettingsState)

  return (
    <div className="editorial-brief-content">
      <div className="editorial-brief-meta">
        {showFeedIcon && <FeedSourceMark className="editorial-brief-icon" feed={feed} size={16} />}
        <span className="editorial-brief-source" id={sourceDescriptionId}>
          {sourceName}
        </span>
        {metaBadge}
        <span aria-hidden="true">·</span>
        {entry.starred && <IconStarFill aria-hidden="true" className="icon-starred" />}
        <time className="editorial-brief-time" dateTime={entry.published_at}>
          {showDetailedRelativeTime
            ? generateRelativeTime(entry.published_at, true)
            : generateCompactRelativeTime(entry.published_at)}
        </time>
      </div>
      {quickActions}
      <h3 className="article-entry-title editorial-brief-title">{displayTitle}</h3>
    </div>
  )
}

export default memo(EditorialBrief)
