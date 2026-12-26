import { useStore } from "@nanostores/react"
import { useMemo } from "react"

import { excerptLinesBySourceState } from "@/store/settingsState"
import { getExcerptLinesChoice } from "@/utils/excerpt-lines"

const NAMED_HTML_ENTITIES = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
}

const extractTextFromHtml = (html) => {
  if (!html) {
    return ""
  }

  return html
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll(/&#(\d+);/g, (match, digits) => {
      const codePoint = Number(digits)
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10_ff_ff
        ? String.fromCodePoint(codePoint)
        : match
    })
    .replaceAll(/&([a-z]+);/g, (_match, entity) => NAMED_HTML_ENTITIES[entity] ?? "")
    .trim()
}

/** The excerpt is one sentence; a source given three lines or more shows the ones after it too. */
const useEntryExcerpt = ({ content, feed, feed_id: feedId, previewLongText, previewText }) => {
  const lines = getExcerptLinesChoice(useStore(excerptLinesBySourceState), feedId ?? feed?.id)
  const isLong = lines > 2 && previewLongText?.length > previewText?.length
  const excerpt = isLong ? previewLongText : previewText
  return useMemo(
    () => (typeof excerpt === "string" ? excerpt : extractTextFromHtml(content)),
    [content, excerpt],
  )
}

export default useEntryExcerpt
