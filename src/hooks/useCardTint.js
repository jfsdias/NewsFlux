import { useEffect, useState } from "react"

import { deriveCardTint, pickDominantColor } from "@/utils/card-tint"
import createTintCache from "@/utils/card-tint-cache"
import sampleImageColor from "@/utils/sample-image-color"

const tintCache = createTintCache(async (imageSource, feedId) => {
  const rgb = await sampleImageColor(imageSource, pickDominantColor).catch(() => null)
  return deriveCardTint({ rgb, feedId })
})

/**
 * The card colours for a story: { tint, onTint, accent, source }. Until the image is sampled
 * (and whenever it cannot be) this is the feed's stable fallback tint.
 */
const useCardTint = (entry) => {
  const feedId = entry?.feed?.id ?? entry?.feed_id
  const imageSource = entry?.coverSource ?? null
  const key = entry ? `${entry.id}:${imageSource ?? ""}` : null
  const [sampled, setSampled] = useState(
    /** @type {{ key: string, tint: ReturnType<typeof deriveCardTint> } | null} */ (null),
  )

  useEffect(() => {
    if (!key || !imageSource) {
      return
    }
    const hasTint = Boolean(tintCache.peek(key))
    const sample = tintCache.request(key, imageSource, feedId)
    if (hasTint) {
      return
    }
    let cancelled = false
    void sample.then((tint) => {
      if (!cancelled) {
        setSampled({ key, tint })
      }
      return tint
    })
    return () => {
      cancelled = true
    }
  }, [feedId, imageSource, key])

  if (!key) {
    return null
  }
  return (
    tintCache.peek(key) ??
    (sampled?.key === key ? sampled.tint : deriveCardTint({ rgb: null, feedId }))
  )
}

export default useCardTint
