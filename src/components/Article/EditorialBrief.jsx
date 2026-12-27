import { IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo } from "react"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import { articleCardSettingsState } from "@/store/settingsState"

// Editorial "brief": a dense, text-only row for items that were already read when laid out.
const EditorialBrief = ({
  displayTitle,
  entry,
  feed,
  hideSource = false,
  metaBadge,
  quickActions,
  copiesButton,
  sourceDescriptionId,
  sourceName,
}) => {
  const { showDetailedRelativeTime, showFeedIcon } = useStore(articleCardSettingsState)

  return (
    <div className="editorial-brief-content">
      <div className="editorial-brief-meta">
        {showFeedIcon && !hideSource && (
          <FeedSourceMark className="editorial-brief-icon" feed={feed} size={16} />
        )}
        <span className="editorial-brief-source" hidden={hideSource} id={sourceDescriptionId}>
          {sourceName}
        </span>
        {metaBadge}
        {!hideSource && <span aria-hidden="true">·</span>}
        {entry.starred && <IconStarFill aria-hidden="true" className="icon-starred" />}
        <TimeLabel
          compact
          className="editorial-brief-time"
          detailed={showDetailedRelativeTime}
          value={entry.published_at}
        />
        {copiesButton}
      </div>
      {quickActions}
      <h3 className="article-entry-title editorial-brief-title">{displayTitle}</h3>
    </div>
  )
}

export default memo(EditorialBrief)
