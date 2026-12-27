import { Button } from "@arco-design/web-react"
import { IconDown } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useId, useState } from "react"

import ArticleRowCard from "./ArticleRowCard"
import NotNewsBadge from "./NotNewsBadge"

import { polyglotState } from "@/hooks/useLanguage"
import useMarkIdsRead from "@/hooks/useMarkIdsRead"
import useSetStoriesKind from "@/hooks/useSetStoriesKind"
import { activeContentIdState } from "@/store/contentState"
import { asideItemsState, isAsideOpenState, setAsideOpen } from "@/store/notNewsState"
import { showCountsState } from "@/store/settingsState"
import { describeReason } from "@/utils/not-news/describe"

import "./NotNews.css"

// These rows are not virtualized: the reader asks for more when there are many.
const ROWS_AT_A_TIME = 40

// Nothing here is marked read by passing over it.
const neverRead = () => {}
const ROW_PROPS = {
  compactRow: true,
  // The label stands beside the reason, under the story.
  hideKind: true,
  layout: "column",
  observeRead: neverRead,
  presentationClassName: "row-card-shell",
  presenter: ArticleRowCard,
}

// Between two kinds the line may break, not inside one.
const NBSP = "\u00A0"
const getBreakdown = (items, polyglot, showCounts) => {
  const counts = new Map()
  for (const { label } of items) {
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts]
    .toSorted((a, b) => b[1] - a[1])
    .map(([label, count]) =>
      showCounts
        ? polyglot.t(`not_news.counts.${label}`, { smart_count: count })
        : polyglot.t(`not_news.kinds.${label}`),
    )
    .map((part) => part.replaceAll(" ", NBSP))
    .join(`${NBSP}· `)
}

/**
 * The end of a list: one row that holds what is not news, closed until the reader opens it. Each
 * story in it says why it is there, and one tap takes it back to the list.
 *
 * @param {{
 *   foldStyle: import("react").CSSProperties | null,
 *   isSelecting: boolean,
 *   renderEntry: (entry: object, props: object) => import("react").ReactNode,
 * }} props `foldStyle` places the two columns on either side of a vertical fold.
 */
const AsideStories = ({ foldStyle, isSelecting, renderEntry }) => {
  const { polyglot } = useStore(polyglotState)
  const items = useStore(asideItemsState)
  const isOpen = useStore(isAsideOpenState)
  const showCounts = useStore(showCountsState)
  const activeId = useStore(activeContentIdState)
  const setStoriesKind = useSetStoriesKind()
  const markIdsRead = useMarkIdsRead()
  const [limit, setLimit] = useState(ROWS_AT_A_TIME)
  const rowsId = useId()

  // The reader may go on to a story past the rows on screen; its row must be there on the way back.
  const activeIndex = items.findIndex(({ entry }) => entry.id === activeId)
  if (isOpen && activeIndex >= limit) {
    setLimit(activeIndex + ROWS_AT_A_TIME)
  }

  // A row that opened by itself, over a list with no news, stays open when some news arrives.
  useEffect(() => {
    if (isOpen) {
      setAsideOpen(true)
    }
  }, [isOpen])

  if (items.length === 0) {
    return null
  }

  const unreadIds = items
    .filter(({ entry }) => entry.status === "unread")
    .map(({ entry }) => entry.id)
  const left = items.length - limit

  return (
    <section
      aria-label={polyglot.t("not_news.title")}
      className={classNames("aside-stories", { "aside-stories-fold": foldStyle })}
      data-testid="aside-stories"
      style={foldStyle ?? undefined}
    >
      <button
        aria-controls={isOpen ? rowsId : undefined}
        aria-expanded={isOpen}
        className="aside-stories-toggle"
        data-testid="aside-toggle"
        type="button"
        onClick={() => setAsideOpen(!isOpen)}
      >
        <span className="aside-stories-heading">
          <strong>
            {showCounts
              ? polyglot.t("not_news.title_count", { count: items.length })
              : polyglot.t("not_news.title")}
          </strong>
          <span>{getBreakdown(items, polyglot, showCounts)}</span>
        </span>
        <IconDown aria-hidden="true" />
      </button>
      {isOpen && (
        <>
          <div className="aside-stories-rows" id={rowsId} role="list">
            {items.slice(0, limit).map(({ entry, label, reasons }) => (
              <div key={entry.id} className="aside-story" role="listitem">
                {renderEntry(entry, ROW_PROPS)}
                <div className="aside-story-note">
                  <NotNewsBadge entry={entry} isStatic={isSelecting} label={label} />
                  <span className="aside-story-reason">
                    {describeReason(reasons[0], entry, polyglot)}
                  </span>
                  {!isSelecting && (
                    <Button
                      data-testid="this-is-news"
                      size="small"
                      type="text"
                      onClick={() => setStoriesKind([entry], null)}
                    >
                      {polyglot.t("not_news.this_is_news")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!isSelecting && (left > 0 || unreadIds.length > 0) && (
            <div className="aside-stories-actions">
              {left > 0 && (
                <Button onClick={() => setLimit(limit + ROWS_AT_A_TIME)}>
                  {polyglot.t("not_news.show_more", {
                    smart_count: Math.min(left, ROWS_AT_A_TIME),
                  })}
                </Button>
              )}
              {unreadIds.length > 0 && (
                <Button data-testid="aside-mark-read" onClick={() => void markIdsRead(unreadIds)}>
                  {polyglot.t("not_news.mark_read", { smart_count: unreadIds.length })}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default AsideStories
