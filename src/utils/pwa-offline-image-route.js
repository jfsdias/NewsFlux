// Service worker route for images in saved articles. The network is always tried first; when it
// fails the copy made by src/utils/offline/image-cache.js answers, directly or through an alias.
// Workbox serializes these functions into the worker, so they cannot use imports or outer
// constants: the cache name and alias prefix are repeated here, and a test keeps them in step.

// Requests carrying API credentials are never answered from the image copy.
export const isOfflineImageRequest = ({ request }) =>
  request.destination === "image" &&
  !request.headers.has("Authorization") &&
  !request.headers.has("X-Auth-Token")

export const offlineImageFallbackPlugin = {
  handlerDidError: async ({ request }) => {
    const cache = await caches.open("newsflux-offline-images-v1")
    const direct = await cache.match(request.url)
    if (direct) {
      return direct
    }
    const alias = await cache.match(
      `https://newsflux-offline.invalid/alias?url=${encodeURIComponent(request.url)}`,
    )
    const target = alias ? await alias.text() : null
    return target ? cache.match(target) : undefined
  },
}
