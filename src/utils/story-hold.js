// Hold-to-summarize on a Catch up card (the lead or a secondary story): the timing rules of one
// press, with the long-press tracker injected so they can be tested. Pure of React: useStoryHold
// wraps createStoryHold.
//
// A card's hold follows the same rule as the reader's (isReaderHoldEnabled in
// hold-to-summarize.js): a hold only ever opens a summary, so it exists only while the story can
// be summarized — AI enabled in the build and a provisioned API key in this session. Without
// that, a held finger on a card is just a held finger: no hold, no sheet, no error.
import isArticleIntelligenceEnabled from "./article-intelligence-feature.js" // eslint-disable-line import/extensions
import { hasProvisionedApiKey } from "./auth.js" // eslint-disable-line import/extensions
import { startLongPress } from "./long-press.js" // eslint-disable-line import/extensions

import { deviceIntelligenceState } from "@/store/nativeAppState"

export const HOLD_TO_SUMMARIZE_MS = 500
export const HOLD_TOLERANCE_PX = 10

// Whether stories can be summarized at all right now (a Catch up card, not the reader's open
// article): AI on in the build and a provisioned API key — the same rule behind the AI &
// Summaries tab (isAiSummariesTabAvailable).
export const canSummarizeStories = (auth) =>
  (isArticleIntelligenceEnabled() && hasProvisionedApiKey(auth)) ||
  deviceIntelligenceState.get().summarize

// Whether a card listens for a hold at all.
export const isStoryHoldEnabled = ({ canSummarize }) => canSummarize === true

/**
 * Press handling for one story card: a hold of 500 ms without moving opens the summary; the click
 * that ends a hold is swallowed so it does not also open the story. A hold that begins with a
 * text selection under way yields to it. With `isEnabled()` false, pointer down never starts a
 * hold.
 *
 * @param {{
 *   isEnabled?: () => boolean,
 *   onSummarize: () => void,
 *   startLongPressImpl?: typeof startLongPress,
 * }} options
 */
export const createStoryHold = ({
  isEnabled = () => true,
  onSummarize,
  startLongPressImpl = startLongPress,
}) => {
  let hold = null
  let fired = false

  const cancel = () => {
    hold?.cancel()
    hold = null
  }

  return {
    onClickCapture: (event) => {
      if (fired) {
        fired = false
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onContextMenu: (event) => event.preventDefault(),
    onPointerCancel: cancel,
    onPointerDown: (event) => {
      fired = false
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
          fired = true
          onSummarize()
        },
      })
    },
    onPointerMove: (event) => hold?.move(event.clientX, event.clientY),
    onPointerUp: cancel,
    cancel,
  }
}
