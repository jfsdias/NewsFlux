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

// A small in-memory Miniflux: `publishedAfter`, `afterEntryId`, `beforeEntryId`, `limit` and the
// id-descending order are really applied, so a paging bug shows up in the resulting rows instead of
// being hidden by a fake that ignores the filters.
const makeServer = (
  entries,
  { failAtPage = null, offlineAtPage = null, unreadIds = [], failIds = false } = {},
) => {
  const calls = []
  let pageIndex = 0
  const select = ({ publishedAfter, afterEntryId, beforeEntryId, limit }) => {
    let list = entries.filter(
      (item) => Date.parse(item.published_at) / 1000 > Number(publishedAfter),
    )
    if (afterEntryId !== null && afterEntryId !== undefined) {
      list = list.filter((item) => Number(item.id) > Number(afterEntryId))
    }
    if (beforeEntryId !== null && beforeEntryId !== undefined) {
      list = list.filter((item) => Number(item.id) < Number(beforeEntryId))
    }
    return [...list].toSorted((left, right) => right.id - left.id).slice(0, Number(limit))
  }
  return {
    calls,
    getPanoramaEntries: async (params) => {
      calls.push({ type: "entries", ...params })
      const index = pageIndex
      pageIndex += 1
      if (failAtPage !== null && index === failAtPage) {
        throw new Error("network down")
      }
      const selected = select(params)
      if (offlineAtPage !== null && index === offlineAtPage) {
        return { total: selected.length, entries: selected, offline: true }
      }
      return { total: selected.length, entries: selected }
    },
    getUnreadEntryIdsSince: async (publishedAfter) => {
      calls.push({ type: "ids", publishedAfter })
      if (failIds) {
        throw new Error("ids failed")
      }
      return { total: unreadIds.length, entry_ids: unreadIds }
    },
  }
}

const cacheOf = (rows, maxId) => ({ account: "a", maxId, rows })

// 1,750 entries of the last 24 h: id 1 is the oldest (1750 * 30 s ago), id 1750 the newest.
const dayEntries = (count = 1750, firstId = 1) =>
  Array.from({ length: count }, (_, index) => {
    const id = firstId + index
    return entry(id, 1, (count - index) * 0.5)
  })

test("cold load of 1,750 entries pages four times, every page after the cached maxId (none)", async () => {
  const api = makeServer(dayEntries(1750), { unreadIds: [1750, 1749] })
  const result = await loadPanoramaRows({
    cache: null,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 500,
    maxPages: 5,
  })
  const entryCalls = api.calls.filter(({ type }) => type === "entries")
  assert.equal(entryCalls.length, 4) // 500 + 500 + 500 + 250
  assert.deepEqual(
    entryCalls.map(({ afterEntryId, beforeEntryId, limit }) => ({
      afterEntryId,
      beforeEntryId,
      limit,
    })),
    [
      { afterEntryId: null, beforeEntryId: null, limit: 500 },
      { afterEntryId: null, beforeEntryId: 1251, limit: 500 },
      { afterEntryId: null, beforeEntryId: 751, limit: 500 },
      { afterEntryId: null, beforeEntryId: 251, limit: 500 },
    ],
  )
  assert.equal(result.complete, true)
  assert.equal(result.maxId, 1750)
  assert.equal(result.rows.length, 1750)
  assert.deepEqual(
    result.rows.slice(0, 3).map(({ id }) => id),
    [1750, 1749, 1748],
  )
  assert.ok(result.rows.every((row) => !("content" in row)))
  assert.equal(result.rows.find(({ id }) => id === 1750).status, "unread")
  assert.equal(result.rows.find(({ id }) => id === 1748).status, "read") // not in the unread set
})

test("warm load asks only for the ids after the cached maxId, over more than one page", async () => {
  // The day so far (cached, maxId 1750) plus 600 newer entries (ids 1751-2350).
  const api = makeServer([...dayEntries(1750), ...dayEntries(600, 1751)], { unreadIds: [2350] })
  const cachedRows = dayEntries(3, 1748).map((item) => ({
    id: item.id,
    feed_id: item.feed_id,
    title: item.title,
    url: item.url,
    published_at: item.published_at,
    status: "read",
  }))
  const cache = cacheOf(cachedRows, 1750)
  const result = await loadPanoramaRows({
    cache,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 500,
    maxPages: 5,
  })
  const entryCalls = api.calls.filter(({ type }) => type === "entries")
  assert.equal(entryCalls.length, 2) // 500 newer + 100 newer
  // Every page of the run sends the CACHED maxId, never a raised one.
  assert.ok(entryCalls.every(({ afterEntryId }) => afterEntryId === 1750))
  assert.deepEqual(
    entryCalls.map(({ beforeEntryId }) => beforeEntryId),
    [null, 1851],
  )
  assert.equal(result.complete, true)
  assert.equal(result.maxId, 2350)
  // Only the newer ids came over the wire; the three cached rows are merged in.
  assert.equal(result.rows.length, 603)
  assert.deepEqual(
    result.rows.slice(0, 3).map(({ id }) => id),
    [2350, 1750, 2349], // 1750 ties 2350 on published_at and loses on the lower id
  )
  assert.equal(result.rows.find(({ id }) => id === 2350).status, "unread")
  assert.equal(result.rows.find(({ id }) => id === 1750).status, "read") // a cached row
})

