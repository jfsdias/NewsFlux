import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { requestStoryKind } from "@/store/notNewsState"

import "./NotNews.css"

/**
 * What a story is instead of news, in its meta line. A tap says why and lets the reader correct it.
 *
 * @param {{ entry: { id: number }, isStatic?: boolean, label: string }} props `label` is a verdict's
 *   (utils/not-news/verdict.js); `isStatic` while a tap on the story selects it.
 */
const NotNewsBadge = ({ entry, isStatic = false, label }) => {
  const { polyglot } = useStore(polyglotState)
  const name = polyglot.t(`not_news.badges.${label}`)
  const marker = { "data-entry-id": entry.id, "data-testid": "not-news-badge" }

  return isStatic ? (
    <span {...marker} className="not-news-badge">
      {name}
    </span>
  ) : (
    <button
      {...marker}
      aria-haspopup="dialog"
      aria-label={`${name}. ${polyglot.t("not_news.change_kind")}`}
      className="not-news-badge"
      type="button"
      onClick={(event) => {
        // In the List layout the badge stands inside the story's link.
        event.preventDefault()
        event.stopPropagation()
        requestStoryKind([entry])
      }}
    >
      {name}
    </button>
  )
}

export default NotNewsBadge
