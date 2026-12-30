import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useState } from "react"

import { StarToggle, StoryEyebrow, StoryLink } from "./StoryParts"

import useCardTint from "@/hooks/useCardTint"
import useStoryHold from "@/hooks/useStoryHold"
import { authState } from "@/store/authState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import getEntryDisplayTitle from "@/utils/entry-display-title"

/**
 * A secondary story: a small thumbnail when the story has an image and the page has room for one
 * (`withThumb`), otherwise text on its own tint (from the image when it has one, else the feed's);
 * the full serif headline, source · age, and the Later star. With `isSizing` it is only there to be
 * measured (MagazineMeasure): the same boxes, no picture and no tint.
 */
const SecondaryStory = ({
  entry,
  isOpen,
  isRead,
  isSizing = false,
  onOpen,
  onSummarize,
  onToggleStar,
  polyglot,
  withThumb,
}) => {
  const tint = useCardTint(isSizing ? null : entry)
  const [imageFailed, setImageFailed] = useState(false)
  // The card's hold follows the reader's rule: it exists while the server can write, and always in
  // the phone app, whose sheet says what is missing; otherwise a held finger does nothing.
  const hold = useStoryHold(() => onSummarize(entry), {
    enabled: isAiSummariesTabAvailable(useStore(authState)),
  })
  const hasThumb = withThumb && Boolean(entry.coverSource) && !imageFailed
  const title = getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))

  return (
    <article
      aria-labelledby={`mag-title-${entry.id}`}
      data-entry-id={entry.id}
      data-read={isRead || undefined}
      data-testid="magazine-secondary"
      data-tint-source={tint?.source}
      className={classNames("mag-story mag-secondary", {
        "mag-secondary--thumb": hasThumb,
        "mag-story--open": isOpen,
        "mag-story--read": isRead,
      })}
      style={{
        "--card-tint": tint?.tint,
        "--card-on-tint": tint?.onTint,
        "--card-accent": tint?.accent,
      }}
      {...hold}
    >
      {hasThumb && (
        <div className="mag-secondary-thumb">
          {!isSizing && (
            <img
              alt=""
              decoding="async"
              draggable={false}
              loading="lazy"
              src={entry.coverSource}
              onError={() => setImageFailed(true)}
            />
          )}
        </div>
      )}
      <h3 className="mag-headline mag-secondary-headline" id={`mag-title-${entry.id}`}>
        <StoryLink entry={entry} isOpen={isOpen} title={title} onOpen={onOpen} />
      </h3>
      <StoryEyebrow entry={entry} isRead={isRead} polyglot={polyglot} />
      <StarToggle entry={entry} polyglot={polyglot} onToggle={onToggleStar} />
    </article>
  )
}

export default SecondaryStory