test("pages newest id first until a short page, merging the cached rows", async () => {
  const api = makeServer([entry(103), entry(102), entry(101), entry(100), entry(99)], {
    unreadIds: [103],
  })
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
      { type: "entries", afterEntryId: 50, beforeEntryId: 101, limit: 3 },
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

test("failure on page 2 returns the cached rows and the cached maxId, complete false", async () => {
  const api = makeServer(dayEntries(10, 200), { failAtPage: 1 })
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
  const api = makeServer([entry(10)], { offlineAtPage: 0 })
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
  assert.deepEqual(result, { rows: cachedRows, loadedAt: 0, maxId: 7, complete: false })
})

test("a day fuller than maxPages keeps its newest entries and is complete: later loads ask only for what is new", async () => {
  const api = makeServer(dayEntries(20, 300))
  const result = await loadPanoramaRows({
    cache: null,
    api,
    now: NOW,
    isCurrent: () => true,
    pageSize: 2,
    maxPages: 3,
  })
  assert.equal(api.calls.filter(({ type }) => type === "entries").length, 3)
  assert.equal(result.complete, true)
  assert.equal(result.maxId, 319)
  assert.equal(result.loadedAt, NOW)
})

test("a stale isCurrent discards the run (null), even mid-page", async () => {
  let current = true
  const api = makeServer([entry(10)])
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
  const api = makeServer([entry(20, 1, 5, "read"), entry(21, 2, 4, "unread")], { failIds: true })
  const result = await loadPanoramaRows({ cache: null, api, now: NOW, isCurrent: () => true })
  assert.deepEqual(
    result.rows.map(({ id, status }) => [id, status]),
    [
      [21, "unread"],
      [20, "read"],
    ],
  )
  assert.equal(result.loadedAt, 0) // every known read or unread event still applies to them
})

test("unread ids re-mark the merged rows", async () => {
  const api = makeServer([entry(20, 1, 5, "unread")], { unreadIds: [] })
  const result = await loadPanoramaRows({ cache: null, api, now: NOW, isCurrent: () => true })
  assert.equal(result.rows.find(({ id }) => id === 20).status, "read")
})

test("maxPages 0 asks only for the unread ids and keeps the cached maxId", async () => {
  const api = makeServer(dayEntries(5, 400), { unreadIds: [402] })
  const cachedRows = dayEntries(5, 400).map((item) => ({
    id: item.id,
    feed_id: item.feed_id,
    title: item.title,
    url: item.url,
    published_at: item.published_at,
    status: "unread",
  }))
  const result = await loadPanoramaRows({
    cache: cacheOf(cachedRows, 404),
    api,
    now: NOW,
    isCurrent: () => true,
    maxPages: 0,
  })
  assert.deepEqual(
    api.calls.map(({ type }) => type),
    ["ids"],
  )
  assert.equal(result.maxId, 404) // unchanged
  assert.equal(result.complete, false)
  assert.equal(result.rows.find(({ id }) => id === 402).status, "unread")
  assert.equal(result.rows.find(({ id }) => id === 400).status, "read")
})

test("a day fuller than the pages says when it was cut, and the next loads keep saying it", async () => {
  const load = (cache, entries, options) =>
    loadPanoramaRows({
      cache,
      api: makeServer(entries),
      now: NOW,
      isCurrent: () => true,
      pageSize: 10,
      maxPages: 3,
      ...options,
    })
  const whole = await load(null, dayEntries(29))
  assert.equal(whole.cutAt, null)
  // Also when a row dated in the future leaves fewer rows than were read.
  const full = [...dayEntries(39), entry(40, 1, -60)]
  const cut = await load(null, full)
  assert.equal(cut.rows.length, 29)
  assert.equal(cut.cutAt, NOW)
  const later = await load({ ...cacheOf(cut.rows, 40), cutAt: NOW - 1000 }, full)
  assert.equal(later.cutAt, NOW - 1000)
})
