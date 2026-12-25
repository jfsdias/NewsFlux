import { memo, useEffect, useRef } from "react"

import "./ReaderEdges.css"

/**
 * What scrolls away in a story goes behind the phone's clock and buttons, not through them: a band
 * of the page's own colour over each. The top one waits for the headline, so the photo still opens
 * the story from the very edge. It is set straight on the element: scrolling never re-renders React.
 *
 * @param {{ articleId: number, scrollRef: import("react").RefObject<any> }} props
 */
const ReaderEdgesBase = ({ articleId, scrollRef }) => {
  const topRef = useRef(/** @type {HTMLDivElement | null} */ (null))

  useEffect(() => {
    const top = topRef.current
    const scrollElement = scrollRef.current?.getScrollElement?.()
    if (!top || !scrollElement) {
      return
    }
    const update = () => {
      // Looked up each time: changing the reader's style replaces the headline.
      const headline = scrollElement.querySelector(".article-header")
      const reached =
        headline && headline.getBoundingClientRect().top < top.getBoundingClientRect().bottom
      top.dataset.over = String(scrollElement.scrollTop > 0 && Boolean(reached))
    }
    update()
    scrollElement.addEventListener("scroll", update, { passive: true })
    // Turning or unfolding the phone moves the headline without a scroll.
    const observer = new ResizeObserver(update)
    observer.observe(scrollElement)
    return () => {
      scrollElement.removeEventListener("scroll", update)
      observer.disconnect()
    }
  }, [articleId, scrollRef])

  return (
    <>
      <div ref={topRef} aria-hidden="true" className="reader-edge reader-edge--top" />
      <div aria-hidden="true" className="reader-edge reader-edge--bottom" />
    </>
  )
}

const ReaderEdges = memo(ReaderEdgesBase)
ReaderEdges.displayName = "ReaderEdges"

export default ReaderEdges
