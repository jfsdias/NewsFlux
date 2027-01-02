import { Button, Spin } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useInView } from "react-intersection-observer"

import { polyglotState } from "@/hooks/useLanguage"
import useLoadMore from "@/hooks/useLoadMore"
import { contentState } from "@/store/contentState"

import "./ArticleList.css"

/** Whether the element is on screen in the scroller, or at most that many screens below it. */
const isElementNearRoot = (element, root, screensAhead) => {
  if (!element || !root) {
    return false
  }

  const elementRect = element.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  return (
    elementRect.bottom >= rootRect.top &&
    elementRect.top <= rootRect.bottom + screensAhead * rootRect.height
  )
}

/**
 * Asks for the next page when the end of the list comes near.
 *
 * @param {{ getEntries: Function, screensAhead?: number, scrollRootRef: import("react").RefObject<HTMLElement> }} props
 *   `screensAhead`: how many screens before the end to ask, so that the page is there when the
 *   reader arrives; 0 waits for the end to show.
 */
const LoadMoreSentinel = ({ getEntries, screensAhead = 0, scrollRootRef }) => {
  const { isArticleListReady, loadMoreVisible } = useStore(contentState, {
    keys: ["isArticleListReady", "loadMoreVisible"],
  })
  const { handleLoadMore, loadMoreError, loadingMore, scopeKey } = useLoadMore()
  const { polyglot } = useStore(polyglotState)
  // The margin only counts on the element that scrolls. That is a parent, whose ref is set after the
  // refs in here: it is read once everything is in the page.
  const [scrollRoot, setScrollRoot] = useState(/** @type {HTMLElement | null} */ (null))
  const { ref: inViewRef, inView } = useInView({
    root: scrollRoot,
    rootMargin: `0px 0px ${screensAhead * 100}% 0px`,
  })
  const autoLoadRequestRef = useRef(/** @type {{ scopeKey: string } | null} */ (null))
  const loadMoreElementRef = useRef(null)
  const [autoLoadRevision, setAutoLoadRevision] = useState(0)
  const setLoadMoreRef = useCallback(
    (element) => {
      loadMoreElementRef.current = element
      inViewRef(element)
    },
    [inViewRef],
  )
  useEffect(() => {
    setScrollRoot(scrollRootRef.current)
  }, [scrollRootRef])
  const requestLoadMore = useCallback(() => {
    const request = { scopeKey }
    autoLoadRequestRef.current = request
    return handleLoadMore(getEntries).finally(() => {
      requestAnimationFrame(() => {
        if (
          autoLoadRequestRef.current === request &&
          isElementNearRoot(loadMoreElementRef.current, scrollRootRef.current, screensAhead)
        ) {
          autoLoadRequestRef.current = null
          setAutoLoadRevision((revision) => revision + 1)
        }
      })
    })
  }, [getEntries, handleLoadMore, scopeKey, screensAhead, scrollRootRef])

  useEffect(() => {
    if (!inView) {
      autoLoadRequestRef.current = null
      return
    }

    if (
      autoLoadRequestRef.current?.scopeKey !== scopeKey &&
      loadMoreVisible &&
      isArticleListReady &&
      !loadMoreError &&
      !loadingMore
    ) {
      void requestLoadMore()
    }
  }, [
    autoLoadRevision,
    inView,
    isArticleListReady,
    loadMoreError,
    loadingMore,
    loadMoreVisible,
    requestLoadMore,
    scopeKey,
  ])

  return (
    isArticleListReady &&
    loadMoreVisible && (
      <div ref={setLoadMoreRef} aria-busy={loadingMore} className="load-more-container">
        {loadMoreError ? (
          <Button size="small" onClick={() => void requestLoadMore()}>
            {polyglot.t("actions.retry")}
          </Button>
        ) : (
          <>
            <Spin loading={loadingMore} style={{ paddingRight: "10px" }} />
            {polyglot.t("article_list.loading_more")}
          </>
        )}
      </div>
    )
  )
}

export default LoadMoreSentinel
