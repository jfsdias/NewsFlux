// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { WINDOW_CLASSES } from "./window-class.js"

/**
 * The reader's bottom action bar (previous, next, star, share, open original) exists only on the
 * compact window class, where it takes the slot the compact bottom navigation leaves while an
 * article is open. Wider layouts keep the top bar.
 *
 * @param {string} windowClass
 * @returns {boolean}
 */
export const shouldShowReaderActionBar = (windowClass) => windowClass === WINDOW_CLASSES.COMPACT

/**
 * Whether the top bar still carries the previous/next arrows. Compact windows move them to the
 * bottom bar; below the medium breakpoint the swipe gesture replaces them when it is enabled.
 *
 * @param {{ windowClass: string, isBelowMedium: boolean, enableSwipeGesture: boolean }} params
 * @returns {boolean}
 */
export const shouldShowTopNavigation = ({ enableSwipeGesture, isBelowMedium, windowClass }) =>
  !shouldShowReaderActionBar(windowClass) && !(isBelowMedium && enableSwipeGesture)

/**
 * Orders previous/next for the browsing direction and resolves which one is disabled.
 *
 * @param {{ canNavigateNext: boolean, canNavigatePrevious: boolean, isResolving: boolean, isRightToLeft: boolean }} params
 * @returns {Array<{ key: "previous" | "next", disabled: boolean }>} Items in visual order.
 */
export const resolveReaderNavigationItems = ({
  canNavigateNext,
  canNavigatePrevious,
  isResolving,
  isRightToLeft,
}) => {
  const previous = { key: "previous", disabled: !canNavigatePrevious || isResolving }
  const next = { key: "next", disabled: !canNavigateNext || isResolving }
  return isRightToLeft ? [next, previous] : [previous, next]
}

/**
 * Slots of the compact thumb bar, in visual order: Back first (the most frequent exit), the two
 * article steps, Star, Summarize when this article can be summarized, and More last. Text settings
 * live inside More. Previous/Next swap places for right-to-left browsing, like everywhere else.
 * Six slots still leave every target well above 44px at the narrowest compact width (466px).
 *
 * @param {{ isRightToLeft: boolean, canSummarize?: boolean }} params
 * @returns {Array<"back" | "previous" | "next" | "star" | "summarize" | "more">}
 */
export const resolveReaderBarOrder = ({ canSummarize = false, isRightToLeft }) => [
  "back",
  ...(isRightToLeft ? ["next", "previous"] : ["previous", "next"]),
  "star",
  ...(canSummarize ? ["summarize"] : []),
  "more",
]

const copyWithSelection = (text, doc) => {
  const field = doc.createElement("textarea")
  field.value = text
  field.setAttribute("readonly", "")
  field.style.position = "fixed"
  field.style.opacity = "0"
  doc.body.append(field)
  field.select()
  try {
    return Boolean(doc.execCommand?.("copy"))
  } finally {
    field.remove()
  }
}

/**
 * Copies text with the async Clipboard API, falling back to a hidden selection copy where the API
 * is missing or refuses (non-secure contexts, older WebKit).
 *
 * @param {string} text
 * @param {{ navigator?: Navigator, document?: Document }} [env]
 * @returns {Promise<boolean>} True when the text reached the clipboard.
 */
export const copyTextToClipboard = async (
  text,
  { document: doc = globalThis.document, navigator: nav = globalThis.navigator } = {},
) => {
  if (typeof text !== "string" || text === "") {
    return false
  }
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the selection-based copy.
    }
  }
  try {
    return doc?.body ? copyWithSelection(text, doc) : false
  } catch {
    return false
  }
}
