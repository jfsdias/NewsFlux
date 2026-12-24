import { useEffect, useLayoutEffect, useRef } from "react"

import {
  findScrollAnchor,
  findTextAnchor,
  getAnchoredScrollTop,
  getTextAnchoredScrollTop,
} from "@/utils/scroll-anchor"

const READER_BLOCKS = ".article-header, .article-body > *"

// The line of text is looked up once the scroll rests: its cost must not land on scroll frames.
const SCROLL_REST_MS = 120

/**
 * Folding or unfolding the device changes the reader's width (full screen <-> split pane) and
 * reflows the text. A raw pixel offset would then land somewhere else in the article, so the
 * line of text at the top of the viewport is kept there; a block without text (a photo) keeps the
 * same fraction of its height. Browsers with native scroll anchoring end in the same place: the
 * correction is computed from current geometry. The anchor changes only when the reader scrolls, so
 * folding back and forth returns to the same words instead of drifting.
 *
 * Another font, size or spacing reflows the text at the same width: `textLayout` names the current
 * choice, and the line is kept when it changes, again once a font that had to be fetched arrives.
 */
export default function useReaderResizeAnchor({ entryId, scrollMode, scrollRef, textLayout }) {
  const keepLineRef = useRef(null)
  const shownLayoutRef = useRef(textLayout)

  useEffect(() => {
    const scroller = scrollRef.current?.getScrollElement()
    if (!scroller || typeof ResizeObserver !== "function") {
      return
    }

    let width = scroller.clientWidth
    let atTop = false
    let anchor = null
    let frame = 0
    let restTimer = 0
    let restoredTop = null
    const captureAnchor = () => {
      atTop = scroller.scrollTop <= 0
      const block = findScrollAnchor(scroller, READER_BLOCKS)
      anchor = block
      globalThis.clearTimeout(restTimer)
      restTimer = globalThis.setTimeout(() => {
        if (block && anchor === block && scroller.clientWidth === width) {
          block.text = findTextAnchor(scroller, block.element)
        }
      }, SCROLL_REST_MS)
    }
    const capture = () => {
      frame = 0
      // A width change that the observer has not reported yet must not replace the anchor.
      // Neither must the scroll made by the restoration itself.
      if (scroller.clientWidth !== width || scroller.scrollTop === restoredTop) {
        return
      }
      restoredTop = null
      captureAnchor()
    }
    const handleScroll = () => {
      frame ||= globalThis.requestAnimationFrame(capture)
    }
    const restore = () => {
      scroller.scrollTop =
        getTextAnchoredScrollTop(scroller, anchor.text ?? null) ??
        getAnchoredScrollTop(scroller, anchor)
      restoredTop = scroller.scrollTop
    }
    const canRestore = () => !atTop && Boolean(anchor?.element.isConnected)
    keepLineRef.current = async () => {
      if (!canRestore()) {
        return
      }
      globalThis.clearTimeout(restTimer)
      restore()
      // Measuring the text above is what makes the browser ask for a font it does not have yet.
      if (document.fonts?.status === "loading") {
        await document.fonts.ready
        if (canRestore() && scroller.scrollTop === restoredTop) {
          restore()
        }
      }
    }
    const observer = new ResizeObserver(() => {
      if (scroller.clientWidth === width) {
        return
      }
      width = scroller.clientWidth
      globalThis.clearTimeout(restTimer)
      if (atTop && scroller.scrollTop > 0) {
        // The saved position came back in the same frames as the new width (the app opening from
        // scratch), so its scroll was never captured: that is where the reading is now.
        captureAnchor()
      } else if (atTop) {
        // An article just opened stays at its headline, whatever height the image takes now.
        restoredTop = scroller.scrollTop
      } else if (canRestore()) {
        restore()
      } else {
        captureAnchor()
      }
    })

    capture()
    scroller.addEventListener("scroll", handleScroll, { passive: true })
    observer.observe(scroller)
    return () => {
      keepLineRef.current = null
      globalThis.cancelAnimationFrame(frame)
      globalThis.clearTimeout(restTimer)
      scroller.removeEventListener("scroll", handleScroll)
      observer.disconnect()
    }
    // The scroll element is replaced when the scroll mode changes.
  }, [entryId, scrollMode, scrollRef])

  useLayoutEffect(() => {
    if (shownLayoutRef.current !== textLayout) {
      shownLayoutRef.current = textLayout
      void keepLineRef.current?.()
    }
  }, [textLayout])
}
