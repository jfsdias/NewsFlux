import assert from "node:assert/strict"
import { test } from "node:test"

import { getGloballyHiddenFeedIds, parseEntryQuery, runEntryQuery } from "./entry-query.js" // eslint-disable-line import/extensions

const at = (minutes) => new Date(Date.UTC(2026, 0, 1, 12, minutes)).toISOString()
const seconds = (minutes) => Date.UTC(2026, 0, 1, 12, minutes) / 1000

const feedA = { id: 1, title: "Alpha Tech", category: { id: 10, title: "Tech" } }
const feedB = { id: 2, title: "Beta News", category: { id: 20, title: "News" } }

const entries = [
  {
    id: 1,
    feed_id: 1,
    feed: feedA,
    status: "unread",
    starred: false,
    title: "First light",
    content: "<p>Solar <b>panels</b></p>",
    published_at: at(1),
    changed_at: at(1),
  },
  {
    id: 2,
    feed_id: 2,
    feed: feedB,
    status: "read",
    starred: true,
    title: "Second",
    content: "<p>Wind farms</p>",
    published_at: at(2),
    changed_at: at(9),
  },
  {
    id: 3,
    feed_id: 1,
    feed: feedA,
    status: "unread",
    starred: true,
    title: "Third",
    content: "<p>Solar wind</p>",
    published_at: at(3),
    changed_at: at(3),
  },
  {
    id: 4,
    feed_id: 2,
    feed: feedB,
    status: "unread",
    starred: false,
    title: "Fourth",
    content: "",
    published_at: at(3),
    changed_at: at(4),
  },
]

const query = (url, options) => runEntryQuery(entries, parseEntryQuery(url), options)
const ids = (result) => result.entries.map(({ id }) => id)

test("parses the list paths NewsFlux requests and ignores other endpoints", () => {
  assert.equal(parseEntryQuery("/v1/entries/42"), null)
  assert.equal(parseEntryQuery("/v1/feeds"), null)
  assert.equal(parseEntryQuery("/v1/feeds/2/entries?status=unread").feedId, 2)
  assert.equal(parseEntryQuery("/v1/categories/10/entries").categoryId, 10)
  assert.equal(parseEntryQuery("/v1/entries/ids?starred=true"), null)
})

test("filters by status, starred state, feed and category", () => {
  assert.deepEqual(ids(query("/v1/entries?status=unread&order=id&direction=asc")), [1, 3, 4])
  assert.deepEqual(ids(query("/v1/entries?starred=true&order=id&direction=asc")), [2, 3])
  assert.deepEqual(ids(query("/v1/feeds/2/entries?order=id&direction=asc")), [2, 4])
  assert.deepEqual(
    ids(query("/v1/categories/10/entries?status=unread&order=id&direction=desc")),
    [3, 1],
  )
})

test("orders like Miniflux, using the ID to break ties in the same direction", () => {
  assert.deepEqual(ids(query("/v1/entries?order=published_at&direction=desc")), [4, 3, 2, 1])
  assert.deepEqual(ids(query("/v1/entries?order=published_at&direction=asc")), [1, 2, 3, 4])
  assert.deepEqual(ids(query("/v1/entries?order=changed_at&direction=desc")), [2, 4, 3, 1])
})

test("applies time windows, ID cursors, search, offset and limit; the total ignores paging", () => {
  const timed = query(
    `/v1/entries?order=id&direction=asc&published_after=${seconds(1)}&published_before=${seconds(3)}`,
  )
  assert.deepEqual(ids(timed), [2])
  assert.deepEqual(ids(query("/v1/entries?order=id&direction=desc&before_entry_id=3")), [2, 1])
  assert.deepEqual(ids(query("/v1/entries?order=id&direction=asc&search=Solar%20WIND")), [3])
  assert.deepEqual(ids(query("/v1/entries?order=id&direction=asc&search=panels")), [1])

  const page = query("/v1/entries?order=id&direction=asc&limit=2&offset=1")
  assert.deepEqual(ids(page), [2, 3])
  assert.equal(page.total, 4)
})

test("globally visible lists leave out feeds hidden directly or through their category", () => {
  const hiddenFeedIds = getGloballyHiddenFeedIds({
    feeds: [
      { id: 1, category: { id: 10 } },
      { id: 2, category: { id: 20 }, hide_globally: false },
    ],
    categories: [{ id: 10, hide_globally: true }],
  })
  assert.deepEqual([...hiddenFeedIds], [1])
  assert.deepEqual(
    ids(query("/v1/entries?globally_visible=true&order=id&direction=asc", { hiddenFeedIds })),
    [2, 4],
  )
  assert.deepEqual(
    ids(query("/v1/entries?order=id&direction=asc", { hiddenFeedIds })),
    [1, 2, 3, 4],
  )
})

test("reads only the fields needed by the query", () => {
  const reads = { content: 0, published_at: 0, changed_at: 0 }
  const rows = [1, 2].map((id) => ({
    id,
    get content() {
      reads.content += 1
      return "<p>Story</p>"
    },
    get published_at() {
      reads.published_at += 1
      return at(id)
    },
    get changed_at() {
      reads.changed_at += 1
      return at(id)
    },
  }))
  const run = (params) => runEntryQuery(rows, parseEntryQuery(`/v1/entries?${params}`))

  assert.deepEqual(ids(run("order=id&search=%20")), [2, 1])
  assert.deepEqual(reads, { content: 0, published_at: 0, changed_at: 0 })
  assert.deepEqual(ids(run("order=published_at")), [2, 1])
  assert.deepEqual(reads, { content: 0, published_at: 2, changed_at: 0 })
  assert.deepEqual(ids(run(`order=id&changed_after=${seconds(1)}&search=story`)), [2])
  assert.deepEqual(reads, { content: 1, published_at: 2, changed_at: 2 })
})
