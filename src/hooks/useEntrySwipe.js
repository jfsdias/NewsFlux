import { useCallback, useRef, useState } from "react"

import useSidewaysTouchClaim from "@/hooks/useSidewaysTouchClaim"
import { haptic } from "@/platform/bridge"
import {
  canStartSwipe,
  clampSwipeOffset,
  computeSwipeVelocity,
  decideSwipe,
  resolveArmedSwipeAction,
  resolveSwipeAxis,
} from "@/utils/entry-swipe"

// The same touches a swipe may start from: the screen edges stay with the system.
const canClaimTouch = (_target, touch) => canStartSwipe(touch, globalThis.innerWidth)

const IDLE = { action: null, offset: 0 }
// Samples kept for the release speed: a few frames are enough.
const MAX_SAMPLES = 6

/**
 * Touch swipe on a list row, both ways. Vertical movement is left to the browser (`touch-action:
 * pan-y` on the row), so scrolling and pull-to-refresh never fight the gesture; only a clear
 * horizontal drag that starts away from the screen edges moves the row. Mouse and pen input never
 * start a swipe, and the row menu stays the accessible alternative for both actions.
 *
 * @param {object} params
 * @param {boolean} params.enabled - Touch device, row layout and no selection mode or open menu.
 * @param {boolean} [params.swapped] - A swipe left saves for later (and right marks read).
 * @param {(action: string) => void} params.onCommit - Called with the action on release.
 */
const useEntrySwipe = ({ enabled, onCommit, swapped = false }) => {
  const gestureRef = useRef(null)
  const suppressClickRef = useRef(false)
  const [swipe, setSwipe] = useState(IDLE)
  // A tap right after a flick over the row is a tap (see `claimSidewaysTouches`).
  const claimRef = useSidewaysTouchClaim({ canClaim: canClaimTouch, enabled })

  const reset = useCallback(() => {
    gestureRef.current = null
    setSwipe((current) => (current === IDLE ? current : IDLE))
  }, [])

  const handlePointerDown = useCallback(
    (event) => {
      if (
        !enabled ||
        event.pointerType !== "touch" ||
        !event.isPrimary ||
        !canStartSwipe(event, globalThis.innerWidth)
      ) {
        return
      }
      suppressClickRef.current = false
      gestureRef.current = {
        axis: "pending",
        pointerId: event.pointerId,
        rowWidth: event.currentTarget.getBoundingClientRect().width,
        samples: [{ t: event.timeStamp, x: event.clientX }],
        startX: event.clientX,
        startY: event.clientY,
      }
    },
    [enabled],
  )

  const handlePointerMove = useCallback(
    (event) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return
      }
      const dx = event.clientX - gesture.startX
      const dy = event.clientY - gesture.startY
      gesture.samples.push({ t: event.timeStamp, x: event.clientX })
      if (gesture.samples.length > MAX_SAMPLES) {
        gesture.samples.shift()
      }
      if (gesture.axis === "pending") {
        gesture.axis = resolveSwipeAxis({ dx, dy })
        if (gesture.axis === "vertical") {
          gestureRef.current = null
          return
        }
        if (gesture.axis === "pending") {
          return
        }
        // A text selection in progress is never turned into a swipe.
        if (globalThis.getSelection?.()?.toString()) {
          gestureRef.current = null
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
      const action = resolveArmedSwipeAction({ offset, swapped })
      // A tick as the release starts to count, like the system's own rows.
      if (action !== gesture.armedAction) {
        gesture.armedAction = action
        if (action) {
          haptic("selection")
        }
      }
      setSwipe({ action, offset })
    },
    [swapped],
  )

  const handlePointerUp = useCallback(
    (event) => {
      const gesture = gestureRef.current
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return
      }
      if (gesture.axis === "horizontal") {
        // A drag is never also a tap: swallow the click that may follow the release.
        suppressClickRef.current = true
        gesture.samples.push({ t: event.timeStamp, x: event.clientX })
        const action = decideSwipe({
          dx: clampSwipeOffset(event.clientX - gesture.startX, gesture.rowWidth),
          dy: event.clientY - gesture.startY,
          swapped,
          velocity: computeSwipeVelocity(gesture.samples),
        })
        if (action) {
          onCommit(action)
        }
      }
      reset()
    },
    [onCommit, reset, swapped],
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
          ref: claimRef,
        }
      : {},
  }
}

export default useEntrySwipe
