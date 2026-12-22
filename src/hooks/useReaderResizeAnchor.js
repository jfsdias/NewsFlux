import { useEffect } from "react"

import {
  findScrollAnchor,
  findTextAnchor,
  getAnchoredScrollTop,
  getTextAnchoredScrollTop,
} from "@/utils/scroll-anchor"

const READER_BLOCKS = ".article-header, .article-body > *"

const captureAnchor = (scroller) => {
  const block = findScrollAnchor(scroller, READER_BLOCKS)
  return block && { ...block, text: findTextAnchor(scroller, block.element) }
}

/**
 * Folding or unfolding the device changes the reader's width (full screen <-> split pane) and
 * reflows the text. A raw pixel offset would then land somewhere else in the article, so the
 * line of text at the top of the viewport is kept there; a block without text (a photo) keeps the
 * same fraction of its height. Browsers with native scroll anchoring end in the same place: the
 * correction is computed from current geometry. The anchor changes only when the reader scrolls, so
 * folding back and forth returns to the same words instead of drifting.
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
    let restoredTop = null
    const capture = () => {
      frame = 0
      // A width change that the observer has not reported yet must not replace the anchor.
      // Neither must the scroll made by the restoration itself.
      if (scroller.clientWidth !== width || scroller.scrollTop === restoredTop) {
        return
      }
      restoredTop = null
      anchor = captureAnchor(scroller)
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
        scroller.scrollTop =
          getTextAnchoredScrollTop(scroller, anchor.text) ?? getAnchoredScrollTop(scroller, anchor)
        restoredTop = scroller.scrollTop
      } else {
        anchor = captureAnchor(scroller)
      }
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
