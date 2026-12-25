// Chromium takes the tap that follows a quick flick as the one that stops a fling, even where
// `touch-action` leaves the browser nothing to scroll: the touch arrives and no click follows, for
// about half a second after an ordinary flick and up to two after a fast one. Measured on Chrome 159
// on a Z Fold 8 (2026-12-25) and on Chromium on Linux; a finger that stops before it leaves never
// causes it. Cancelling the touch's moves keeps the browser from starting that fling, but only from
// the very first move: once one is let through, the rest can no longer be cancelled.

/**
 * Whether this browser is one that loses that tap: Chromium, which alone has `userAgentData`. The
 * others keep their touches as they are: WebKit reports moves of a pixel or two, and cancelling the
 * first one because it happened to be sideways would stop the page from scrolling for that touch.
 * Chromium on a phone reports the first move only once the finger is past its own touch slop.
 *
 * @param {object} [navigator] - Stands in for the browser's own in tests.
 */
export const dropsTapAfterFlick = (navigator = globalThis.navigator) =>
  Boolean(navigator && "userAgentData" in navigator)

/** Whether an element, or one of its ancestors up to the page, scrolls sideways by itself. */
export const isInHorizontalScrollable = (element) => {
  let el = element
  while (el && el !== document.body) {
    const { overflowX } = globalThis.getComputedStyle(el)
    if ((overflowX === "auto" || overflowX === "scroll") && el.scrollWidth > el.clientWidth) {
      return true
    }
    el = el.parentElement
  }
  return false
}

/**
 * Whether a touch's first move is ours: the browser's own rule for `touch-action: pan-y`, where a
 * move that is more sideways than vertical never scrolls the page.
 *
 * @param {{ dx: number, dy: number }} movement - Offset from where the finger went down.
 */
export const isSidewaysMove = ({ dx, dy }) => Math.abs(dx) > Math.abs(dy)

/**
 * Cancels the moves of one-finger touches the browser would not scroll with, so that the tap after a
 * flick is a tap. The decision is made once, on the touch's first move, and kept until the finger
 * leaves: a touch that starts by scrolling the page is never interrupted.
 *
 * @param {Element | Document} element - Where the gesture is handled.
 * @param {object} [options]
 * @param {(target: EventTarget, touch: Touch) => boolean} [options.canClaim] - Called as a finger
 *   goes down; false leaves the whole touch to the browser.
 * @param {boolean} [options.everyDirection] - For `touch-action: none`: vertical moves too.
 * @param {{ current: { claimed: boolean | null, x: number, y: number } | null }} [options.touchRef]
 *   The touch under way. A caller that removes and adds the listeners while a finger is down passes
 *   the same one each time, and the decision holds.
 * @returns {() => void} Removes the listeners.
 */
export const claimSidewaysTouches = (
  element,
  { canClaim, everyDirection = false, touchRef = { current: null } } = {},
) => {
  const handleStart = (event) => {
    const [first] = event.touches
    touchRef.current =
      event.touches.length === 1 && (canClaim?.(event.target, first) ?? true)
        ? { claimed: null, x: first.clientX, y: first.clientY }
        : null
  }

  const handleMove = (event) => {
    const touch = touchRef.current
    if (!touch || event.touches.length !== 1) {
      touchRef.current = null
      return
    }
    if (touch.claimed === null) {
      const [current] = event.touches
      touch.claimed =
        everyDirection ||
        isSidewaysMove({ dx: current.clientX - touch.x, dy: current.clientY - touch.y })
    }
    if (touch.claimed && event.cancelable) {
      event.preventDefault()
    }
  }

  const handleEnd = () => {
    touchRef.current = null
  }

  element.addEventListener("touchstart", handleStart, { passive: true })
  element.addEventListener("touchmove", handleMove, { passive: false })
  element.addEventListener("touchend", handleEnd, { passive: true })
  element.addEventListener("touchcancel", handleEnd, { passive: true })
  return () => {
    element.removeEventListener("touchstart", handleStart)
    element.removeEventListener("touchmove", handleMove)
    element.removeEventListener("touchend", handleEnd)
    element.removeEventListener("touchcancel", handleEnd)
  }
}
