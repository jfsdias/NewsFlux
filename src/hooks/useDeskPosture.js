import { useEffect, useState } from "react"

import { getLayoutDimensions } from "@/store/windowClassState"
import { readWindowSegments } from "@/utils/book-fold"
import { detectHorizontalFold, detectVerticalFold } from "@/utils/desk-posture"

const SEGMENTS_QUERIES = ["(vertical-viewport-segments: 2)", "(horizontal-viewport-segments: 2)"]

const measure = () => {
  // The API's segments, or the synthetic open book where the browser has no API (iPhone Duo).
  const segments = readWindowSegments(globalThis)?.segments ?? null
  return {
    fold: detectHorizontalFold(segments),
    spread: detectVerticalFold(segments),
    ...getLayoutDimensions(),
  }
}

const isSamePosture = (first, second) =>
  first.width === second.width &&
  first.height === second.height &&
  JSON.stringify(first.fold) === JSON.stringify(second.fold) &&
  JSON.stringify(first.spread) === JSON.stringify(second.spread)

/**
 * The window's size and, where the Viewport Segments API reports one, its fold: a horizontal one
 * (laptop posture, `fold`) or a vertical one (the open book, `spread`): { fold, spread, width,
 * height }. A browser without the API gets the synthetic open book (utils/book-fold.js) as its
 * `spread`. Updates on resize, rotation and posture changes.
 */
const useDeskPosture = () => {
  const [posture, setPosture] = useState(measure)

  useEffect(() => {
    const update = () => {
      const next = measure()
      setPosture((current) => (isSamePosture(current, next) ? current : next))
    }
    const segmentsQueries = SEGMENTS_QUERIES.map((query) => globalThis.matchMedia?.(query))
    globalThis.addEventListener("resize", update)
    globalThis.addEventListener("orientationchange", update)
    for (const query of segmentsQueries) {
      query?.addEventListener?.("change", update)
    }
    update()
    return () => {
      globalThis.removeEventListener("resize", update)
      globalThis.removeEventListener("orientationchange", update)
      for (const query of segmentsQueries) {
        query?.removeEventListener?.("change", update)
      }
    }
  }, [])

  return posture
}

export default useDeskPosture
