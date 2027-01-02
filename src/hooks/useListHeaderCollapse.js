import { useEffect, useRef, useState } from "react"

import { resolveScrollElement } from "@/hooks/useReaderChromeVisibility"
import {
  calculateChromeVisibility,
  getInitialChromeVisibility,
} from "@/utils/reader-chrome-visibility"

/**
 * Compact list header that shrinks while the list scrolls down and returns on scroll up, near the
 * top, or while something in it is in use. It reuses the reader chrome's scroll rules (thresholds,
 * jitter rejection, top zone), so both bars feel the same.
 *
 * @param {object} params
 * @param {boolean} params.enabled - Only the compact list header collapses.
 * @param {boolean} [params.isForcedVisible=false] - Search, date picker or selection in use.
 * @param {import("react").RefObject} params.scrollContainerRef - The list's AdaptiveScrollArea.
 * @param {string} [params.resetKey] - Changes when the list (source, filter) changes.
 * @returns {boolean} Whether the header is collapsed.
 */
export default function useListHeaderCollapse({
  enabled,
  isForcedVisible = false,
  scrollContainerRef,
  resetKey,
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [previousResetKey, setPreviousResetKey] = useState(resetKey)
  const scrollStateRef = useRef(getInitialChromeVisibility())
  const isForcedVisibleRef = useRef(isForcedVisible)

  // A new list starts expanded (adjusting state during render, as React recommends).
  if (resetKey !== previousResetKey) {
    setPreviousResetKey(resetKey)
    setCollapsed(false)
  }

  useEffect(() => {
    isForcedVisibleRef.current = isForcedVisible
    if (isForcedVisible) {
      scrollStateRef.current = { ...scrollStateRef.current, accumulatedDelta: 0 }
    }
  }, [isForcedVisible])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const scrollElement = resolveScrollElement(scrollContainerRef)
    if (!scrollElement) {
      return
    }

    scrollStateRef.current = {
      ...getInitialChromeVisibility(),
      lastScrollTop: scrollElement.scrollTop,
    }
    let frame = /** @type {number | null} */ (null)

    const update = () => {
      frame = null
      const previous = scrollStateRef.current
      const { clientHeight, scrollHeight, scrollTop } = scrollElement
      // Collapsing makes the list taller, which clamps scrollTop at the very end of the list. That
      // jump is not the reader scrolling up, so it must not re-expand the header (and loop).
      if (!previous.isVisible && scrollTop >= scrollHeight - clientHeight - 2) {
        scrollStateRef.current = { ...previous, lastScrollTop: scrollTop }
        return
      }
      const result = calculateChromeVisibility({
        accumulatedDelta: previous.accumulatedDelta,
        currentScrollTop: scrollTop,
        isCurrentlyVisible: previous.isVisible,
        isForcedVisible: isForcedVisibleRef.current,
        lastScrollTop: previous.lastScrollTop,
      })
      scrollStateRef.current = result
      setCollapsed(!result.isVisible)
    }

    const handleScroll = () => {
      if (frame === null) {
        frame = globalThis.requestAnimationFrame(update)
      }
    }

    scrollElement.addEventListener("scroll", handleScroll, { passive: true })
    return () => {
      scrollElement.removeEventListener("scroll", handleScroll)
      if (frame !== null) {
        globalThis.cancelAnimationFrame(frame)
      }
    }
  }, [enabled, resetKey, scrollContainerRef])

  return enabled && !isForcedVisible && collapsed
}
