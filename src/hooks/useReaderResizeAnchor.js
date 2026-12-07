import { useEffect } from "react"

import { findScrollAnchor, getAnchoredScrollTop } from "@/utils/scroll-anchor"

const READER_BLOCKS = ".article-header, .article-body > *"

/**
 * Folding or unfolding the device changes the reader's width (full screen <-> split pane) and
 * reflows the text. A raw pixel offset would then land somewhere else in the article, so the block
 * at the top of the viewport is kept there, at the same fraction of its height. Browsers with
 * native scroll anchoring end in the same place: the correction is computed from current geometry.
 */
export default function useReaderResizeAnchor({ entryId, scrollMode, scrollRef }) {
  useEffect(() => {
    const scroller = scrollRef.current?.getScrollElement()
    if (!scroller || typeof ResizeObserver !== "function") {
      return
    }

    let width = scroller.clientWidth
    let anchor = null
    let frame = 0
    const capture = () => {
      frame = 0
      // A width change that the observer has not reported yet must not replace the anchor.
      if (scroller.clientWidth === width) {
        anchor = findScrollAnchor(scroller, READER_BLOCKS)
      }
    }
    const handleScroll = () => {
      frame ||= globalThis.requestAnimationFrame(capture)
    }
    const observer = new ResizeObserver(() => {
      if (scroller.clientWidth === width) {
        return
      }
      width = scroller.clientWidth
      if (anchor?.element.isConnected) {
        scroller.scrollTop = getAnchoredScrollTop(scroller, anchor)
      }
      anchor = findScrollAnchor(scroller, READER_BLOCKS)
    })

    capture()
    scroller.addEventListener("scroll", handleScroll, { passive: true })
    observer.observe(scroller)
    return () => {
      globalThis.cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", handleScroll)
      observer.disconnect()
    }
    // The scroll element is replaced when the scroll mode changes.
  }, [entryId, scrollMode, scrollRef])
}
