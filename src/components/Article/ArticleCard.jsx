import { IconClockCircle, IconImage, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo } from "react"

import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useDateLabels from "@/hooks/useDateLabels"
import useEntryCover from "@/hooks/useEntryCover"
import useExcerptLines from "@/hooks/useExcerptLines"
import useWindowClass from "@/hooks/useWindowClass"
import { articleCardSettingsState } from "@/store/settingsState"
import getArticleCardCoverGeometry from "@/utils/article-card-cover-geometry"

import "./ArticleCard.css"

const ArticleCardImage = ({
  coverDisplayMode,
  entry,
  fill = false,
  isWideImage,
  onError,
  onLoad,
}) => {
  const imageSize =
    isWideImage || fill ? { width: "100%", height: "100%" } : { width: "80px", height: "80px" }

  const imageStyle = /** @type {import("react").CSSProperties} */ ({
    width: imageSize.width,
    height: imageSize.height,
    // When set to banner mode, add maximum height limit and object-fit style
    ...(coverDisplayMode === "banner" &&
      !fill && {
        maxHeight: "183px",
        objectFit: "cover",
      }),
  })

  return (
    <div className={classNames("card-thumbnail", { "card-thumbnail-empty": !entry.coverSource })}>
      {/* Every candidate failed: a neutral box keeps the row's height (see the cover geometry). */}
      {!entry.coverSource && <IconImage aria-hidden="true" className="card-thumbnail-empty-icon" />}
      {entry.coverSource && (
        <ResponsiveCover key={entry.coverSource} picture={entry.coverPicture}>
          <img
            alt=""
            decoding="async"
            height={entry.coverHeight || undefined}
            loading="lazy"
            sizes={entry.coverPicture?.sizes}
            src={entry.coverSource}
            srcSet={entry.coverPicture?.srcSet}
            style={imageStyle}
            width={entry.coverWidth || undefined}
            onError={onError}
            onLoad={onLoad}
          />
        </ResponsiveCover>
      )}
    </div>
  )
}

const ArticleCard = ({
  compactRow = false,
  // Lets a caller (the editorial list) decide images itself instead of the column setting.
  coverDisplayMode: coverDisplayModeOverride,
  displayTitle,
  entry,
  feed,
  hideSource = false,
  metaBadge,
  previewContent,
  quickActions,
  copiesButton,
  sourceDescriptionId,
  sourceName,
}) => {
  const {
    coverDisplayMode: coverDisplayModeSetting,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  } = useStore(articleCardSettingsState)
  const coverDisplayMode = coverDisplayModeOverride ?? coverDisplayModeSetting
  const { generateReadingTime } = useDateLabels()
  const { isCompact } = useWindowClass()
  const { candidates, cover, hasCandidates, onError, onLoad } = useEntryCover(entry)
  const excerptLines = useExcerptLines(entry, { hasImage: hasCandidates, lines: summaryLines })
  const coverEntry = {
    ...entry,
    coverSource: cover?.src,
    coverWidth: cover?.width,
    coverHeight: cover?.height,
    coverPicture: cover?.picture,
  }
  // The frame (banner or thumbnail, and the banner's ratio) comes from the first candidate's
  // metadata and stays put when the image loads, falls back or fails: a virtualized row that
  // changes height on screen overlaps its neighbours for a frame.
  const { aspectRatio, isWideImage } = getArticleCardCoverGeometry(candidates, coverDisplayMode)
  const shouldRenderCover = coverDisplayMode !== "none" && hasCandidates

  if (isCompact || compactRow) {
    // One compact row on phones: source line, the full title and a 76px square thumbnail
    // on the right. The summary is intentionally omitted here.
    return (
      <div
        className={classNames("card-content", "card-content-compact", {
          "card-content-compact-no-thumb": !shouldRenderCover,
        })}
      >
        <div className="card-compact-meta">
          {showFeedIcon && !hideSource && (
            <FeedSourceMark className="feed-icon-compact" feed={feed} size={16} />
          )}
          <span className="card-source-title" hidden={hideSource} id={sourceDescriptionId}>
            {sourceName}
          </span>
          {metaBadge && <> {metaBadge}</>}
          {!hideSource && (
            <>
              {"\u00A0"}
              <span aria-hidden="true">·</span>{" "}
            </>
          )}
          {entry.starred && <IconStarFill aria-hidden="true" className="icon-starred" />}
          <TimeLabel
            compact
            className="card-time"
            detailed={showDetailedRelativeTime}
            value={entry.published_at}
          />{" "}
          {showEstimatedReadingTime && (
            <span className="card-compact-reading-time">
              <span aria-hidden="true">·</span> {generateReadingTime(entry.reading_time)}
            </span>
          )}
          {copiesButton}
        </div>
        {quickActions}
        <h3 className="article-entry-title card-title">{displayTitle}</h3>
        {shouldRenderCover && (
          <div className="card-compact-thumb">
            <ArticleCardImage
              fill
              coverDisplayMode={coverDisplayMode}
              entry={coverEntry}
              isWideImage={false}
              onError={onError}
              onLoad={onLoad}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="card-content">
      <div className="card-header">
        <div className="card-meta">
          <div className="card-source">
            {showFeedIcon && <FeedSourceMark className="feed-icon-mini" feed={feed} size={20} />}
            <div className="card-source-content">
              <span className="card-source-title" id={sourceDescriptionId}>
                {sourceName}
              </span>
              {entry.author && <span className="card-author">{entry.author}</span>}
            </div>
          </div>
          <div className="card-time-wrapper">
            <IconStarFill
              aria-hidden="true"
              className="icon-starred"
              style={{ opacity: entry.starred ? 1 : 0 }}
            />
            <TimeLabel
              className="card-time"
              detailed={showDetailedRelativeTime}
              value={entry.published_at}
            />
            {quickActions}
          </div>
        </div>

        <h3 className="article-entry-title card-title">{displayTitle}</h3>
      </div>

      {shouldRenderCover && isWideImage && (
        <div
          className="card-image-wide"
          style={{
            "--card-cover-aspect-ratio":
              coverDisplayMode === "banner" ? 16 / 9 : aspectRatio || 16 / 9,
          }}
        >
          <ArticleCardImage
            isWideImage
            coverDisplayMode={coverDisplayMode}
            entry={coverEntry}
            onError={onError}
            onLoad={onLoad}
          />
        </div>
      )}

      <div className="card-body">
        <div className="card-text">
          {showEstimatedReadingTime && (
            <div className="card-reading-time">
              <IconClockCircle aria-hidden="true" />
              <span>{generateReadingTime(entry.reading_time)}</span>
            </div>
          )}
          {excerptLines > 0 && (
            <p
              className="card-preview"
              style={{ lineClamp: excerptLines, WebkitLineClamp: excerptLines }}
            >
              {previewContent}
            </p>
          )}
        </div>
        {shouldRenderCover && !isWideImage && (
          <div className="card-image-mini">
            <ArticleCardImage
              coverDisplayMode={coverDisplayMode}
              entry={coverEntry}
              isWideImage={false}
              onError={onError}
              onLoad={onLoad}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default memo(ArticleCard)
