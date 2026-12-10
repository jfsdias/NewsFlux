import { useEffect, useState } from "react"

import { deriveCardTint, pickDominantColor } from "@/utils/card-tint"

const SAMPLE_SIZE = 24
// Per story and image: a tint is worked out once per session.
const tintCache = new Map()

/**
 * Samples an image's key colour on a 24×24 canvas. The image is requested with CORS; a server
 * that does not allow it (or a canvas the browser taints) gives null, and the card falls back to
 * its feed's tint. The <img> on screen is a separate, ordinary request.
 */
const sampleImageColor = (src) =>
  new Promise((resolve) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.decoding = "async"
    image.addEventListener("load", () => {
      try {
        const canvas = document.createElement("canvas")
        canvas.width = SAMPLE_SIZE
        canvas.height = SAMPLE_SIZE
        const context = canvas.getContext("2d", { willReadFrequently: true })
        context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
        resolve(pickDominantColor(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data))
      } catch {
        resolve(null)
      }
    })
    image.addEventListener("error", () => resolve(null))
    image.src = src
  })

/**
 * The card colours for a story: { tint, onTint, accent, source }. Until the image is sampled
 * (and whenever it cannot be) this is the feed's stable fallback tint.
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
      const rgb = await sampleImageColor(imageSource)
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
  return tintCache.get(key) ?? sampled[key] ?? deriveCardTint({ rgb: null, feedId })
}

export default useCardTint
