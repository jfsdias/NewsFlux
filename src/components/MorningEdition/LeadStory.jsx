import { IconThunderbolt } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useState } from "react"

import { StarToggle, StoryEyebrow, StoryLink } from "./StoryParts"

import ResponsiveCover from "@/components/Article/ResponsiveCover"
import FeedIcon from "@/components/ui/FeedIcon"
import useCardTint from "@/hooks/useCardTint"
import useDateLabels from "@/hooks/useDateLabels"
import useStoryHold from "@/hooks/useStoryHold"
import { authState } from "@/store/authState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import getEntryDisplayTitle from "@/utils/entry-display-title"

const tintStyle = (tint) => ({
  "--card-tint": tint?.tint,
  "--card-on-tint": tint?.onTint,
  "--card-accent": tint?.accent,
})

/**
 * A page's lead: the hero image beside the text (above it in portrait), the card tinted from the
 * image (useCardTint), the source and age, the serif headline, a short excerpt, the read time and
 * the Later star. Tap opens the story; a hold opens its summary. With `isSizing` it is only there
 * to be measured (MagazineMeasure): the same boxes, no picture and no tint.
 */
const LeadStory = ({
  entry,
  isOpen,
  isRead,
  isSizing = false,
  onOpen,
  onSummarize,
  onToggleStar,
  polyglot,
}) => {
  const tint = useCardTint(isSizing ? null : entry)
  const { generateReadingTime } = useDateLabels()
  const [imageFailed, setImageFailed] = useState(false)
  // The card's hold follows the reader's rule: it exists while the server can write, and always in
  // the phone app, whose sheet says what is missing; otherwise a held finger does nothing.
  const hold = useStoryHold(() => onSummarize(entry), {
    enabled: isAiSummariesTabAvailable(useStore(authState)),
  })
  const hasImage = Boolean(entry.coverSource) && !imageFailed
  const title = getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))
  const excerpt = typeof entry.previewText === "string" ? entry.previewText : ""
  const readingTime = Number(entry.reading_time) > 0 ? generateReadingTime(entry.reading_time) : ""

  return (
    <article
      aria-labelledby={`mag-title-${entry.id}`}
      data-entry-id={entry.id}
      data-read={isRead || undefined}
      data-testid="magazine-lead"
      data-tint-source={tint?.source}
      style={tintStyle(tint)}
      className={classNames("mag-story mag-lead", {
        "mag-lead--text-only": !hasImage,
        "mag-story--open": isOpen,
        "mag-story--read": isRead,
      })}
      {...hold}
    >
      {hasImage && (
        <div className="mag-lead-media">
          {!isSizing && (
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
          )}
        </div>
      )}
      <div className="mag-lead-body">
        {/* A picture that did not come leaves no mark: the card was measured with the picture. */}
        {!entry.coverSource && entry.feed && (
          <span aria-hidden="true" className="mag-lead-mark">
            <FeedIcon monogramFallback className="mag-lead-mark-icon" feed={entry.feed} />
          </span>
        )}
        <StoryEyebrow entry={entry} isRead={isRead} polyglot={polyglot} />
        <h3 className="mag-headline mag-lead-headline" id={`mag-title-${entry.id}`}>
          <StoryLink entry={entry} isOpen={isOpen} title={title} onOpen={onOpen} />
        </h3>
        {excerpt && <p className="mag-lead-excerpt">{excerpt}</p>}
        <div className="mag-lead-meta">
          {readingTime && <span className="mag-lead-reading-time">{readingTime}</span>}
          <button
            aria-label={polyglot.t("morning_edition.summarize")}
            className="mag-summarize"
            type="button"
            onClick={() => onSummarize(entry)}
          >
            <IconThunderbolt aria-hidden="true" />
            <span className="mag-summarize-label">{polyglot.t("morning_edition.summarize")}</span>
          </button>
          <StarToggle entry={entry} polyglot={polyglot} onToggle={onToggleStar} />
        </div>
      </div>
    </article>
  )
}

export default LeadStory
