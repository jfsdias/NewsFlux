// A reason in words the reader can check. The rules look at a title without case or accents; the
// screen shows those words the way the title writes them.

import { fold } from "./detect.js" // eslint-disable-line import/extensions

const EDGES = /^[\s"“”'‘’«»(),.:;!?–—-]+|[\s"“”'‘’«»(),.:;!?–—-]+$/gu

/** The shortest run of words in `title` that holds the folded `value`, or `value` itself. */
export const originalWords = (title, value) => {
  const words = String(title ?? "")
    .split(/\s+/u)
    .filter(Boolean)
  for (let size = 1; size <= words.length; size += 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      const run = words.slice(start, start + size).join(" ")
      if (fold(run).includes(value)) {
        return run.replaceAll(EDGES, "")
      }
    }
  }
  return value
}

/** @returns {string} one reason of a verdict (./verdict.js) in the reader's language. */
export const describeReason = ({ code, count, value }, entry, polyglot) =>
  polyglot.t(`not_news.reasons.${code}`, {
    smart_count: count,
    value: code === "title" ? originalWords(entry.title, value) : value,
  })
