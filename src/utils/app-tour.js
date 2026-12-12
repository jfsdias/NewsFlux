/**
 * The first-run quick tour: three short steps, shown once per device on touch screens, never over
 * the reader. Pure rules; the component wires them to the stores.
 */

export const APP_TOUR_STEPS = Object.freeze(["swipe", "hold", "settings"])

/**
 * Whether the tour opens by itself now: not seen yet on this device, a touch screen (its first
 * step is a touch gesture) and no story open, so it never covers reading.
 *
 * @param {{ seen: boolean, coarsePointer: boolean, readerOpen: boolean }} state
 */
export const shouldAutoOpenAppTour = ({ coarsePointer, readerOpen, seen }) =>
  !seen && Boolean(coarsePointer) && !readerOpen

/** The step index after `delta` (±1), clamped; null past the last step (the tour is done). */
export const stepAfter = (index, delta) => {
  const next = index + delta
  if (next >= APP_TOUR_STEPS.length) {
    return null
  }
  return Math.max(0, next)
}

/** Localisation key of the swipe step's text, which follows the swipe sides setting. */
export const getSwipeStepBodyKey = (swapped) =>
  swapped ? "app_tour.swipe_body_swapped" : "app_tour.swipe_body"
