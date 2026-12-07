import { IconClockCircle, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useState } from "react"

import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useSourceOnlyRevision from "@/hooks/useSourceOnlyRevision"
import useWindowClass from "@/hooks/useWindowClass"
import { articleCardSettingsState } from "@/store/settingsState"
import { WIDE_IMAGE_RATIO } from "@/utils/constants"
import {
  generateCompactRelativeTime,
  generateReadingTime,
  generateRelativeTime,
} from "@/utils/date"
import EMPTY_PICTURE_SRC from "@/utils/responsive-cover-placeholder"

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

  const imageStyle = {
    width: imageSize.width,
    height: imageSize.height,
    // When set to banner mode, add maximum height limit and object-fit style
    ...(coverDisplayMode === "banner" &&
      !fill && {
        maxHeight: "183px",
        objectFit: "cover",
      }),
  }

  return (
    <div className="card-thumbnail">
      <ResponsiveCover picture={entry.coverPicture}>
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
    </div>
  )
}

const getInitialCoverState = (entry, coverDisplayMode) => {
  const width = Number(entry.coverWidth)
  const height = Number(entry.coverHeight)
  const hasDimensions = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
  const aspectRatio = hasDimensions ? width / height : null
  const isThumbnailSize = hasDimensions && Math.max(width, height) <= 250

  return {
    aspectRatio,
    coverDisplayMode,
    coverSource: entry.coverSource,
    hasError: false,
    isWideImage:
      coverDisplayMode === "banner" ||
      (coverDisplayMode === "auto" &&
        hasDimensions &&
        aspectRatio >= WIDE_IMAGE_RATIO &&
        !isThumbnailSize),
  }
}

const ArticleCard = ({
  compactRow = false,
  // Lets a caller (the editorial list) decide images itself instead of the column setting.
  coverDisplayMode: coverDisplayModeOverride,
  displayTitle,
  entry,
  feed,
  previewContent,
  quickActions,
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
  const { isCompact } = useWindowClass()
  const candidates = Array.isArray(entry.coverCardCandidates)
    ? entry.coverCardCandidates
    : entry.coverCandidates?.length
      ? entry.coverCandidates
      : entry.coverSource
        ? [{ src: entry.coverSource, width: entry.coverWidth, height: entry.coverHeight }]
        : []
  const sourceOnlyRevision = useSourceOnlyRevision(candidates)
  const candidateKey = JSON.stringify([entry.id, candidates, sourceOnlyRevision])
  const [failureState, setFailureState] = useState({ candidateKey, failedSources: [] })
  const failedSources = failureState.candidateKey === candidateKey ? failureState.failedSources : []
  const currentCover = candidates.find(({ src }) => !failedSources.includes(src))
  const coverEntry = {
    ...entry,
    coverSource: currentCover?.src,
    coverWidth: currentCover?.width,
    coverHeight: currentCover?.height,
    coverPicture: currentCover?.picture,
  }
  const [coverState, setCoverState] = useState(() =>
    getInitialCoverState(coverEntry, coverDisplayMode),
  )
  const shouldShowCover = coverDisplayMode !== "none" && Boolean(currentCover)
  const isCurrentCover =
    coverState.coverDisplayMode === coverDisplayMode &&
    coverState.coverSource === coverEntry.coverSource
  const currentCoverState = isCurrentCover
    ? coverState
    : getInitialCoverState(coverEntry, coverDisplayMode)
  const { aspectRatio, isWideImage } = currentCoverState
  const shouldRenderCover = shouldShowCover

  const handleCoverLoad = ({ currentTarget }) => {
    if (
      currentCover?.picture?.emptyFallback &&
      currentTarget.currentSrc.startsWith(EMPTY_PICTURE_SRC)
    ) {
      handleCoverError()
      return
    }
    const width = currentTarget.naturalWidth
    const height = currentTarget.naturalHeight
    const nextAspectRatio = width > 0 && height > 0 ? width / height : null
    const isThumbnailSize = Math.max(width, height) <= 250

    setCoverState({
      aspectRatio: nextAspectRatio,
      coverDisplayMode,
      coverSource: coverEntry.coverSource,
      hasError: false,
      isWideImage:
        coverDisplayMode === "banner" ||
        (coverDisplayMode === "auto" && nextAspectRatio >= WIDE_IMAGE_RATIO && !isThumbnailSize),
    })
  }

  const handleCoverError = () => {
    setFailureState((previous) => ({
      candidateKey,
      failedSources: [
        ...new Set([
          ...(previous.candidateKey === candidateKey ? previous.failedSources : []),
          currentCover.src,
        ]),
      ],
    }))
  }

  if (isCompact || compactRow) {
    // One compact row on phones: source line, up to three title lines and a 76px square thumbnail
    // on the right. The summary is intentionally omitted here.
    return (
      <div
        className={classNames("card-content", "card-content-compact", {
          "card-content-compact-no-thumb": !shouldRenderCover,
        })}
      >
        <div className="card-compact-meta">
          {showFeedIcon && <FeedSourceMark className="feed-icon-compact" feed={feed} size={16} />}
          <span className="card-source-title" id={sourceDescriptionId}>
            {sourceName}
          </span>
          <span aria-hidden="true">·</span>
          {entry.starred && <IconStarFill aria-hidden="true" className="icon-starred" />}
          <time className="card-time" dateTime={entry.published_at}>
            {showDetailedRelativeTime
              ? generateRelativeTime(entry.published_at, true)
              : generateCompactRelativeTime(entry.published_at)}
          </time>
          {showEstimatedReadingTime && (
            <span className="card-compact-reading-time">
              <span aria-hidden="true">·</span> {generateReadingTime(entry.reading_time)}
            </span>
          )}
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
              onError={handleCoverError}
              onLoad={handleCoverLoad}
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
            <time className="card-time" dateTime={entry.published_at}>
              {generateRelativeTime(entry.published_at, showDetailedRelativeTime)}
            </time>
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
            onError={handleCoverError}
            onLoad={handleCoverLoad}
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
          {summaryLines > 0 && (
            <p
              className="card-preview"
              style={{ lineClamp: summaryLines, WebkitLineClamp: summaryLines }}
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
              onError={handleCoverError}
              onLoad={handleCoverLoad}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default memo(ArticleCard)
