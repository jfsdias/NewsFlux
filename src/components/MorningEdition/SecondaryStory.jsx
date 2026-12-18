import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useState } from "react"

import { StarToggle, StoryEyebrow, StoryLink } from "./StoryParts"

import useCardTint from "@/hooks/useCardTint"
import useStoryHold from "@/hooks/useStoryHold"
import { authState } from "@/store/authState"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { canSummarizeStories, isStoryHoldEnabled } from "@/utils/story-hold"

/**
 * A secondary story: a small thumbnail when the story has an image and the page has room for one
 * (`withThumb`), otherwise text on its own tint (from the image when it has one, else the feed's);
 * the full serif headline, source · age, and the Later star.
 */
const SecondaryStory = ({
  entry,
  isRead,
  onOpen,
  onSummarize,
  onToggleStar,
  polyglot,
  withThumb,
}) => {
  const tint = useCardTint(entry)
  const [imageFailed, setImageFailed] = useState(false)
  // The card's hold follows the reader's rule: it exists only while the story can be summarized
  // (AI on in the build, a provisioned key); without that a held finger does nothing.
  const hold = useStoryHold(() => onSummarize(entry), {
    enabled: isStoryHoldEnabled({ canSummarize: canSummarizeStories(useStore(authState)) }),
  })
  const hasThumb = withThumb && Boolean(entry.coverSource) && !imageFailed
  const title = getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))

  return (
    <article
      aria-labelledby={`mag-title-${entry.id}`}
      data-entry-id={entry.id}
      data-read={isRead || undefined}
      data-testid="magazine-secondary"
      data-tint-source={tint.source}
      className={classNames("mag-story mag-secondary", {
        "mag-secondary--thumb": hasThumb,
        "mag-story--read": isRead,
      })}
      style={{
        "--card-tint": tint.tint,
        "--card-on-tint": tint.onTint,
        "--card-accent": tint.accent,
      }}
      {...hold}
    >
      {hasThumb && (
        <div className="mag-secondary-thumb">
          <img
            alt=""
            decoding="async"
            draggable={false}
            loading="lazy"
            src={entry.coverSource}
            onError={() => setImageFailed(true)}
          />
        </div>
      )}
      <h3 className="mag-headline mag-secondary-headline" id={`mag-title-${entry.id}`}>
        <StoryLink entry={entry} title={title} onOpen={onOpen} />
      </h3>
      <StoryEyebrow entry={entry} isRead={isRead} polyglot={polyglot} />
      <StarToggle entry={entry} polyglot={polyglot} onToggle={onToggleStar} />
    </article>
  )
}

export default SecondaryStory
