import { memo, useEffect, useRef } from "react"

import useScreenWidth from "@/hooks/useScreenWidth"
import {
  computeReadingProgress,
  isShortArticle,
  readArticleMetrics,
} from "@/utils/reading-progress"
import "./ReadingProgress.css"

/**
 * Thin progress line along the top edge of the reader pane: how far the article body has been read.
 * It is decorative (`aria-hidden`): assistive technology already exposes scroll position natively,
 * and a progressbar that changes on every scroll tick would only add noise. Hidden for short
 * articles. The fill is updated straight on the element, so scrolling never re-renders React.
 */
const ReadingProgress = memo(({ articleId, pending, scrollRef }) => {
  const barRef = useRef(null)
  const fillRef = useRef(null)
  const { isBelowMedium } = useScreenWidth()

  useEffect(() => {
    const bar = barRef.current
    const fill = fillRef.current
    const scrollElement = scrollRef.current?.getScrollElement?.()
    const body = scrollElement?.querySelector(".article-body")
    if (!bar || !fill || !scrollElement || !body || pending) {
      if (bar) {
        bar.dataset.active = "false"
      }
      return
    }

    const update = () => {
      const metrics = readArticleMetrics(scrollElement, body)
      if (isShortArticle(metrics)) {
        bar.dataset.active = "false"
        return
      }
      fill.style.transform = `scaleX(${computeReadingProgress(metrics)})`
      bar.dataset.active = "true"
    }

    let frame = null
    const schedule = () => {
      if (frame === null) {
        frame = globalThis.requestAnimationFrame(() => {
          frame = null
          update()
        })
      }
    }

    update()
    scrollElement.addEventListener("scroll", schedule, { passive: true })
    // Images and fonts change the body height after the first paint.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null
    observer?.observe(body)
    observer?.observe(scrollElement)
    return () => {
      scrollElement.removeEventListener("scroll", schedule)
      observer?.disconnect()
      if (frame !== null) {
        globalThis.cancelAnimationFrame(frame)
      }
    }
  }, [articleId, isBelowMedium, pending, scrollRef])

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      className="reading-progress"
      data-active="false"
      data-testid="reading-progress"
    >
      <div ref={fillRef} className="reading-progress__fill" />
    </div>
  )
})
ReadingProgress.displayName = "ReadingProgress"

export default ReadingProgress
