/**
 * Picks the block that crosses the top edge of a scroll container (the first one that ends below
 * it) and how far through it the edge is, so the same spot can be found again after a reflow.
 *
 * @param {HTMLElement} scroller
 * @param {string} selector Blocks inside the scroller that can anchor the position.
 * @returns {{element: Element, fraction: number} | null}
 */
export const findScrollAnchor = (scroller, selector) => {
  const { top } = scroller.getBoundingClientRect()
  for (const element of scroller.querySelectorAll(selector)) {
    const box = element.getBoundingClientRect()
    if (box.height > 0 && box.bottom > top) {
      return { element, fraction: Math.min(1, Math.max(0, (top - box.top) / box.height)) }
    }
  }
  return null
}

/**
 * The scrollTop that puts the anchor back at the top edge of the container.
 *
 * @param {HTMLElement} scroller
 * @param {{element: Element, fraction: number}} anchor
 * @returns {number}
 */
export const getAnchoredScrollTop = (scroller, { element, fraction }) => {
  const box = element.getBoundingClientRect()
  return scroller.scrollTop + box.top - scroller.getBoundingClientRect().top + fraction * box.height
}
