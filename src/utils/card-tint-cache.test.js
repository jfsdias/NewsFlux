import assert from "node:assert/strict"
import { test } from "node:test"

import createTintCache from "./card-tint-cache.js" // eslint-disable-line import/extensions

test("shares a pending tint sample and keeps its fallback when it finishes", async () => {
  let calls = 0
  let finish
  const cache = createTintCache(() => {
    calls += 1
    return new Promise((resolve) => {
      finish = resolve
    })
  })
  const first = cache.request("story:photo")
  const second = cache.request("story:photo")
  assert.equal(first, second)
  assert.equal(calls, 1)
  assert.equal(cache.peek("story:photo"), undefined)
  finish({ source: "fallback" })
  assert.equal(await first, await second)
  assert.equal(await cache.request("story:photo"), cache.peek("story:photo"))
  assert.equal(calls, 1)
})

test("holds only 300 finished tints and evicts the least recently used one", async () => {
  const cache = createTintCache(async (photo) => photo)
  for (let index = 0; index < 300; index += 1) {
    await cache.request(index, index)
  }
  await cache.request(0, 0)
  await cache.request(300, 300)
  assert.equal(cache.peek(0), 0)
  assert.equal(cache.peek(1), undefined)
  assert.equal(cache.peek(300), 300)
})
