import assert from "node:assert/strict"
import { test } from "node:test"

import { OFFLINE_IMAGE_ALIAS_PREFIX, OFFLINE_IMAGE_CACHE_NAME } from "./offline/image-cache.js" // eslint-disable-line import/extensions
import { isOfflineImageRequest, offlineImageFallbackPlugin } from "./pwa-offline-image-route.js" // eslint-disable-line import/extensions

const routeSource = `${isOfflineImageRequest}\n${offlineImageFallbackPlugin.handlerDidError}`

test("the service worker route repeats the image cache name and alias prefix exactly", () => {
  assert.ok(routeSource.includes(`"${OFFLINE_IMAGE_CACHE_NAME}"`))
  assert.ok(routeSource.includes(OFFLINE_IMAGE_ALIAS_PREFIX))
})

// Node's Request has no destination; the browser sets it from the element that asked.
const withDestination = (destination, headers = {}) => {
  const request = new Request("https://example.com/a.jpg", { headers })
  Object.defineProperty(request, "destination", { value: destination })
  return { request }
}

test("only image requests without API credentials use the route", () => {
  assert.equal(isOfflineImageRequest(withDestination("image")), true)
  assert.equal(isOfflineImageRequest(withDestination("script")), false)
  assert.equal(isOfflineImageRequest(withDestination("image", { Authorization: "Basic x" })), false)
  assert.equal(isOfflineImageRequest(withDestination("image", { "X-Auth-Token": "x" })), false)
})

test("a failed image request is answered from the offline copy, directly or through an alias", async () => {
  const stored = new Map([
    ["https://example.com/a.jpg", new Response("image-a")],
    [
      `${OFFLINE_IMAGE_ALIAS_PREFIX}${encodeURIComponent("https://example.com/a-2x.jpg")}`,
      new Response("https://example.com/a.jpg"),
    ],
  ])
  const opened = []
  const originalCaches = globalThis.caches
  globalThis.caches = {
    open: async (name) => {
      opened.push(name)
      return { match: async (url) => stored.get(String(url))?.clone() }
    },
  }
  try {
    const answer = (url) =>
      offlineImageFallbackPlugin.handlerDidError({ request: new Request(url) })

    const direct = await answer("https://example.com/a.jpg")
    const viaAlias = await answer("https://example.com/a-2x.jpg")
    assert.equal(await direct.text(), "image-a")
    assert.equal(await viaAlias.text(), "image-a")
    assert.equal(await answer("https://example.com/missing.jpg"), undefined)
    assert.deepEqual(new Set(opened), new Set([OFFLINE_IMAGE_CACHE_NAME]))
  } finally {
    globalThis.caches = originalCaches
  }
})
