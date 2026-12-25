import { useCallback, useEffect, useRef, useState } from "react"

import { findHighlightRange, readArticleText } from "@/utils/highlight-text"

// Drawn by the browser over the text (CSS Custom Highlight API), so the page React and the feed
// built is not touched. Without it the highlights are still kept and listed.
const PLAIN_LAYER = "nf-highlight"
const NOTED_LAYER = "nf-highlight-note"
const NONE = []

const setLayer = (name, ranges) => {
  if (typeof Highlight !== "function" || !globalThis.CSS?.highlights) {
    return
  }
  if (ranges.length > 0) {
    CSS.highlights.set(name, new Highlight(...ranges))
  } else {
    CSS.highlights.delete(name)
  }
}
const clearLayers = () => {
  setLayer(PLAIN_LAYER, NONE)
  setLayer(NOTED_LAYER, NONE)
}

/**
 * Finds the story's highlights in the text on screen and marks them, again each time that text
 * changes: the original replaces the feed's version, a translation arrives, code is coloured.
 *
 * @param {{
 *   entryId: number,
 *   getBody: () => Element | null,
 *   highlights: import("@/utils/highlights").Highlight[],
 *   pending?: boolean,
 *   scrollMode: boolean,
 * }} params
 *   `scrollMode` is the kind of scroller, which is built again when it changes. While `pending`
 *   the text of the story is on its way and nothing is looked for.
 */
const useStoryHighlights = ({ entryId, getBody, highlights, pending = false, scrollMode }) => {
  /** @type {import("react").RefObject<Map<string, Range>>} */
  const rangesRef = useRef(new Map())
  const [foundIds, setFoundIds] = useState(NONE)
  // The story whose text has been searched at least once: what is not found by then is not in it.
  const [searchedEntryId, setSearchedEntryId] = useState(/** @type {number | null} */ (null))

  useEffect(
    () => () => {
      rangesRef.current = new Map()
      setFoundIds(NONE)
      clearLayers()
    },
    [entryId, scrollMode],
  )

  useEffect(() => {
    const body = pending ? null : getBody()
    if (!body) {
      return
    }
    let frame
    let timer
    const draw = () => {
      /** @type {Map<string, Range>} */
      const ranges = new Map()
      const articleText = highlights.length > 0 ? readArticleText(body) : null
      if (articleText) {
        for (const highlight of highlights) {
          const range = findHighlightRange(articleText, highlight)
          if (range) {
            ranges.set(highlight.id, range)
          }
        }
      }
      rangesRef.current = ranges
      const rangesOf = (hasNote) =>
        highlights
          .filter(({ id, note }) => ranges.has(id) && Boolean(note) === hasNote)
          .map(({ id }) => ranges.get(id))
      setLayer(PLAIN_LAYER, rangesOf(false))
      setLayer(NOTED_LAYER, rangesOf(true))
      setFoundIds((previous) =>
        previous.length === ranges.size && previous.every((id) => ranges.has(id))
          ? previous
          : [...ranges.keys()],
      )
      setSearchedEntryId(entryId)
    }
    // After the frame: Safari does not paint a mark set on text it has not laid out yet.
    const schedule = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      frame = requestAnimationFrame(() => {
        timer = setTimeout(draw, 0)
      })
    }
    schedule()
    const observer = highlights.length > 0 ? new MutationObserver(schedule) : null
    observer?.observe(body, { characterData: true, childList: true, subtree: true })
    return () => {
      observer?.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [entryId, getBody, highlights, pending, scrollMode])

  const getRange = useCallback((id) => rangesRef.current.get(id) ?? null, [])

  /** The highlight under a point of the screen; of overlapping ones, the shortest. */
  const findAt = useCallback((x, y) => {
    const isUnder = (range) =>
      [...range.getClientRects()].some(
        ({ bottom, left, right, top }) => x >= left && x <= right && y >= top && y <= bottom,
      )
    const [first] = [...rangesRef.current]
      .filter(([, range]) => isUnder(range))
      .toSorted(([, a], [, b]) => a.toString().length - b.toString().length)
    return first?.[0] ?? null
  }, [])

  return { findAt, foundIds, getRange, isSearched: searchedEntryId === entryId }
}

export default useStoryHighlights
