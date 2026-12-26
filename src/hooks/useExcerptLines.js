import { useStore } from "@nanostores/react"

import { excerptLinesBySourceState } from "@/store/settingsState"
import { excerptLinesFor } from "@/utils/excerpt-lines"

/**
 * The excerpt lines of one story in a list: see `excerptLinesFor`.
 *
 * @param {Record<string, any>} entry
 * @param {{ hasImage: boolean, lines: number, max?: number, textLines?: number }} layout
 */
const useExcerptLines = (entry, { hasImage, lines, max, textLines }) =>
  excerptLinesFor({
    choices: useStore(excerptLinesBySourceState),
    hasImage,
    lines,
    max,
    sourceId: entry.feed_id ?? entry.feed?.id,
    textLines,
  })

export default useExcerptLines
