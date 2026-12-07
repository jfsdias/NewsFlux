import assert from "node:assert/strict"
import { test } from "node:test"

import {
  collectEntryImages,
  createOfflineImageCache,
  MAX_IMAGE_BYTES,
  OFFLINE_IMAGE_ALIAS_PREFIX,
  OFFLINE_IMAGE_CACHE_NAME,
} from "./image-cache.js" // eslint-disable-line import/extensions

test("collects each image once, with the other URLs the browser may pick for it", () => {
  const entry = {
    url: "https://example.com/posts/1",
    content: `
      <p><img src="/a.jpg" srcset="/a-2x.jpg 2x, /a.jpg 1x"></p>
      <picture>
        <source srcset="https://cdn.example.com/b.avif" type="image/avif">
        <img src="https://cdn.example.com/b.jpg">
      </picture>
      <img src="data:image/png;base64,AAAA">
      <img src="javascript:alert(1)">`,
    enclosures: [
      { url: "https://example.com/cover.png", mime_type: "image/png" },
      { url: "https://example.com/episode.mp3", mime_type: "audio/mpeg" },
    ],
  }

  assert.deepEqual(collectEntryImages(entry), [
    { url: "https://example.com/a.jpg", aliases: ["https://example.com/a-2x.jpg"] },
    { url: "https://cdn.example.com/b.jpg", aliases: ["https://cdn.example.com/b.avif"] },
    { url: "https://example.com/cover.png", aliases: [] },
  ])
  assert.equal(collectEntryImages(entry, 1).length, 1)
  assert.deepEqual(collectEntryImages({ content: null }), [])
})

const createFakeCacheStorage = () => {
  const caches = new Map()
  return {
    caches,
    open: async (name) => {
      if (!caches.has(name)) {
        const entries = new Map()
        caches.set(name, {
          entries,
          put: async (key, response) => {
            entries.set(String(key), response)
          },
          delete: async (key) => entries.delete(String(key)),
        })
      }
      return caches.get(name)
    },
    delete: async (name) => caches.delete(name),
  }
}

const imageResponse = (body, { type = "image/jpeg", status = 200, responseType = "cors" } = {}) => {
  const response = new Response(body, { status, headers: { "Content-Type": type } })
  Object.defineProperty(response, "type", { value: responseType })
  return response
}

test("downloads readable images without credentials and stores aliases", async () => {
  const cacheStorage = createFakeCacheStorage()
  const requests = []
  const imageCache = createOfflineImageCache({
    cacheStorage,
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      return imageResponse("12345")
    },
  })

  const result = await imageCache.download({
    url: "https://example.com/a.jpg",
    aliases: ["https://example.com/a-2x.jpg"],
  })

  assert.deepEqual(result, {
    url: "https://example.com/a.jpg",
    aliases: ["https://example.com/a-2x.jpg"],
    bytes: 5,
  })
  assert.equal(requests[0].options.credentials, "omit")
  assert.equal(requests[0].options.mode, "cors")
  const cache = cacheStorage.caches.get(OFFLINE_IMAGE_CACHE_NAME)
  const alias = cache.entries.get(
    `${OFFLINE_IMAGE_ALIAS_PREFIX}${encodeURIComponent("https://example.com/a-2x.jpg")}`,
  )
  assert.equal(await alias.text(), "https://example.com/a.jpg")

  await imageCache.remove([result])
  assert.equal(cache.entries.size, 0)
  await imageCache.clear()
  assert.equal(cacheStorage.caches.size, 0)
})

test("skips opaque, failed, non-image, empty and oversized responses", async () => {
  const responses = [
    () => imageResponse("x", { responseType: "opaque" }),
    () => imageResponse("x", { status: 404 }),
    () => imageResponse("<html>", { type: "text/html" }),
    () => imageResponse(""),
    () => imageResponse(new Uint8Array(MAX_IMAGE_BYTES + 1)),
    () => {
      throw new TypeError("Failed to fetch")
    },
  ]
  for (const respond of responses) {
    const cacheStorage = createFakeCacheStorage()
    const imageCache = createOfflineImageCache({ cacheStorage, fetchImpl: async () => respond() })
    assert.equal(await imageCache.download({ url: "https://example.com/a.jpg", aliases: [] }), null)
    assert.equal(cacheStorage.caches.size, 0)
  }
})
