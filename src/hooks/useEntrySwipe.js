import { useCallback, useRef, useState } from "react"

import {
  canStartSwipe,
  clampSwipeOffset,
  resolveSwipeAction,
  resolveSwipeAxis,
} from "@/utils/entry-swipe"

const IDLE = { action: null, offset: 0 }

/**
 * Touch swipe on a list row. Vertical movement is left to the browser (`touch-action: pan-y` on
 * the row), so scrolling never fights the gesture; only a clear leftward drag moves the row.
 * Mouse and pen input never start a swipe, and the row menu stays the accessible alternative.
 *
 * @param {object} params
 * @param {boolean} params.enabled - Touch device, row layout and no selection mode or open menu.
 * @param {(action: string) => void} params.onCommit - Called with the action on release.
 */
const useEntrySwipe = ({ enabled, onCommit }) => {
  const gestureRef = useRef(null)
  const suppressClickRef = useRef(false)
  const [swipe, setSwipe] = useState(IDLE)

  const reset = useCallback(() => {
    gestureRef.current = null
    setSwipe((current) => (current === IDLE ? current : IDLE))
  }, [])

  const handlePointerDown = useCallback(
    (event) => {
      if (!enabled || event.pointerType !== "touch" || !event.isPrimary || !canStartSwipe(event)) {
        return
      }
      suppressClickRef.current = false
      gestureRef.current = {
        axis: "pending",
        pointerId: event.pointerId,
        rowWidth: event.currentTarget.getBoundingClientRect().width,
        startX: event.clientX,
        startY: event.clientY,
      }
    },
    [enabled],
  )

  const handlePointerMove = useCallback((event) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return
    }
    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY
    if (gesture.axis === "pending") {
      gesture.axis = resolveSwipeAxis({ dx, dy })
      if (gesture.axis === "vertical") {
        gestureRef.current = null
        return
      }
      if (gesture.axis === "pending") {
        return
      }
      // Keep receiving moves even if the finger leaves the row while dragging.
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId)
      } catch {
        // Capture is an optimisation; the gesture still ends on pointerup or cancel.
      }
    }
    const offset = clampSwipeOffset(dx, gesture.rowWidth)
    setSwipe({ action: resolveSwipeAction({ offset, rowWidth: gesture.rowWidth }), offset })
  }, [])

  const handlePointerUp = useCallback(
    (event) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return
      }
      if (gesture.axis === "horizontal") {
        // A drag is never also a tap: swallow the click that may follow the release.
        suppressClickRef.current = true
        const offset = clampSwipeOffset(event.clientX - gesture.startX, gesture.rowWidth)
        const action = resolveSwipeAction({ offset, rowWidth: gesture.rowWidth })
        if (action) {
          onCommit(action)
        }
      }
      reset()
    },
    [onCommit, reset],
  )

  const handlePointerCancel = useCallback(
    (event) => {
      if (gestureRef.current?.pointerId === event.pointerId) {
        reset()
      }
    },
    [reset],
  )

  const handleClickCapture = useCallback((event) => {
    if (!suppressClickRef.current) {
      return
    }
    suppressClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }, [])

  // Disabling mid-gesture (a menu opens, selection starts) drops the visual state at once; the
  // next pointerdown starts a fresh gesture.
  const visible = enabled ? swipe : IDLE
  return {
    isSwiping: visible.offset !== 0,
    swipeAction: visible.action,
    swipeOffset: visible.offset,
    swipeProps: enabled
      ? {
          onClickCapture: handleClickCapture,
          onPointerCancel: handlePointerCancel,
          onPointerDown: handlePointerDown,
          onPointerMove: handlePointerMove,
          onPointerUp: handlePointerUp,
        }
      : {},
  }
}

export default useEntrySwipe
