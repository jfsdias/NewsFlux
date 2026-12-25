import { findTextAnchor, getTextAnchoredScrollTop } from "@/utils/scroll-anchor"

// Parts of a rendered article that are not its text. A code block counts line numbers and controls
// that only appear once its full version loads, so nothing inside one is counted.
export const NOT_ARTICLE_TEXT = "button, .code-block-container, .deferred-code-block, .plyr"

/**
 * The text of the article, in reading order.
 *
 * @param {Element} body
 * @returns {Generator<Text>}
 */
function* readText(body) {
  const walker = document.createTreeWalker(
    body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return NodeFilter.FILTER_ACCEPT
      }
      return /** @type {Element} */ (node).matches(NOT_ARTICLE_TEXT)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_SKIP
    },
  )
  while (walker.nextNode()) {
    yield /** @type {Text} */ (walker.currentNode)
  }
}

/**
 * How many characters of the article come before this one, or null when it is not in its text.
 *
 * @param {Element} body
 * @param {{node: Text, offset: number}} spot
 * @returns {number | null}
 */
export const getTextPosition = (body, { node, offset }) => {
  let before = 0
  for (const text of readText(body)) {
    if (text === node) {
      return before + offset
    }
    before += text.length
  }
  return null
}

/**
 * The text node and offset of the character with that many characters before it.
 *
 * @param {Element} body
 * @param {number} position
 * @returns {{node: Text, offset: number} | null}
 */
const findTextAt = (body, position) => {
  let before = 0
  for (const node of readText(body)) {
    if (position < before + node.length) {
      return { node, offset: position - before }
    }
    before += node.length
  }
  return null
}

/**
 * The line being read: the first one under the top edge of the scroller, as its place in the text
 * and its distance from the edge. Unlike a distance in pixels it means the same place on another
 * screen, in another text size, and before the photos above it have loaded.
 *
 * @param {HTMLElement} scroller
 * @param {Element | null} body
 * @returns {{text: number, gap: number} | null} null above the article's text, or without any.
 */
export const findReadingLine = (scroller, body) => {
  if (!body || body.getBoundingClientRect().top > scroller.getBoundingClientRect().top) {
    return null
  }
  const anchor = findTextAnchor(scroller, body)
  if (!anchor) {
    return null
  }
  const text = getTextPosition(body, anchor)
  return text === null ? null : { text, gap: Math.round(anchor.top) }
}

/**
 * The scrollTop that puts the saved line back at its distance from the edge, or null when the text
 * has no such place.
 *
 * @param {HTMLElement} scroller
 * @param {Element | null} body
 * @param {{text: number, gap: number}} line
 * @returns {number | null}
 */
export const getReadingLineScrollTop = (scroller, body, { gap, text }) => {
  const spot = body && findTextAt(body, text)
  return spot ? getTextAnchoredScrollTop(scroller, { ...spot, top: gap }) : null
}
