import { IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo } from "react"

import MediaLabel from "./MediaLabel"
import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useCardTint from "@/hooks/useCardTint"
import useEntryCover from "@/hooks/useEntryCover"
import { articleGridCardSettingsState } from "@/store/settingsState"
import {
  generateCompactRelativeTime,
  generateReadingTime,
  generateRelativeTime,
} from "@/utils/date"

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
  previewContent,
  quickActions,
  metaBadge,
  sourceDescriptionId,
  sourceName,
}) => {
  const { showCardSummary, showDetailedRelativeTime, showEstimatedReadingTime, showFeedIcon } =
    useStore(articleGridCardSettingsState)
  const { cover, hasCandidates, onError, onLoad } = useEntryCover(entry)
  const tint = useCardTint(entry)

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
        {showCardSummary && previewContent && <p className="tile-card-excerpt">{previewContent}</p>}
        <div className="tile-card-meta">
          {metaBadge}
          {showFeedIcon && <FeedSourceMark className="tile-card-favicon" feed={feed} size={16} />}
          <span className="tile-card-source" id={sourceDescriptionId}>
            {sourceName}
          </span>
          <span aria-hidden="true" className="row-card-divider" />
          <time className="tile-card-time" dateTime={entry.published_at}>
            {showDetailedRelativeTime
              ? generateRelativeTime(entry.published_at, true)
              : generateCompactRelativeTime(entry.published_at)}
          </time>
          {showEstimatedReadingTime && (
            <span className="tile-card-reading-time">
              · {generateReadingTime(entry.reading_time)}
            </span>
          )}
          {entry.starred && <IconStarFill aria-hidden="true" className="row-card-star" />}
        </div>
      </div>
      {quickActions}
    </div>
  )
}

export default memo(ArticleTileCard)
