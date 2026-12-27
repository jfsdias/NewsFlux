import { useLayoutEffect, useRef } from "react"

import CaughtUpCard from "./CaughtUpCard"

import ArticleEntry from "@/components/Article/ArticleEntry"
import AsideStories from "@/components/Article/AsideStories"
import useArticleCardActivation from "@/hooks/useArticleCardActivation"

/**
 * The end of Catch up: the caught-up card and, under it, the row with what is not news. The page
 * scrolls by itself, and says where it is (`onScrolled`), so that it opens at the same `scrollTop` when
 * a story from the row makes the open book build it again. A tap in the row is `onRowUsed`: from there on
 * the "Undo" on the screen is the row's.
 *
 * @param {React.ComponentProps<typeof CaughtUpCard> & {
 *   getScrollTop: () => number,
 *   onOpen: (entry: object) => void,
 *   onRowUsed: () => void,
 *   onScrolled: (top: number) => void,
 * }} props
 */
const CaughtUpPage = ({ getScrollTop, onOpen, onRowUsed, onScrolled, ...card }) => {
  const scrollerRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const articleActivation = useArticleCardActivation(onOpen)

  useLayoutEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = getScrollTop()
    }
  }, [getScrollTop])

  return (
    <div
      ref={scrollerRef}
      className="morning-end"
      data-testid="morning-end"
      onScroll={(event) => onScrolled(event.currentTarget.scrollTop)}
      onClickCapture={({ target }) => {
        if (target instanceof Element && target.closest(".aside-stories")) {
          onRowUsed()
        }
      }}
    >
      <CaughtUpCard {...card} />
      <AsideStories
        foldStyle={null}
        isSelecting={false}
        renderEntry={(
          /** @type {{ id: number }} */ entry,
          /** @type {React.ComponentProps<typeof ArticleEntry>} */ props,
        ) => <ArticleEntry {...props} articleActivation={articleActivation} entry={entry} />}
      />
    </div>
  )
}

export default CaughtUpPage
