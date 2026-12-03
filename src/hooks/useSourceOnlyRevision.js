import { useEffect, useRef, useState } from "react"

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
    if (typeof globalThis.matchMedia === "function") {
      for (const media of JSON.parse(mediaKey)) {
        try {
          const query = globalThis.matchMedia(media)
          if (typeof query.addEventListener === "function") {
            query.addEventListener("change", invalidate)
            cleanups.push(() => query.removeEventListener("change", invalidate))
          } else if (typeof query.addListener === "function") {
            query.addListener(invalidate)
            cleanups.push(() => query.removeListener(invalidate))
          }
        } catch {
          // An invalid or unsupported query cannot be observed here.
        }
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
