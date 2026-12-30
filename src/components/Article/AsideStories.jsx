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
import { estimateAsideHeight, estimateAsideToggleHeight } from "@/utils/fold-heights"
import { createFoldPagesSession, getFoldPageHeight, layOutFoldUnits } from "@/utils/fold-pages"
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

const TOGGLE = "toggle"
// The margin of the editorial list's cards, and the space between two of them (NotNews.css).
const FOLD_INSET = 12
const CARD_GAP = 12

/** Across a fold the row and its stories fill pages of two columns, as the list above them does. */
const layOutColumns = (layOut, items, { breakdown, fold, hideSource, scopeKey }) => {
  const widths = [fold.left - FOLD_INSET, fold.right - FOLD_INSET]
  const toggle = {
    heights: widths.map(
      (width) => estimateAsideToggleHeight(breakdown, { rem: fold.rem, width }) + CARD_GAP,
    ),
    id: TOGGLE,
    isFixed: true,
  }
  const cards = items.map((item) => ({
    heights: widths.map(
      (width) => estimateAsideHeight(item.entry, { hideSource, rem: fold.rem, width }) + CARD_GAP,
    ),
    id: item.entry.id,
    item,
  }))
  const { items: pages } = layOut([toggle, ...cards], {
    pageHeight: getFoldPageHeight(fold),
    rem: fold.rem,
    scopeKey,
    widths,
  })
  return pages.flatMap(({ columns, isEven, key }, page) =>
    columns.map((column, side) => ({
      cards: column.filter(({ unit }) => unit.id !== TOGGLE),
      key: `${key}-${side}`,
      style: {
        alignSelf: isEven ? undefined : "start",
        gridColumn: side + 1,
        // The first page's left column starts under the row; its right one, level with it.
        gridRow: page > 0 ? page + 2 : side === 0 ? 2 : "1 / span 2",
      },
    })),
  )
}

/**
 * The end of a list: one row that holds what is not news, closed until the reader opens it. Each
 * story in it says why it is there, and one tap takes it back to the list.
 *
 * @param {{
 *   fold: { gap: number, height: number, left: number, rem: number, right: number } | null,
 *   hideSource?: boolean,
 *   isSelecting: boolean,
 *   renderEntry: (entry: object, props: object) => import("react").ReactNode,
 *   scopeKey?: string | null,
 * }} props `fold`: the vertical fold the list lies across, with the widths of its two pages;
 *   `scopeKey`: the list it ends (source, filters, sort, refresh).
 */
const AsideStories = ({ fold, hideSource = false, isSelecting, renderEntry, scopeKey = null }) => {
  const { polyglot } = useStore(polyglotState)
  const items = useStore(asideItemsState)
  const isOpen = useStore(isAsideOpenState)
  const showCounts = useStore(showCountsState)
  const activeId = useStore(activeContentIdState)
  const setStoriesKind = useSetStoriesKind()
  const markIdsRead = useMarkIdsRead()
  const [limit, setLimit] = useState(ROWS_AT_A_TIME)
  const [layOut] = useState(() => createFoldPagesSession(layOutFoldUnits))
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
  const shown = items.slice(0, limit)
  const breakdown = getBreakdown(items, polyglot, showCounts)
  const columns =
    fold && isOpen ? layOutColumns(layOut, shown, { breakdown, fold, hideSource, scopeKey }) : null

  const renderStory = ({ entry, label, reasons }, grow) => (
    <div key={entry.id} className="aside-story" role="listitem" style={{ flexGrow: grow }}>
      {renderEntry(entry, ROW_PROPS)}
      <div className="aside-story-note">
        <NotNewsBadge entry={entry} isStatic={isSelecting} label={label} />
        <span className="aside-story-reason">{describeReason(reasons[0], entry, polyglot)}</span>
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
  )

  return (
    <section
      aria-label={polyglot.t("not_news.title")}
      className={classNames("aside-stories", { "aside-stories-fold": fold })}
      data-testid="aside-stories"
      style={
        fold
          ? { "--list-fold-gap": `${fold.gap}px`, "--list-fold-left": `${fold.left}px` }
          : undefined
      }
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
          <span>{breakdown}</span>
        </span>
        <IconDown aria-hidden="true" />
      </button>
      {isOpen && (
        <>
          <div className="aside-stories-rows" id={rowsId} role="list">
            {columns
              ? columns.map(({ cards, key, style }) => (
                  <div key={key} className="aside-stories-column" role="presentation" style={style}>
                    {cards.map(({ grow, unit }) => renderStory(unit.item, grow))}
                  </div>
                ))
              : shown.map((item) => renderStory(item))}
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
