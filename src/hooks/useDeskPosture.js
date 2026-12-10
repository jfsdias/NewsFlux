import { useEffect, useState } from "react"

import { detectHorizontalFold, readViewportSegments } from "@/utils/desk-posture"

const SEGMENTS_QUERY = "(vertical-viewport-segments: 2)"

const measure = () => ({
  fold: detectHorizontalFold(readViewportSegments(globalThis)),
  width: globalThis.innerWidth,
  height: globalThis.innerHeight,
})

const isSamePosture = (first, second) =>
  first.width === second.width &&
  first.height === second.height &&
  JSON.stringify(first.fold) === JSON.stringify(second.fold)

/**
 * The window's size and, where the Viewport Segments API reports one, its horizontal fold:
 * { fold, width, height }. Updates on resize, rotation and posture changes.
 */
const useDeskPosture = () => {
  const [posture, setPosture] = useState(measure)

  useEffect(() => {
    const update = () => {
      const next = measure()
      setPosture((current) => (isSamePosture(current, next) ? current : next))
    }
    const segmentsQuery = globalThis.matchMedia?.(SEGMENTS_QUERY)
    globalThis.addEventListener("resize", update)
    segmentsQuery?.addEventListener?.("change", update)
    update()
    return () => {
      globalThis.removeEventListener("resize", update)
      segmentsQuery?.removeEventListener?.("change", update)
    }
  }, [])

  return posture
}

export default useDeskPosture
