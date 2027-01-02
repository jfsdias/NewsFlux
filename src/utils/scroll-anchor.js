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

// Never below `offset`, so a search that moves past the result always advances.
const nextVisible = (text, offset) => {
  let index = offset
  while (index < text.length - 1 && !text[index].trim()) {
    index += 1
  }
  return index
}

const isLowSurrogate = (unit) => unit >= 0xdc_00 && unit <= 0xdf_ff

// The box of the whole character at `offset`: half an emoji has none of its own.
const characterBox = (range, node, offset) => {
  const start = offset > 0 && isLowSurrogate(node.data.codePointAt(offset)) ? offset - 1 : offset
  range.setStart(node, start)
  range.setEnd(node, start + (node.data.codePointAt(start) > 0xff_ff ? 2 : 1))
  return range.getBoundingClientRect()
}

/**
 * The first character of the first text line that shows at least half of itself below the top edge
 * of the scroller. A block's fraction alone drifts by up to a paragraph when the text reflows; the
 * character names the sentence being read.
 *
 * @param {HTMLElement} scroller
 * @param {Element} element The block to look in, see findScrollAnchor.
 * @returns {{node: Text, offset: number, top: number} | null} `top` is the line's distance from the
 *   edge; null when the block has no text there (a photo, an empty block).
 */
export const findTextAnchor = (scroller, element) => {
  const edge = scroller.getBoundingClientRect().top
  const isBelowEdge = (box) => box.height > 0 && box.top + box.height / 2 >= edge
  const range = document.createRange()
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  // The walker shows only text nodes (NodeFilter.SHOW_TEXT), so nextNode answers Text.
  for (
    let node = /** @type {Text | null} */ (walker.nextNode());
    node;
    node = /** @type {Text | null} */ (walker.nextNode())
  ) {
    // Only single characters are measured, a dozen or so per call: the boxes of a whole text node
    // take several milliseconds in a code block of thousands of lines.
    const last = node.data.trimEnd().length - 1
    if (last < 0 || !isBelowEdge(characterBox(range, node, last))) {
      continue
    }
    // Lines only go down within a text node, so the first character past the edge can be halved to.
    // Collapsed spaces have no box: the next visible character stands for them.
    let low = 0
    let high = last
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      const visible = nextVisible(node.data, middle)
      if (isBelowEdge(characterBox(range, node, visible))) {
        high = middle
      } else {
        low = visible + 1
      }
    }
    low = nextVisible(node.data, low)
    const box = characterBox(range, node, low)
    return isBelowEdge(box) ? { node, offset: low, top: box.top - edge } : null
  }
  return null
}

/**
 * The scrollTop that puts the anchored character's line back where it was, or null when the text
 * is gone (the article was rendered again) or has no box.
 *
 * @param {HTMLElement} scroller
 * @param {{node: Text, offset: number, top: number} | null} anchor
 * @returns {number | null}
 */
export const getTextAnchoredScrollTop = (scroller, anchor) => {
  if (!anchor?.node.isConnected || anchor.offset >= anchor.node.length) {
    return null
  }
  const box = characterBox(document.createRange(), anchor.node, anchor.offset)
  return box.height > 0
    ? scroller.scrollTop + box.top - scroller.getBoundingClientRect().top - anchor.top
    : null
}
