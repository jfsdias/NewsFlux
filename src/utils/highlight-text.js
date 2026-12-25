import { NOT_ARTICLE_TEXT } from "@/utils/text-position"

// Footnotes replaced by a button, the list of attachments and the notices of a translation are in
// the body of the story, but they are not its words.
const NOT_QUOTABLE = [
  NOT_ARTICLE_TEXT,
  ".littlefoot",
  ".littlefoot--print",
  ".article-enclosures",
  ".article-translation-pending",
].join(",")

const BLOCKS =
  "address, article, aside, blockquote, dd, div, dl, dt, figcaption, figure, h1, h2, h3, h4, h5, h6, li, ol, p, pre, section, table, td, th, tr, ul"

const CONTEXT_LENGTH = 32

/** Whether a selection inside this node can hold words of the story. */
export const isQuotable = (node) => {
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
  return !element?.closest(NOT_QUOTABLE)
}

const isSpace = (character) => /\s/u.test(character)

/**
 * The words of the story on screen and where each character is in the page. Runs of spaces count as
 * one and blocks are kept apart by a line break, so a passage reads the same however the story was
 * marked up (the feed's version, the fetched original).
 *
 * @param {Element} body
 */
export const readArticleText = (body) => {
  const walker = document.createTreeWalker(
    body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return NodeFilter.FILTER_ACCEPT
      }
      const element = /** @type {Element} */ (node)
      if (element.matches(NOT_QUOTABLE)) {
        return NodeFilter.FILTER_REJECT
      }
      return element.tagName === "BR" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    },
  )
  let text = ""
  let gap = ""
  /** @type {Element | null} */
  let previousBlock = null
  /** @type {(Text | null)[]} */
  const nodes = []
  /** @type {number[]} */
  const offsets = []
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.nodeType !== Node.TEXT_NODE) {
      gap = "\n"
      continue
    }
    const { data } = /** @type {Text} */ (node)
    const block = node.parentElement?.closest(BLOCKS) ?? null
    if (block !== previousBlock) {
      gap = "\n"
      previousBlock = block
    }
    // Offsets are UTF-16 units, as a Range counts them: an emoji is two.
    // eslint-disable-next-line unicorn/no-for-loop -- see above
    for (let offset = 0; offset < data.length; offset += 1) {
      const character = data[offset]
      if (isSpace(character)) {
        gap ||= " "
        continue
      }
      if (gap && text) {
        text += gap
        nodes.push(null)
        offsets.push(0)
      }
      gap = ""
      text += character
      nodes.push(/** @type {Text} */ (node))
      offsets.push(offset)
    }
  }
  return { text, nodes, offsets }
}

/** Break or space, a passage is the same: `text` with every gap as a space, of the same length. */
const flatten = (text) => text.replaceAll("\n", " ")

/**
 * What a selection says, for `findHighlightRange` to find it again; null when it holds none of the
 * story's words.
 *
 * @param {ReturnType<typeof readArticleText>} articleText
 * @param {Range} range
 */
export const describeRange = ({ nodes, offsets, text }, range) => {
  /** @type {Text | null} */
  let current = null
  let from = 0
  let to = 0
  let start = -1
  let end = -1
  for (const [index, node] of nodes.entries()) {
    if (!node) {
      continue
    }
    if (node !== current) {
      current = node
      const isInside = range.intersectsNode(node)
      from = node === range.startContainer ? range.startOffset : 0
      to = isInside ? (node === range.endContainer ? range.endOffset : node.length) : 0
    }
    if (offsets[index] >= from && offsets[index] < to) {
      start = start === -1 ? index : start
      end = index + 1
    }
  }
  return start === -1
    ? null
    : {
        quote: text.slice(start, end),
        prefix: text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
        suffix: text.slice(end, end + CONTEXT_LENGTH),
        position: start,
      }
}

const countEqual = (a, b, at) => {
  let count = 0
  while (count < Math.min(a.length, b.length) && at(a, count) === at(b, count)) {
    count += 1
  }
  return count
}
const fromStart = (text, index) => text[index]
const fromEnd = (text, index) => text.at(-1 - index)

/**
 * The passage in the story on screen, or null when the story no longer says it. Among equal passages
 * the one with the same words around it is taken, then the one nearest to where it was.
 *
 * @param {ReturnType<typeof readArticleText>} articleText
 * @param {{ quote: string, prefix: string, suffix: string, position: number }} highlight
 * @returns {Range | null}
 */
export const findHighlightRange = ({ nodes, offsets, text }, highlight) => {
  const flat = flatten(text)
  const quote = flatten(highlight.quote)
  const prefix = flatten(highlight.prefix)
  const suffix = flatten(highlight.suffix)
  /** @type {{ context: number, distance: number, end: number, start: number } | null} */
  let best = null
  for (let start = flat.indexOf(quote); start !== -1; start = flat.indexOf(quote, start + 1)) {
    const end = start + quote.length
    const context =
      countEqual(flat.slice(Math.max(0, start - prefix.length), start), prefix, fromEnd) +
      countEqual(flat.slice(end, end + suffix.length), suffix, fromStart)
    const distance = Math.abs(start - highlight.position)
    if (!best || context > best.context || (context === best.context && distance < best.distance)) {
      best = { context, distance, end, start }
    }
  }
  const first = best ? nodes[best.start] : null
  const last = best ? nodes[best.end - 1] : null
  if (!best || !first || !last) {
    return null
  }
  const range = document.createRange()
  range.setStart(first, offsets[best.start])
  range.setEnd(last, offsets[best.end - 1] + 1)
  return range
}
