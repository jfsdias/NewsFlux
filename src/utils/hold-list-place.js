// Keeps a noted headline at its height while a virtualized list measures the rows around it, after
// the phone folded or a tab came back (`@/utils/fold-place`).

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { putBack } from "./fold-place.js"
import { announcePageScroll, SCROLL_INPUTS } from "./page-scroll.js"
/* eslint-enable import/extensions */

// After a fold the new rows and their photos are measured over some frames.
const HOLD_FRAMES = 30
const HOLD_RETRY = 6
const PLACED_FRAMES = 2
// On a slow phone the frames are long: nobody waits for the last of them.
const PLACED_MS = 400

export const requestFrame = (callback) =>
  typeof globalThis.requestAnimationFrame === "function"
    ? globalThis.requestAnimationFrame(callback)
    : globalThis.setTimeout(callback, 0)

export const cancelFrame = (frameId) => {
  if (typeof globalThis.cancelAnimationFrame === "function") {
    globalThis.cancelAnimationFrame(frameId)
  } else {
    globalThis.clearTimeout(frameId)
  }
}

/**
 * Returns what ends the hold. `showEntry` has the virtualizer jump to the story's row, and `keepEntry`
 * to the height it has now. `onPlaced` is told once the headline stays put, or after a moment at most,
 * and at the end.
 */
export const holdListPlace = (place, { getScroller, showEntry, keepEntry, onPlaced }) => {
  const hold = new AbortController()
  const { signal } = hold
  place.isMoving = true
  place.isHeld = true
  // What the reader does next ends it.
  for (const input of SCROLL_INPUTS) {
    globalThis.addEventListener(input, () => hold.abort(), { passive: true, signal })
  }
  /** @type {ReturnType<typeof requestFrame> | undefined} */
  let frame
  let frames = 0
  let still = 0
  const startedAt = performance.now()
  signal.addEventListener("abort", () => {
    cancelFrame(frame)
    place.isMoving = false
    onPlaced?.()
  })
  const step = () => {
    const scroller = getScroller()
    frames += 1
    if (frames === HOLD_FRAMES) {
      hold.abort()
      return
    }
    if (performance.now() - startedAt > PLACED_MS) {
      onPlaced?.()
    }
    // The rows can be laid out again after the jump to the story (a page's height changed).
    const from = scroller.scrollTop
    if (putBack(scroller, place)) {
      // Rows measured after a jump still move it: placed once it stays put.
      if (Math.abs(scroller.scrollTop - from) < 1) {
        still += 1
      } else {
        still = 0
        // The virtualizer repeats its last jump for each row it measures, also after the list is
        // seen: that one went to the row's top, this one comes here.
        keepEntry(place.entryId)
        putBack(scroller, place)
      }
      if (still === PLACED_FRAMES) {
        onPlaced?.()
      }
    } else if (frames % HOLD_RETRY === 0) {
      announcePageScroll(scroller)
      showEntry(place.entryId)
    }
    frame = requestFrame(step)
  }
  frame = requestFrame(step)
  return hold
}
