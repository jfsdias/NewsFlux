import { IconStar, IconStarFill } from "@arco-design/web-react/icon"

import { generateRelativeTime } from "@/utils/date"

/** "SOURCE · 9 hours ago", and a quiet "Read" once the story has been read. */
export const StoryEyebrow = ({ entry, isRead, polyglot }) => {
  const source = entry.feed?.title
  return (
    <p className="mag-eyebrow">
      <span className="mag-eyebrow-line">
        {isRead && <span className="mag-read-tag">{polyglot.t("morning_edition.read")}</span>}
        {source && <span className="mag-source">{source}</span>}
      </span>
      {source && entry.published_at && (
        <span aria-hidden="true" className="mag-eyebrow-dot">
          {" · "}
        </span>
      )}
      {entry.published_at && (
        <time dateTime={entry.published_at}>{generateRelativeTime(entry.published_at)}</time>
      )}
    </p>
  )
}

/**
 * The headline is the story's link: the reader's own route, opened in place (onOpen). Its hit area
 * stretches over the whole story (CSS), so a tap anywhere on it opens it.
 */
export const StoryLink = ({ entry, onOpen, title }) => (
  <a
    className="mag-story-link"
    draggable={false}
    href={`/catch-up/entry/${entry.id}`}
    onClick={(event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) {
        return
      }
      event.preventDefault()
      onOpen(entry)
    }}
  >
    {title}
  </a>
)

/** "Later": stars the story, which keeps it unread and out of the next page turn. */
export const StarToggle = ({ entry, onToggle, polyglot }) => (
  <button
    aria-label={polyglot.t("morning_edition.later")}
    aria-pressed={Boolean(entry.starred)}
    className="mag-star"
    title={polyglot.t("morning_edition.later")}
    type="button"
    onClick={() => onToggle(entry)}
  >
    {entry.starred ? <IconStarFill aria-hidden="true" /> : <IconStar aria-hidden="true" />}
  </button>
)
