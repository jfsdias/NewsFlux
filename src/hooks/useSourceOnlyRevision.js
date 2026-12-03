import { useEffect, useRef, useState } from "react"

import subscribeMediaQuery from "@/utils/media-query-subscription"

const useSourceOnlyRevision = (candidates) => {
  const [revision, setRevision] = useState(0)
  const widthRef = useRef(globalThis.innerWidth)
  const hasSourceOnly = candidates.some((candidate) => candidate.picture?.emptyFallback)
  const mediaKey = JSON.stringify([
    ...new Set(
      candidates.flatMap((candidate) =>
        candidate.picture?.emptyFallback
          ? candidate.picture.sources.map(({ media }) => media).filter(Boolean)
          : [],
      ),
    ),
  ])
  useEffect(() => {
    if (!hasSourceOnly) {
      return
    }
    const invalidate = () => setRevision((previous) => previous + 1)
    const cleanups = []
    for (const media of JSON.parse(mediaKey)) {
      const cleanup = subscribeMediaQuery(media, invalidate)
      if (cleanup) {
        cleanups.push(cleanup)
      }
    }
    if (cleanups.length === 0 && typeof globalThis.addEventListener === "function") {
      const onResize = () => {
        if (globalThis.innerWidth !== widthRef.current) {
          widthRef.current = globalThis.innerWidth
          invalidate()
        }
      }
      globalThis.addEventListener("resize", onResize)
      cleanups.push(() => globalThis.removeEventListener("resize", onResize))
    }
    return () => {
      for (const cleanup of cleanups) {
        cleanup()
      }
    }
  }, [hasSourceOnly, mediaKey])
  return revision
}

export default useSourceOnlyRevision
