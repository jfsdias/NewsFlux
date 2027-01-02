/** What the phone app's native player reads aloud (SpeechItem in docs/native-bridge.md). */
import { buildSpeechQueue } from "@/utils/article-speech"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"

const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, figcaption, blockquote"
const MAX_ITEMS = 12

/** The article's paragraphs, one text each: no code, and nothing read twice. */
export const readableBlocks = (root) =>
  [...root.querySelectorAll(BLOCK_SELECTOR)]
    .filter((element) => !element.closest("pre") && !element.querySelector(BLOCK_SELECTOR))
    .map((element) => element.textContent ?? "")

/** Feed HTML as an inert document: nothing in it runs or loads. */
export const parseFeedHtml = (html) => new DOMParser().parseFromString(html ?? "", "text/html").body

export const htmlToText = (html) => {
  const body = parseFeedHtml(html)
  for (const element of body.querySelectorAll("script, style, pre, figure, table")) {
    element.remove()
  }
  return body.textContent ?? ""
}

/**
 * @param {Object} entry
 * @param {{ blocks?: string[], lang?: string, untitled?: string }} [options]
 */
export const toSpeechItem = (entry, { blocks, lang = "", untitled = "" } = {}) => {
  const title = getEditorialTitle(entry, untitled)
  let texts = blocks
  if (!texts) {
    const body = parseFeedHtml(entry.content)
    texts = readableBlocks(body)
    if (texts.every((text) => text.trim() === "")) {
      texts = [body.textContent ?? ""]
    }
  }
  const { queue } = buildSpeechQueue([title, ...texts])
  return {
    entryId: Number(entry.id),
    title,
    source: entry.feed?.title ?? "",
    image: /^https:/iu.test(entry.coverSource ?? "") ? entry.coverSource : "",
    lang,
    chunks: queue,
  }
}

export const toSpeechItems = (entries, options) =>
  entries
    .slice(0, MAX_ITEMS)
    .map((entry) => toSpeechItem(entry, options))
    .filter((item) => item.chunks.length > 0)
