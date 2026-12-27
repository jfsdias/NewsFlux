import { IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo } from "react"

import MediaLabel from "./MediaLabel"
import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useDateLabels from "@/hooks/useDateLabels"
import useEntryCover from "@/hooks/useEntryCover"
import useExcerptLines from "@/hooks/useExcerptLines"
import useWindowClass from "@/hooks/useWindowClass"
import { articleCardSettingsState } from "@/store/settingsState"
import { getRowThumbnailSize } from "@/utils/list-views"

import "./ArticleRowCard.css"

/**
 * Column layout row (docs/design/list-views.md): a rounded card with an optional media label, a
 * bold full title, an excerpt when the card is wide enough, a meta line (favicon,
 * source | time) and a square thumbnail on the trailing side. No thumbnail, no placeholder: the
 * text takes the whole card.
 */
const ArticleRowCard = ({
  displayTitle,
  entry,
  feed,
  hideSource = false,
  previewContent,
  quickActions,
  copiesButton,
  metaBadge,
  sourceDescriptionId,
  sourceName,
}) => {
  const {
    coverDisplayMode,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  } = useStore(articleCardSettingsState)
  const { generateReadingTime } = useDateLabels()
  const { isCompact } = useWindowClass()
  const { cover, hasCandidates, onError, onLoad } = useEntryCover(entry)
  const showThumbnail = coverDisplayMode !== "none" && hasCandidates
  const thumbnailSize = getRowThumbnailSize(isCompact)
  // Beside a photo there is room for two lines.
  const excerptLines = useExcerptLines(entry, {
    hasImage: hasCandidates,
    lines: summaryLines,
    max: hasCandidates ? 2 : undefined,
  })

  return (
    <div
      style={{ "--row-thumb-size": `${thumbnailSize}px` }}
      className={classNames("row-card", {
        "row-card-no-image": !hasCandidates,
        "row-card-no-thumb": !showThumbnail,
      })}
    >
      <div className="row-card-text">
        <MediaLabel entry={entry} />
        <div className="list-card-headline">
          <h3 className="article-entry-title row-card-title">{displayTitle}</h3>
        </div>
        {excerptLines > 0 && previewContent && (
          <p
            className="row-card-excerpt"
            style={{ lineClamp: excerptLines, WebkitLineClamp: excerptLines }}
          >
            {previewContent}
          </p>
        )}
        <div className="row-card-meta">
          {metaBadge}
          {showFeedIcon && !hideSource && (
            <FeedSourceMark className="row-card-favicon" feed={feed} size={16} />
          )}
          <span className="row-card-source" hidden={hideSource} id={sourceDescriptionId}>
            {sourceName}
          </span>
          {!hideSource && <span aria-hidden="true" className="row-card-divider" />}
          <TimeLabel
            compact
            className="row-card-time"
            detailed={showDetailedRelativeTime}
            value={entry.published_at}
          />
          {showEstimatedReadingTime && (
            <span className="row-card-reading-time">
              · {generateReadingTime(entry.reading_time)}
            </span>
          )}
          {entry.starred && <IconStarFill aria-hidden="true" className="row-card-star" />}
          {copiesButton}
        </div>
      </div>
      {showThumbnail && (
        <div className="row-card-thumb">
          {cover && (
            <ResponsiveCover key={cover.src} picture={cover.picture}>
              <img
                alt=""
                decoding="async"
                height={cover.height || undefined}
                loading="lazy"
                sizes={cover.picture?.sizes ?? `${thumbnailSize}px`}
                src={cover.src}
                srcSet={cover.picture?.srcSet}
                width={cover.width || undefined}
                onError={onError}
                onLoad={onLoad}
              />
            </ResponsiveCover>
          )}
        </div>
      )}
      {quickActions}
    </div>
  )
}

export default memo(ArticleRowCard)
