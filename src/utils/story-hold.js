// Hold-to-summarize on a Catch up card (the lead or a secondary story): the timing rules of one
// press, with the long-press tracker injected so they can be tested. Pure of React: useStoryHold
// wraps createStoryHold.
//
// A card's hold follows the same rule as the reader's (isReaderHoldEnabled in
// hold-to-summarize.js): a hold only ever opens a summary, so it exists only where the summary's
// sheet does. Without that, a held finger on a card is just a held finger: no hold, no sheet, no
// error.
import { startLongPress } from "./long-press.js" // eslint-disable-line import/extensions

const HOLD_TO_SUMMARIZE_MS = 500
const HOLD_TOLERANCE_PX = 10
// How long after a fired hold's release its click is still swallowed.
const CLICK_AFTER_HOLD_MS = 400

/**
 * Press handling for one story card: a hold of 500 ms without moving opens the summary; the click
 * that ends a hold is swallowed wherever it lands: on the card it would open the story, on the sheet
 * that has just come up under the finger it would close it. A hold that begins with a
 * text selection under way yields to it. With `isEnabled()` false, pointer down never starts a
 * hold.
 *
 * @param {{
 *   isEnabled?: () => boolean,
 *   onSummarize: () => void,
 *   root?: EventTarget,
 *   startLongPressImpl?: typeof startLongPress,
 * }} options
 */
export const createStoryHold = ({
  isEnabled = () => true,
  onSummarize,
  root = globalThis,
  startLongPressImpl = startLongPress,
}) => {
  let hold = /** @type {ReturnType<typeof startLongPress> | null} */ (null)
  let releaseTimer = /** @type {ReturnType<typeof setTimeout> | null} */ (null)

  // On the window: once the sheet is up, a mouse lets go over it, not over the card, and may do so
  // outside the page, where no click follows.
  const listen = (method) => {
    root[method]("click", swallow, { capture: true })
    root[method]("pointerup", release, { capture: true })
    root[method]("pointercancel", release, { capture: true })
  }
  const stopSwallowing = () => {
    // clearTimeout(null) is a no-op; the cast only satisfies the timer overloads.
    clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (releaseTimer))
    listen("removeEventListener")
  }
  const swallow = (event) => {
    event.preventDefault()
    event.stopPropagation()
    stopSwallowing()
  }
  const release = (event) => {
    if (event.isPrimary === false) {
      return
    }
    // No click follows a press the browser took over.
    if (event.type === "pointercancel") {
      stopSwallowing()
    } else {
      releaseTimer = setTimeout(stopSwallowing, CLICK_AFTER_HOLD_MS)
    }
  }
  const cancel = () => {
    hold?.cancel()
    hold = null
  }

  return {
    onContextMenu: (event) => event.preventDefault(),
    onPointerCancel: cancel,
    onPointerDown: (event) => {
      cancel()
      // A second finger calls the hold off, and leaves the first one's click to be swallowed.
      if (event.isPrimary === false) {
        return
      }
      stopSwallowing()
      if (!isEnabled() || event.button !== 0 || event.target.closest("button")) {
        return
      }
      hold = startLongPressImpl({
        delayMs: HOLD_TO_SUMMARIZE_MS,
        tolerance: HOLD_TOLERANCE_PX,
        x: event.clientX,
        y: event.clientY,
        onLongPress: () => {
          if (globalThis.getSelection?.()?.toString()) {
            return
          }
          listen("addEventListener")
          onSummarize()
        },
      })
    },
    onPointerMove: (event) => hold?.move(event.clientX, event.clientY),
    onPointerUp: cancel,
    dispose: () => {
      cancel()
      stopSwallowing()
    },
  }
}
