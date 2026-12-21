/* eslint-disable import/extensions -- Native Node tests. */
import assert from "node:assert/strict"
import test from "node:test"

import { createTitleWindow, prominenceForPage } from "./useProminence.js"
const entries = [
  {
    id: 1,
    feed_id: 2,
    title: "Science news",
    published_at: "2026-12-20",
    status: "unread",
    content: "private",
  },
]
test("excluded routes, missing window and sealed scores", () => {
  for (const routeKind of ["search", "history"]) {
    assert.equal(prominenceForPage(entries, { routeKind }).size, 0)
  }
  const frozen = prominenceForPage(entries, { routeKind: "feed", crossFeed: null })
  assert.ok(Number.isFinite(frozen.get(1).score))
  assert.equal(
    prominenceForPage([{ ...entries[0], status: "read" }], { frozen }).get(1),
    frozen.get(1),
  )
})
test("window strips bodies and throttles failures", async () => {
  const cache = createTitleWindow()
  let requests = 0
  const fetchWindow = async () => {
    requests++
    return { entries }
  }
  await cache.refresh(fetchWindow, 0)
  assert.equal(cache.read(1)[0].content, undefined)
  await cache.refresh(fetchWindow, 1)
  assert.equal(requests, 1)
  await cache.refresh(async () => {
    throw new Error("offline")
  }, 600_001)
  assert.equal(cache.read(600_002), null)
  await cache.refresh(fetchWindow, 600_003)
  assert.equal(requests, 1)
})
