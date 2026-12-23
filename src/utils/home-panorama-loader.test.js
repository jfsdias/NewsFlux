/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import loadPanoramaRows from "./home-panorama-loader.js"

// Invented headlines only: this repository is public.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const entry = (id, feedId = 1, ageMinutes = 5, status = "unread") => ({
  id,
  feed_id: feedId,
  title: `Zorb${id} quix${id} meld${id} report`,
  url: `https://x.invalid/${id}`,
  published_at: new Date(NOW - ageMinutes * 60_000).toISOString(),
  status,
  content: "<p>never kept</p>",
})
const page = (entries) => ({ total: entries.length + 1000, entries })

const makeApi = ({
  pages,
  ids = { total: 0, entry_ids: [] },
  failAtPage = null,
  offlineAtPage = null,
  failIds = false,
}) => {
  const calls = []
  let pageIndex = 0
  return {
    calls,
    getPanoramaEntries: async (params) => {
      calls.push({ type: "entries", ...params })
      if (failAtPage !== null && pageIndex === failAtPage) {
        throw new Error("network down")
      }
      if (offlineAtPage !== null && pageIndex === offlineAtPage) {
        return { ...pages[Math.min(pageIndex, pages.length - 1)], offline: true }
      }
      const result = pages[Math.min(pageIndex, pages.length - 1)] ?? page([])
      pageIndex += 1
      return result
    },
    getUnreadEntryIdsSince: async (publishedAfter) => {
      calls.push({ type: "ids", publishedAfter })
      if (failIds) {
        throw new Error("ids failed")
      }
      return ids
    },
  }
}

const cacheOf = (rows, maxId) => ({ account: "a", maxId, rows })

test("pages newest id first, one request at a time, until a short page", async () => {
  const page1 = page(Array.from({ length: 3 }, (_, i) => entry(103 - i))) // ids 103,102,101
  const page2 = page([entry(100), entry(99)]) // short page: stop
  const api = makeApi({ pages: [page1, page2], ids: { total: 1, entry_ids: [103] } })
  const cache = cacheOf(
    [
      {
        id: 50,
        feed_id: 1,
        title: "old",
        url: "u",
        published_at: new Date(NOW - 60_000).toISOString(),
        status: "read",
      },
    ],
    50,
  )
  const result = await loadPanoramaRows({
    cache,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 3,
    maxPages: 5,
  })
  assert.deepEqual(
    api.calls.map(({ type, afterEntryId, beforeEntryId, limit }) => ({
      type,
      afterEntryId,
      beforeEntryId,
      limit,
    })),
    [
      { type: "entries", afterEntryId: 50, beforeEntryId: null, limit: 3 },
      { type: "entries", afterEntryId: 103, beforeEntryId: 101, limit: 3 },
      { type: "ids", afterEntryId: undefined, beforeEntryId: undefined, limit: undefined },
    ],
  )
  assert.equal(result.complete, true)
  assert.equal(result.maxId, 103)
  // The cached row (one minute old) is the newest, then the incoming rows newest first.
  assert.deepEqual(
    result.rows.map(({ id }) => id),
    [50, 103, 102, 101, 100, 99],
  )
  assert.ok(result.rows.every((row) => !("content" in row)))
  assert.equal(result.rows.find(({ id }) => id === 103).status, "unread")
  assert.equal(result.rows.find(({ id }) => id === 50).status, "read") // id not in the unread set
})

test("the first page of a run starts at the newest entry when there is no cache", async () => {
  const api = makeApi({ pages: [page([entry(9)])] })
  const result = await loadPanoramaRows({
    cache: null,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 500,
  })
  assert.equal(api.calls[0].afterEntryId, null)
  assert.equal(api.calls[0].beforeEntryId, null)
  assert.equal(result.maxId, 9)
  assert.equal(result.complete, true)
})

test("failure on page 2 returns the cached rows and the cached maxId, complete false", async () => {
  const page1 = page(Array.from({ length: 2 }, (_, i) => entry(202 - i)))
  const api = makeApi({ pages: [page1], failAtPage: 1 })
  const cachedRows = [
    {
      id: 50,
      feed_id: 1,
      title: "old",
      url: "u",
      published_at: new Date(NOW - 60_000).toISOString(),
      status: "unread",
    },
  ]
  const result = await loadPanoramaRows({
    cache: cacheOf(cachedRows, 50),
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 2,
    maxPages: 5,
  })
  assert.equal(result.complete, false)
  assert.equal(result.maxId, 50) // did not move
  assert.deepEqual(result.rows, cachedRows) // the cached rows, unchanged
  // The unread ids were never requested.
  assert.equal(api.calls.filter(({ type }) => type === "ids").length, 0)
})

test("an offline answer returns the cached rows with complete false", async () => {
  const api = makeApi({ pages: [page([entry(10)])], offlineAtPage: 0 })
  const cachedRows = [
    {
      id: 7,
      feed_id: 1,
      title: "old",
      url: "u",
      published_at: new Date(NOW - 60_000).toISOString(),
      status: "read",
    },
  ]
  const result = await loadPanoramaRows({
    cache: cacheOf(cachedRows, 7),
    api,
    now: NOW,
    isCurrent: () => true,
  })
  assert.deepEqual(result, { rows: cachedRows, maxId: 7, complete: false })
})

const fullPage = () => page(Array.from({ length: 2 }, (_, i) => entry(302 - i)))

test("stopping at maxPages keeps the new maxId but complete is false", async () => {
  const api = makeApi({ pages: [fullPage(), fullPage(), fullPage(), fullPage(), fullPage()] })
  const result = await loadPanoramaRows({
    cache: null,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 2,
    maxPages: 3,
  })
  assert.equal(api.calls.filter(({ type }) => type === "entries").length, 3)
  assert.equal(result.complete, false)
  assert.equal(result.maxId, 302)
})

test("a stale isCurrent discards the run (null), even mid-page", async () => {
  let current = true
  const api = makeApi({ pages: [page([entry(10)])] })
  const result = await loadPanoramaRows({
    cache: null,
    api,
    now: NOW,
    isCurrent: () => current,
    pageSize: 500,
  })
  assert.equal(result.maxId, 10)
  current = false
  const stale = await loadPanoramaRows({ cache: null, api, now: NOW, isCurrent: () => current })
  assert.equal(stale, null)
})

test("failed unread ids keep the rows with the status they came with", async () => {
  const api = makeApi({
    pages: [page([entry(20, 1, 5, "read"), entry(21, 2, 4, "unread")])],
    failIds: true,
  })
  const result = await loadPanoramaRows({ cache: null, api, now: NOW, isCurrent: () => true })
  assert.deepEqual(
    result.rows.map(({ id, status }) => [id, status]),
    [
      [21, "unread"],
      [20, "read"],
    ],
  )
})

test("unread ids re-mark the merged rows", async () => {
  const api = makeApi({
    pages: [page([entry(20, 1, 5, "unread")])],
    ids: { total: 1, entry_ids: [] },
  })
  const result = await loadPanoramaRows({ cache: null, api, now: NOW, isCurrent: () => true })
  assert.equal(result.rows.find(({ id }) => id === 20).status, "read")
})
