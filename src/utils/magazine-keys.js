import { isRightToLeftBrowsing } from "./content-browsing-direction.js" // eslint-disable-line import/extensions

/**
 * Catch up's page-turn keys and swipes. They follow the same rules as the rest of the app
 * (hotkeys-schema.js, Content.jsx): J advances and K goes back in every browsing direction, and the
 * horizontal arrows and swipes follow contentBrowsingDirection, so in RTL browsing left/right
 * swap — left advances, a swipe right turns forward. Pure functions: the view reads the settings
 * and applies the returned action.
 */

// The event key as the switch compares it: single characters lowercased ("J" -> "j").
export const normalizeEventKey = (event) =>
  event.key.length === 1 ? event.key.toLowerCase() : event.key

/**
 * Maps a key to a page action ("next", "previous", "summarize", "undo"), or null when the key
 * does nothing in Catch up.
 *
 * @param {string} key normalized event key
 * @param {string} contentBrowsingDirection the "contentBrowsingDirection" setting
 * @returns {"next" | "previous" | "summarize" | "undo" | null}
 */
export const resolveTurnKeyAction = (key, contentBrowsingDirection) => {
  const rightToLeft = isRightToLeftBrowsing(contentBrowsingDirection)
  switch (key) {
    case "ArrowLeft": {
      return rightToLeft ? "next" : "previous"
    }
    case "ArrowRight": {
      return rightToLeft ? "previous" : "next"
    }
    case "PageUp": {
      return "previous"
    }
    case "PageDown": {
      return "next"
    }
    case "j": {
      return "next"
    }
    case "k": {
      return "previous"
    }
    case "s": {
      return "summarize"
    }
    case "z": {
      return "undo"
    }
    default: {
      return null
    }
  }
}

/**
 * A horizontal swipe turns the page like the arrow pointing the same way: in LTR browsing a
 * swipe left advances; in RTL browsing a swipe right does.
 *
 * @param {number} deltaX horizontal pointer travel in pixels
 * @param {string} contentBrowsingDirection the "contentBrowsingDirection" setting
 * @returns {"next" | "previous" | null}
 */
export const resolveSwipeTurnAction = (deltaX, contentBrowsingDirection) => {
  if (deltaX === 0) {
    return null
  }
  const swipeLeft = deltaX < 0
  if (isRightToLeftBrowsing(contentBrowsingDirection)) {
    return swipeLeft ? "previous" : "next"
  }
  return swipeLeft ? "next" : "previous"
}
