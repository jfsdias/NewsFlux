/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import { createPanoramaRunRegistry, MIN_RELOAD_MS } from "./home-panorama-run.js"

// Invented headlines only: this repository is public.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const rows = [
  {
    id: 1,
    feed_id: 1,
    title: "Zorb report",
    url: "u",
    published_at: new Date(NOW).toISOString(),
    status: "unread",
  },
]

const makeLoad =
  ({ result, calls }) =>
  async (params) => {
    calls.push(params)
    return typeof result === "function" ? result(params) : result
  }

test("a complete run writes the cache and starts the clock; a second caller awaits the same promise", async () => {
  const written = []
  let now = NOW
  const calls = []
  const registry = createPanoramaRunRegistry({
    load: makeLoad({ result: { rows, maxId: 9, complete: true }, calls }),
    writeCache: (value) => written.push(value),
    now: () => now,
  })
  const api = {}
  const first = registry.start({ account: "a", cache: null, api, context: "s1:i1" })
  const second = registry.start({ account: "a", cache: null, api, context: "s1:i1" })
  assert.equal(first, second) // one run, two callers
  const result = await first
  assert.equal(result.complete, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(written, [{ account: "a", maxId: 9, rows }])
  assert.equal(registry.lastCompleteLoadAt("a"), NOW)
  assert.ok(now - registry.lastCompleteLoadAt("a") < MIN_RELOAD_MS)

  // After the run settled, a new context starts a new run.
  now += MIN_RELOAD_MS + 1
  const next = registry.start({ account: "a", cache: null, api, context: "s1:i2" })
  assert.notEqual(next, first)
  await next
  assert.equal(calls.length, 2)
  assert.equal(registry.lastCompleteLoadAt("a"), NOW + MIN_RELOAD_MS + 1)
})

test("a failed run writes no cache and starts no clock", async () => {
  const written = []
  const registry = createPanoramaRunRegistry({
    load: makeLoad({ result: { rows: [], maxId: null, complete: false }, calls: [] }),
    writeCache: (value) => written.push(value),
  })
  const result = await registry.start({ account: "a", cache: null, api: {}, context: "s" })
  assert.equal(result, null) // the caller keeps what it shows
  assert.deepEqual(written, [])
  assert.equal(registry.lastCompleteLoadAt("a"), Number.NEGATIVE_INFINITY)
})

test("a discarded run (stale session) writes no cache and starts no clock", async () => {
  const written = []
  const registry = createPanoramaRunRegistry({
    load: makeLoad({ result: null, calls: [] }),
    writeCache: (value) => written.push(value),
  })
  const result = await registry.start({
    account: "a",
    cache: null,
    api: {},
    context: "s",
    isRunCurrent: () => false,
  })
  assert.equal(result, null)
  assert.deepEqual(written, [])
  assert.equal(registry.lastCompleteLoadAt("a"), Number.NEGATIVE_INFINITY)
})

test("another account has its own run and its own clock", async () => {
  const written = []
  const calls = []
  const registry = createPanoramaRunRegistry({
    load: makeLoad({ result: { rows, maxId: 3, complete: true }, calls }),
    writeCache: (value) => written.push(value),
    now: () => NOW,
  })
  await registry.start({ account: "a", cache: null, api: {}, context: "s" })
  await registry.start({ account: "b", cache: null, api: {}, context: "s" })
  assert.equal(calls.length, 2)
  assert.equal(registry.lastCompleteLoadAt("a"), NOW)
  assert.equal(registry.lastCompleteLoadAt("b"), NOW)
  assert.equal(registry.lastCompleteLoadAt("c"), Number.NEGATIVE_INFINITY)
})

test("the stored value says when a day was too full to keep whole", async () => {
  const written = []
  const registry = createPanoramaRunRegistry({
    load: makeLoad({ result: { rows, maxId: 9, cutAt: NOW, complete: true }, calls: [] }),
    writeCache: (value) => written.push(value),
  })
  await registry.start({ account: "a", cache: null, api: {}, context: "s1:i1" })
  assert.deepEqual(written, [{ account: "a", maxId: 9, rows, cutAt: NOW }])
})
