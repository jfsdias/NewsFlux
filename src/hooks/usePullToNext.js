import { useEffect, useRef, useState } from "react"

import { resolvePullToNext } from "@/utils/immersive-reader"

const END_TOLERANCE = 2
const IDLE = { progress: 0, armed: false }

const isAtEnd = (element) =>
  element.scrollTop + element.clientHeight >= element.scrollHeight - END_TOLERANCE

/**
 * Pull to the next story: a touch that starts at the end of the article and keeps travelling up
 * fills the Next card; letting go once it is full opens the next story. Listeners are passive, so
 * scrolling is never held back, and a pull that starts anywhere but the end does nothing.
 *
 * @param {{ scrollRef: import("react").RefObject, enabled: boolean, canNavigate: boolean, onNavigate: () => void, articleId?: string | number }} params
 * @returns {{ progress: number, armed: boolean }}
 */
const usePullToNext = ({ articleId, canNavigate, enabled, onNavigate, scrollRef }) => {
  const [pull, setPull] = useState(IDLE)
  const gestureRef = useRef(/** @type {{ startY: number, atEnd: boolean } | null} */ (null))
  const armedRef = useRef(false)
  const onNavigateRef = useRef(onNavigate)
  const canNavigateRef = useRef(canNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
    canNavigateRef.current = canNavigate
  }, [canNavigate, onNavigate])

  useEffect(() => {
    const element = scrollRef.current?.getScrollElement?.() ?? null
    if (!enabled || !element) {
      return
    }

    const reset = () => {
      gestureRef.current = null
      armedRef.current = false
      setPull((current) => (current.progress === 0 ? current : IDLE))
    }

    const handleStart = (event) => {
      if (event.touches.length !== 1) {
        gestureRef.current = null
        return
      }
      gestureRef.current = {
        startY: event.touches[0].clientY,
        atEnd: isAtEnd(element),
      }
    }

    const handleMove = (event) => {
      const gesture = gestureRef.current
      if (!gesture || event.touches.length !== 1) {
        return
      }
      const currentY = event.touches[0].clientY
      // A pull that began before the end counts from the moment the end is reached.
      if (!gesture.atEnd) {
        if (isAtEnd(element)) {
          gesture.atEnd = true
          gesture.startY = currentY
        }
        return
      }
      const next = resolvePullToNext({
        atEnd: true,
        canNavigate: canNavigateRef.current,
        distance: gesture.startY - currentY,
      })
      armedRef.current = next.armed
      setPull((current) =>
        current.progress === next.progress && current.armed === next.armed ? current : next,
      )
    }

    const handleEnd = () => {
      const shouldNavigate = Boolean(gestureRef.current) && armedRef.current
      reset()
      if (shouldNavigate && canNavigateRef.current) {
        onNavigateRef.current?.()
      }
    }

    element.addEventListener("touchstart", handleStart, { passive: true })
    element.addEventListener("touchmove", handleMove, { passive: true })
    element.addEventListener("touchend", handleEnd, { passive: true })
    element.addEventListener("touchcancel", reset, { passive: true })
    return () => {
      element.removeEventListener("touchstart", handleStart)
      element.removeEventListener("touchmove", handleMove)
      element.removeEventListener("touchend", handleEnd)
      element.removeEventListener("touchcancel", reset)
      gestureRef.current = null
    }
  }, [articleId, enabled, scrollRef])

  // A new story starts with an empty card.
  const [shownArticleId, setShownArticleId] = useState(articleId)
  if (shownArticleId !== articleId) {
    setShownArticleId(articleId)
    setPull(IDLE)
  }

  return enabled ? pull : IDLE
}

export default usePullToNext
