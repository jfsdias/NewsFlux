import { Parser } from "htmlparser2"

// Article images saved for offline reading. The page fills this cache; the service worker only
// reads it when an image request fails (src/utils/pwa-offline-image-route.js). An image is stored
// once, under one URL; every other URL the browser may pick for it (src, srcset, <picture>
// sources) gets a small alias entry that names the stored URL.
export const OFFLINE_IMAGE_CACHE_NAME = "newsflux-offline-images-v1"
export const OFFLINE_IMAGE_ALIAS_PREFIX = "https://newsflux-offline.invalid/alias?url="
const MAX_IMAGES_PER_ENTRY = 6
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024
// The browser alone would wait for minutes when nothing answers, and the sync with it.
const IMAGE_LIMIT_MS = 30 * 1000

const MAX_URL_LENGTH = 2048

const toImageUrl = (value, baseUrl) => {
  if (typeof value !== "string" || !value.trim()) {
    return null
  }
  try {
    const url = new URL(value.trim(), baseUrl)
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.href.length <= MAX_URL_LENGTH
      ? url.href
      : null
  } catch {
    return null
  }
}

const srcsetUrls = (srcset, baseUrl) =>
  (srcset ?? "")
    .split(",")
    .map((candidate) => toImageUrl(candidate.trim().split(/\s+/, 1)[0], baseUrl))
    .filter(Boolean)

// Image groups in document order: { url, aliases } where `url` is the one to download.
export const collectEntryImages = (entry, maxGroups = MAX_IMAGES_PER_ENTRY) => {
  const baseUrl = toImageUrl(entry?.url) ?? undefined
  const groups = []
  let pictureUrls = /** @type {string[] | null} */ (null)

  const addGroup = (urls) => {
    const unique = [...new Set(urls)]
    if (unique.length > 0 && groups.length < maxGroups) {
      groups.push({ url: unique[0], aliases: unique.slice(1) })
    }
  }

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (name === "picture") {
          pictureUrls = []
        } else if (name === "source" && pictureUrls) {
          pictureUrls.push(...srcsetUrls(attributes.srcset, baseUrl))
        } else if (name === "img") {
          const src = toImageUrl(attributes.src, baseUrl)
          const urls = [src, ...srcsetUrls(attributes.srcset, baseUrl)].filter(Boolean)
          if (pictureUrls) {
            pictureUrls.unshift(...urls)
          } else {
            addGroup(urls)
          }
        }
      },
      onclosetag(name) {
        if (name === "picture" && pictureUrls) {
          addGroup(pictureUrls)
          pictureUrls = null
        }
      },
    },
    { decodeEntities: true },
  )
  parser.write(typeof entry?.content === "string" ? entry.content : "")
  parser.end()

  for (const enclosure of entry?.enclosures ?? []) {
    if (enclosure?.mime_type?.startsWith("image/")) {
      addGroup([toImageUrl(enclosure.url, baseUrl)].filter(Boolean))
    }
  }

  return groups
}

const aliasKey = (url) => `${OFFLINE_IMAGE_ALIAS_PREFIX}${encodeURIComponent(url)}`

export const createOfflineImageCache = ({ cacheStorage, fetchImpl }) => {
  const open = () => cacheStorage.open(OFFLINE_IMAGE_CACHE_NAME)

  // Only readable (CORS) responses are kept: their size is known, unlike opaque responses, which
  // browsers count as several megabytes each against the storage quota.
  const fetchImage = async (url, signal) => {
    const response = await fetchImpl(url, {
      cache: "force-cache",
      credentials: "omit",
      mode: "cors",
      referrerPolicy: "no-referrer",
      signal,
    })
    const type = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase()
    if (!response.ok || response.type === "opaque" || !type?.startsWith("image/")) {
      return null
    }
    if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) {
      return null
    }
    const blob = await response.blob()
    return blob.size === 0 || blob.size > MAX_IMAGE_BYTES ? null : { blob, type }
  }

  const download = async ({ url, aliases }) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), IMAGE_LIMIT_MS)
    // An image that cannot be had is left for the next sync.
    const image = await fetchImage(url, controller.signal).catch(() => null)
    clearTimeout(timer)
    if (!image) {
      return null
    }
    const { blob, type } = image

    const cache = await open()
    await cache.put(url, new Response(blob, { headers: { "Content-Type": type } }))
    await Promise.all(
      aliases.map((alias) =>
        cache.put(
          aliasKey(alias),
          new Response(url, { headers: { "Content-Type": "text/plain" } }),
        ),
      ),
    )
    return { url, aliases, bytes: blob.size }
  }

  const remove = async (records) => {
    if (records.length === 0) {
      return
    }
    const cache = await open()
    await Promise.all(
      records.flatMap(({ url, aliases }) => [
        cache.delete(url),
        ...aliases.map((alias) => cache.delete(aliasKey(alias))),
      ]),
    )
  }

  const clear = () => cacheStorage.delete(OFFLINE_IMAGE_CACHE_NAME)

  return { download, remove, clear }
}
