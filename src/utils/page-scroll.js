/** Bubbles to the list from what the app is about to scroll. */
export const PAGE_SCROLL_EVENT = "newsflux:page-scroll"

// What the reader does to scroll; each comes before the scroll itself.
export const SCROLL_INPUTS = ["wheel", "touchmove", "pointerdown", "keydown"]

/**
 * Says that the scroll that follows is the app's, not the reader's: a list that marks what the
 * reader scrolls past does not count it.
 *
 * @param {Element | null | undefined} element - The list, or something in it.
 */
export const announcePageScroll = (element) =>
  element?.dispatchEvent(new CustomEvent(PAGE_SCROLL_EVENT, { bubbles: true }))
