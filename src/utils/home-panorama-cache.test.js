/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  clearPanoramaCache,
  PANORAMA_CACHE_KEY,
  readPanoramaCache,
  writePanoramaCache,
} from "./home-panorama-cache.js"

const ACCOUNT = "account-a"
const OTHER = "account-b"
const row = (id, status = "unread") => ({
  id,
  feed_id: 1,
  title: `Zorb${id} quix${id} meld${id} report`,
  url: `https://x.invalid/${id}`,
  published_at: "2026-03-02T11:00:00Z",
  status,
})
const value = { account: ACCOUNT, maxId: 42, rows: [row(41), row(42, "read")] }

const memoryStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, next) => map.set(key, String(next)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map),
  }
}

test("round trip: write then read returns the value", () => {
  const storage = memoryStorage()
  writePanoramaCache(value, storage)
  assert.deepEqual(readPanoramaCache(ACCOUNT, storage), value)
  assert.ok(storage.dump()[PANORAMA_CACHE_KEY])
})

test("another account, a broken value or no storage reads null", () => {
  const storage = memoryStorage()
  writePanoramaCache(value, storage)
  assert.equal(readPanoramaCache(OTHER, storage), null)
  assert.equal(readPanoramaCache("", storage), null)
  assert.equal(readPanoramaCache(ACCOUNT, null), null)
  assert.equal(readPanoramaCache(ACCOUNT, memoryStorage()), null)
  const broken = memoryStorage({ [PANORAMA_CACHE_KEY]: "{not json" })
  assert.equal(readPanoramaCache(ACCOUNT, broken), null)
  for (const bad of [
    null,
    "text",
    { account: ACCOUNT, maxId: "42", rows: [] }, // maxId not a number
    { account: ACCOUNT, maxId: 42 }, // no rows
    { account: "", maxId: 42, rows: [] }, // no account
  ]) {
    assert.equal(
      readPanoramaCache(ACCOUNT, memoryStorage({ [PANORAMA_CACHE_KEY]: JSON.stringify(bad) })),
      null,
    )
  }
})

test("a row that fails validation is dropped, the rest survives", () => {
  const storage = memoryStorage({
    [PANORAMA_CACHE_KEY]: JSON.stringify({
      account: ACCOUNT,
      maxId: 42,
      rows: [row(41), { id: 43, title: 7, published_at: "2026-03-02T11:00:00Z", status: "unread" }],
    }),
  })
  assert.deepEqual(readPanoramaCache(ACCOUNT, storage), {
    account: ACCOUNT,
    maxId: 42,
    rows: [row(41)],
  })
})

test("quota error on write is swallowed and the key is removed", () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError")
    },
    removeItem: (key) => {
      removed.push(key)
    },
  }
  const removed = []
  writePanoramaCache(value, storage) // must not throw
  assert.deepEqual(removed, [PANORAMA_CACHE_KEY])
  // A disabled storage (every access throws) never throws either.
  const disabled = {
    getItem: () => {
      throw new Error("disabled")
    },
    setItem: () => {
      throw new Error("disabled")
    },
    removeItem: () => {
      throw new Error("disabled")
    },
  }
  assert.equal(readPanoramaCache(ACCOUNT, disabled), null)
  writePanoramaCache(value, disabled)
  clearPanoramaCache(disabled)
})

test("clearPanoramaCache removes the key", () => {
  const storage = memoryStorage()
  writePanoramaCache(value, storage)
  clearPanoramaCache(storage)
  assert.equal(readPanoramaCache(ACCOUNT, storage), null)
  assert.equal(storage.dump()[PANORAMA_CACHE_KEY], undefined)
  clearPanoramaCache(null) // no storage: no-op, no throw
})
