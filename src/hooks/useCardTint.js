import { useEffect, useState } from "react"

import { deriveCardTint, pickDominantColor } from "@/utils/card-tint"
import sampleImageColor from "@/utils/sample-image-color"

// Per story and image: a tint is worked out once per session.
const tintCache = new Map()

/**
 * The card colours for a story: { tint, onTint, accent, source }. Until the image is sampled
 * (`pending`), and whenever it cannot be, this is the feed's stable fallback tint.
 */
const useCardTint = (entry) => {
  const feedId = entry?.feed?.id ?? entry?.feed_id
  const imageSource = entry?.coverSource ?? null
  const key = entry ? `${entry.id}:${imageSource ?? ""}` : null
  const [sampled, setSampled] = useState({})

  useEffect(() => {
    if (!key || !imageSource || tintCache.has(key)) {
      return
    }
    let cancelled = false
    const sample = async () => {
      const rgb = await sampleImageColor(imageSource, pickDominantColor)
      const result = deriveCardTint({ rgb, feedId })
      tintCache.set(key, result)
      if (!cancelled) {
        setSampled((current) => ({ ...current, [key]: result }))
      }
    }
    void sample()
    return () => {
      cancelled = true
    }
  }, [feedId, imageSource, key])

  if (!key) {
    return null
  }
  return (
    tintCache.get(key) ??
    sampled[key] ?? { ...deriveCardTint({ rgb: null, feedId }), pending: Boolean(imageSource) }
  )
}

export default useCardTint
