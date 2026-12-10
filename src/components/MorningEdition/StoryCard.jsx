import classNames from "classnames"
import { useEffect, useRef, useState } from "react"

import ResponsiveCover from "@/components/Article/ResponsiveCover"
import FeedIcon from "@/components/ui/FeedIcon"
import useCardTint from "@/hooks/useCardTint"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { generateReadingTime, generateRelativeTime } from "@/utils/date"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { startLongPress } from "@/utils/long-press"

// Gestures are accelerators: the action bar is the contract.
export const SWIPE_DECIDE_PX = 96
export const HOLD_TO_SUMMARIZE_MS = 500
const TAP_TOLERANCE_PX = 10

/**
 * One story, landscape-first: the hero image beside the text when the window is wider than tall,
 * above it otherwise (CSS decides). The card colour comes from the image (useCardTint).
 *
 * Swipe left → onSkip, swipe right → onLater, tap → onOpen, hold ≥ 500 ms → onSummarize.
 */
const StoryCard = ({
  enterFrom,
  entry,
  onLater,
  onOpen,
  onSkip,
  onSummarize,
  polyglot,
  prefersReducedMotion,
}) => {
  const tint = useCardTint(entry)
  const [imageFailed, setImageFailed] = useState(false)
  const [dragX, setDragX] = useState(0)
  const pressRef = useRef(null)
  const holdRef = useRef(null)

  useEffect(
    () => () => {
      holdRef.current?.cancel()
    },
    [],
  )

  const hasImage = Boolean(entry.coverSource) && !imageFailed
  const title = getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))
  const feed = entry.feed ?? null
  const category = feed?.category ? formatCategoryDisplayName(feed.category) : ""
  const excerpt = typeof entry.previewText === "string" ? entry.previewText : ""
  const readingTime = Number(entry.reading_time) > 0 ? generateReadingTime(entry.reading_time) : ""

  const resetPress = () => {
    holdRef.current?.cancel()
    holdRef.current = null
    pressRef.current = null
    setDragX(0)
  }

  const handlePointerDown = (event) => {
    if (event.button !== 0 || event.target.closest("a, button")) {
      return
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    pressRef.current = { x: event.clientX, y: event.clientY, moved: false }
    holdRef.current = startLongPress({
      delayMs: HOLD_TO_SUMMARIZE_MS,
      tolerance: TAP_TOLERANCE_PX,
      x: event.clientX,
      y: event.clientY,
      onLongPress: () => {
        pressRef.current = null
        setDragX(0)
        onSummarize()
      },
    })
  }

  const handlePointerMove = (event) => {
    const press = pressRef.current
    if (!press) {
      return
    }
    holdRef.current?.move(event.clientX, event.clientY)
    const dx = event.clientX - press.x
    if (Math.abs(dx) > TAP_TOLERANCE_PX || Math.abs(event.clientY - press.y) > TAP_TOLERANCE_PX) {
      press.moved = true
    }
    if (!prefersReducedMotion) {
      setDragX(dx)
    }
  }

  const handlePointerUp = (event) => {
    const press = pressRef.current
    const fired = holdRef.current?.hasFired() ?? false
    resetPress()
    if (!press || fired) {
      return
    }
    const dx = event.clientX - press.x
    if (dx <= -SWIPE_DECIDE_PX) {
      onSkip()
    } else if (dx >= SWIPE_DECIDE_PX) {
      onLater()
    } else if (!press.moved) {
      onOpen()
    }
  }

  const style = {
    "--card-tint": tint.tint,
    "--card-on-tint": tint.onTint,
    "--card-accent": tint.accent,
    ...(dragX === 0
      ? {}
      : { transform: `translateX(${dragX}px) rotate(${dragX / 40}deg)`, transition: "none" }),
  }

  return (
    <article
      aria-labelledby={`morning-story-title-${entry.id}`}
      data-enter={prefersReducedMotion ? "fade" : enterFrom}
      data-entry-id={entry.id}
      data-testid="morning-story"
      data-tint-source={tint.source}
      style={style}
      className={classNames("morning-story", {
        "morning-story--text-only": !hasImage,
        "morning-story--dragging": dragX !== 0,
      })}
      onContextMenu={(event) => event.preventDefault()}
      onPointerCancel={resetPress}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {hasImage && (
        <div className="morning-story-media">
          <ResponsiveCover key={entry.coverSource} picture={entry.coverPicture}>
            <img
              alt=""
              decoding="async"
              draggable={false}
              height={entry.coverHeight || undefined}
              sizes={entry.coverPicture?.sizes}
              src={entry.coverSource}
              srcSet={entry.coverPicture?.srcSet}
              width={entry.coverWidth || undefined}
              onError={() => setImageFailed(true)}
            />
          </ResponsiveCover>
        </div>
      )}
      <div className="morning-story-body">
        {!hasImage && feed && (
          <span aria-hidden="true" className="morning-story-mark">
            <FeedIcon monogramFallback className="morning-story-mark-icon" feed={feed} />
          </span>
        )}
        <p className="morning-story-eyebrow">
          {feed?.title && <span className="morning-story-source">{feed.title}</span>}
          {feed?.title && entry.published_at && <span aria-hidden="true"> · </span>}
          {entry.published_at && (
            <time dateTime={entry.published_at}>
              {generateRelativeTime(entry.published_at)}
            </time>
          )}
        </p>
        <h2 className="morning-story-headline" id={`morning-story-title-${entry.id}`}>
          {title}
        </h2>
        {excerpt && <p className="morning-story-excerpt">{excerpt}</p>}
        {(readingTime || category) && (
          <p className="morning-story-meta">
            {readingTime && <span className="morning-story-reading-time">{readingTime}</span>}
            {category && <span className="morning-story-folder">{category}</span>}
          </p>
        )}
      </div>
    </article>
  )
}

export default StoryCard
