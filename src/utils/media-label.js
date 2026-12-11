/**
 * The media label of a list row ("43 min · Podcast", "Video"): the kind of the entry's playable
 * enclosure and, when known, its length.
 *
 * Length comes from the enclosure's own `duration` (seconds) when a server sends one. Miniflux
 * sends none, but it stores a podcast's or video's running time as the entry's `reading_time`
 * (minutes) when the feed or the video site provides it, so that is the fallback.
 */

const MEDIA_KINDS = { audio: "podcast", video: "video" }

const getEnclosureKind = (enclosure) => {
  const mimeType = String(enclosure?.mime_type ?? "").toLowerCase()
  if (mimeType.startsWith("audio/")) {
    return "audio"
  }
  if (mimeType.startsWith("video/")) {
    return "video"
  }
  return null
}

const getPrimaryMedia = (entry) => {
  const primary = entry?.attachments?.primaryMedia
  if (primary && MEDIA_KINDS[primary.kind]) {
    return { enclosure: primary, kind: primary.kind }
  }
  for (const enclosure of Array.isArray(entry?.enclosures) ? entry.enclosures : []) {
    const kind = getEnclosureKind(enclosure)
    if (kind && enclosure.url) {
      return { enclosure, kind }
    }
  }
  return null
}

const toPositiveNumber = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

/**
 * { kind: "podcast" | "video", minutes: number | null } for an entry with an audio or video
 * enclosure; null for anything else.
 */
export const getMediaLabel = (entry) => {
  const media = getPrimaryMedia(entry)
  if (!media) {
    return null
  }
  const seconds = toPositiveNumber(media.enclosure.duration)
  const readingMinutes = toPositiveNumber(entry.reading_time)
  const minutes = seconds ? Math.max(1, Math.round(seconds / 60)) : readingMinutes
  return { kind: MEDIA_KINDS[media.kind], minutes: minutes ? Math.round(minutes) : null }
}

/** Splits minutes into { hours, minutes } for "1 h 12 min"; null without a length. */
export const splitMediaMinutes = (minutes) => {
  const total = toPositiveNumber(minutes)
  if (!total) {
    return null
  }
  const rounded = Math.round(total)
  return { hours: Math.floor(rounded / 60), minutes: rounded % 60 }
}
