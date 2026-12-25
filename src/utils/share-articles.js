// eslint-disable-next-line import/extensions -- Node ESM tests require the explicit extension.
import { getSafeExternalUrl } from "./url.js"

const oneLine = (title) => (typeof title === "string" ? title.replaceAll(/\s+/g, " ").trim() : "")

/**
 * What the system share sheet gets for the selected stories: one story as a link, several as one
 * text with a title and a link each.
 *
 * @param {{ title?: string, url?: string }[]} articles In the order they are sent.
 * @param {(count: number) => string} titleOf The subject for several stories ("3 stories").
 * @returns {{ title: string, url?: string, text?: string } | null}
 */
const buildShareContent = (articles, titleOf) => {
  const seenUrls = new Set()
  const items = []
  for (const article of articles) {
    const title = oneLine(article.title)
    const url = getSafeExternalUrl(article.url)
    if ((!title && !url) || seenUrls.has(url)) {
      continue
    }
    if (url) {
      seenUrls.add(url)
    }
    items.push({ title, url })
  }
  if (items.length === 0) {
    return null
  }
  if (items.length === 1 && items[0].url) {
    return { title: items[0].title, url: items[0].url }
  }
  return {
    title: items.length === 1 ? items[0].title : titleOf(items.length),
    text: items.map(({ title, url }) => [title, url].filter(Boolean).join("\n")).join("\n\n"),
  }
}

export default buildShareContent
