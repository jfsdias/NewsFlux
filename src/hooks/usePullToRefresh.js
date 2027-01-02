import { useEffect, useRef, useState } from "react"

const PULL_THRESHOLD = 72
const MAX_PULL = 120
const PULL_RESISTANCE = 0.5
const IDLE_STATE = Object.freeze({ phase: "idle", pull: 0 })

/**
 * Pull-to-refresh for a scrolled-to-top list on touch screens. Touch only: keyboard and screen
 * reader users refresh through the visible "Refresh" command in the list menu instead.
 *
 * @param {object} options
 * @param {boolean} options.enabled Whether the gesture is active (phones only).
 * @param {() => Promise<unknown> | void} options.onRefresh Called once when a pull is released past the threshold.
 * @param {{ current: HTMLElement | null }} options.scrollRef The scrolling list element.
 * @param {unknown} options.scrollRootRevision Changes whenever the scrolling element is replaced.
 * @returns {{ phase: "idle" | "pulling" | "ready" | "refreshing", pull: number }}
 */
const usePullToRefresh = ({ enabled, onRefresh, scrollRef, scrollRootRevision }) => {
  const [state, setState] = useState(
    /** @type {{ phase: "idle" | "pulling" | "ready" | "refreshing", pull: number }} */ (
      IDLE_STATE
    ),
  )
  const onRefreshRef = useRef(onRefresh)
  const refreshingRef = useRef(false)

  useEffect(() => {
    onRefreshRef.current = onRefresh
  }, [onRefresh])

  useEffect(() => {
    const element = scrollRef.current
    if (!enabled || !element) {
      return
    }

    let startX = /** @type {number | null} */ (null)
    let startY = /** @type {number | null} */ (null)
    let pull = 0

    const reset = () => {
      startX = null
      startY = null
      pull = 0
      if (!refreshingRef.current) {
        setState(IDLE_STATE)
      }
    }

    const handleTouchStart = (event) => {
      if (event.touches.length !== 1 || element.scrollTop > 0 || refreshingRef.current) {
        startY = null
        return
      }
      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
      pull = 0
    }

    const handleTouchMove = (event) => {
      if (startY === null) {
        return
      }
      const deltaY = event.touches[0].clientY - startY
      // startX is set together with startY, so the startY guard above implies it is set.
      const deltaX = event.touches[0].clientX - /** @type {number} */ (startX)
      if (element.scrollTop > 0 || deltaY <= 0 || Math.abs(deltaX) > deltaY) {
        if (pull > 0) {
          reset()
        }
        return
      }
      pull = Math.min(MAX_PULL, deltaY * PULL_RESISTANCE)
      if (event.cancelable) {
        event.preventDefault()
      }
      setState({ phase: pull >= PULL_THRESHOLD ? "ready" : "pulling", pull })
    }

    const handleTouchEnd = async () => {
      const shouldRefresh = startY !== null && pull >= PULL_THRESHOLD
      if (!shouldRefresh) {
        reset()
        return
      }

      startY = null
      pull = 0
      refreshingRef.current = true
      setState({ phase: "refreshing", pull: PULL_THRESHOLD })
      try {
        await onRefreshRef.current?.()
      } finally {
        refreshingRef.current = false
        setState(IDLE_STATE)
      }
    }

    element.addEventListener("touchstart", handleTouchStart, { passive: true })
    element.addEventListener("touchmove", handleTouchMove, { passive: false })
    element.addEventListener("touchend", handleTouchEnd)
    element.addEventListener("touchcancel", reset)
    return () => {
      element.removeEventListener("touchstart", handleTouchStart)
      element.removeEventListener("touchmove", handleTouchMove)
      element.removeEventListener("touchend", handleTouchEnd)
      element.removeEventListener("touchcancel", reset)
    }
  }, [enabled, scrollRef, scrollRootRevision])

  return state
}

export default usePullToRefresh
