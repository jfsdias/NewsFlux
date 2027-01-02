export const LONG_PRESS_DELAY_MS = 450
export const LONG_PRESS_MOVE_TOLERANCE_PX = 8

/**
 * Tracks one press until it either becomes a long press or is abandoned. A press that travels
 * further than the tolerance is a scroll or swipe, so it cancels without firing.
 *
 * @param {{
 *   x: number, y: number,
 *   onLongPress: (point: { x: number, y: number }) => void,
 *   delayMs?: number, tolerance?: number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 * }} params
 * @returns {{ move: (x: number, y: number) => void, cancel: () => void, isPending: () => boolean, hasFired: () => boolean }}
 */
export const startLongPress = ({
  clearTimer = globalThis.clearTimeout,
  delayMs = LONG_PRESS_DELAY_MS,
  onLongPress,
  setTimer = globalThis.setTimeout,
  tolerance = LONG_PRESS_MOVE_TOLERANCE_PX,
  x,
  y,
}) => {
  let last = { x, y }
  let timer = /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  let fired = false

  const cancel = () => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  timer = setTimer(() => {
    timer = null
    fired = true
    onLongPress(last)
  }, delayMs)

  return {
    cancel,
    hasFired: () => fired,
    isPending: () => timer !== null,
    move: (nextX, nextY) => {
      last = { x: nextX, y: nextY }
      if (timer !== null && Math.hypot(nextX - x, nextY - y) > tolerance) {
        cancel()
      }
    },
  }
}
