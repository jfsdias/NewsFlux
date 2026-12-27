import { IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo } from "react"

import MediaLabel from "./MediaLabel"
import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useCardTint from "@/hooks/useCardTint"
import useDateLabels from "@/hooks/useDateLabels"
import useEntryCover from "@/hooks/useEntryCover"
import useExcerptLines from "@/hooks/useExcerptLines"
import { articleGridCardSettingsState } from "@/store/settingsState"

import "./ArticleTileCard.css"

/**
 * Card layout tile (docs/design/list-views.md): a 16:10 image on top, then the text on a wash of
 * the image's own colour (the Catch up card tint, sampled once per story and cached). Without an
 * image the tile is a taller tinted text card with a larger title, never a grey placeholder.
 */
const ArticleTileCard = ({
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
  const { showCardSummary, showDetailedRelativeTime, showEstimatedReadingTime, showFeedIcon } =
    useStore(articleGridCardSettingsState)
  const { cover, hasCandidates, onError, onLoad } = useEntryCover(entry)
  const excerptLines = useExcerptLines(entry, {
    hasImage: hasCandidates,
    lines: showCardSummary ? 2 : 0,
    max: hasCandidates ? 2 : undefined,
  })
  const tint = useCardTint(entry)
  const { generateReadingTime } = useDateLabels()

  return (
    <div
      className={classNames("tile-card", { "tile-card-no-image": !hasCandidates })}
      data-tint-source={tint?.source}
      style={{ "--tile-tint": tint?.tint, "--tile-tint-light": tint?.lightTint }}
    >
      {hasCandidates && (
        <div className="tile-card-media">
          {cover && (
            <ResponsiveCover key={cover.src} picture={cover.picture}>
              <img
                alt=""
                decoding="async"
                height={cover.height || undefined}
                loading="lazy"
                sizes={cover.picture?.sizes}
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
      <div className="tile-card-body">
        <MediaLabel entry={entry} />
        <div className="list-card-headline">
          <h3 className="article-entry-title tile-card-title">{displayTitle}</h3>
        </div>
        {excerptLines > 0 && previewContent && (
          <p
            className="tile-card-excerpt"
            style={{ lineClamp: excerptLines, WebkitLineClamp: excerptLines }}
          >
            {previewContent}
          </p>
        )}
        <div className="tile-card-meta">
          {metaBadge}
          {showFeedIcon && !hideSource && (
            <FeedSourceMark className="tile-card-favicon" feed={feed} size={16} />
          )}
          <span className="tile-card-source" hidden={hideSource} id={sourceDescriptionId}>
            {sourceName}
          </span>
          {!hideSource && <span aria-hidden="true" className="row-card-divider" />}
          <TimeLabel
            compact
            className="tile-card-time"
            detailed={showDetailedRelativeTime}
            value={entry.published_at}
          />
          {showEstimatedReadingTime && (
            <span className="tile-card-reading-time">
              · {generateReadingTime(entry.reading_time)}
            </span>
          )}
          {entry.starred && <IconStarFill aria-hidden="true" className="row-card-star" />}
          {copiesButton}
        </div>
      </div>
      {quickActions}
    </div>
  )
}

export default memo(ArticleTileCard)
