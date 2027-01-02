import { atom, onMount } from "nanostores"

import { readWindowSegments } from "@/utils/book-fold"
import { detectVerticalFold } from "@/utils/desk-posture"

const SEGMENTS_QUERIES = ["(horizontal-viewport-segments: 2)", "(vertical-viewport-segments: 2)"]

/**
 * The open book: a vertical fold from the Viewport Segments API or, where it reports none, the
 * synthetic fold (utils/book-fold.js). `{ leftWidth, hingeLeft, hingeWidth, rightLeft, rightWidth,
 * synthetic }` in CSS px from the window's left edge, or null.
 */
const readBookFold = () => {
  if (globalThis.window === undefined) {
    return null
  }
  const result = readWindowSegments(globalThis)
  const fold = detectVerticalFold(result?.segments)
  return fold && result ? { ...fold, synthetic: result.synthetic } : null
}

const isSameFold = (first, second) => JSON.stringify(first) === JSON.stringify(second)

const bookFoldState = atom(readBookFold())

const updateBookFold = () => {
  const next = readBookFold()
  if (!isSameFold(bookFoldState.get(), next)) {
    bookFoldState.set(next)
  }
}

onMount(bookFoldState, () => {
  if (globalThis.window === undefined) {
    return
  }

  updateBookFold()
  const queries = SEGMENTS_QUERIES.map((query) => globalThis.matchMedia?.(query))
  globalThis.addEventListener("resize", updateBookFold)
  globalThis.addEventListener("orientationchange", updateBookFold)
  for (const query of queries) {
    query?.addEventListener?.("change", updateBookFold)
  }
  return () => {
    globalThis.removeEventListener("resize", updateBookFold)
    globalThis.removeEventListener("orientationchange", updateBookFold)
    for (const query of queries) {
      query?.removeEventListener?.("change", updateBookFold)
    }
  }
})

export default bookFoldState
