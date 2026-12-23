import assert from "node:assert/strict"
import { test } from "node:test"

// Catches mutable All/Unread preferences leaking into Home's server query.
const { buildHomeEntryRequest, buildHomeRecentReadRequest } = await import(
  new URL("home-entry-request.js", import.meta.url)
)
const { buildPanoramaEntriesRequest, buildPanoramaUnreadIdsRequest } = await import(
  new URL("home-entry-request.js", import.meta.url)
)

const expected = {
  status: "unread",
  order: "published_at",
  direction: "desc",
  limit: 20,
  globally_visible: true,
}

test("builds unread published-at descending requests with inherited visibility", () => {
  assert.deepEqual(buildHomeEntryRequest({ pageSize: 20, showHiddenFeeds: false }), expected)
  assert.deepEqual(buildHomeEntryRequest({ pageSize: 20, showHiddenFeeds: true }), {
    ...expected,
    globally_visible: false,
  })
})

test("does not add Home search or date filters", () => {
  assert.deepEqual(
    buildHomeEntryRequest({
      pageSize: 20,
      showHiddenFeeds: false,
      search: "ignored",
      filterDate: "2026-10-10",
      showStatus: "starred",
      orderBy: "created_at",
      orderDirection: "asc",
    }),
    expected,
  )
})

test("preserves the single supplied cursor and page size", () => {
  assert.deepEqual(
    buildHomeEntryRequest({ pageSize: 37, showHiddenFeeds: false, cursor: 1_791_752_400 }),
    {
      ...expected,
      limit: 37,
      published_before: 1_791_752_400,
    },
  )
  assert.deepEqual(buildHomeEntryRequest({ pageSize: 20, showHiddenFeeds: false, cursor: 0 }), {
    ...expected,
    published_before: 0,
  })
})

test("uses a bounded ID-ordered query only while draining a Home timestamp tie", () => {
  assert.deepEqual(
    buildHomeEntryRequest({
      pageSize: 20,
      showHiddenFeeds: false,
      cursor: 1_791_752_400,
      tieDrain: { bucketSecond: 1_791_752_400, beforeEntryId: 11_020 },
    }),
    {
      status: "unread",
      order: "id",
      direction: "desc",
      limit: 20,
      globally_visible: true,
      published_after: 1_791_752_399,
      published_before: 1_791_752_401,
      before_entry_id: 11_020,
    },
  )
  assert.deepEqual(
    buildHomeEntryRequest({
      pageSize: 20,
      showHiddenFeeds: true,
      tieDrain: { bucketSecond: 1_791_752_400, beforeEntryId: null },
    }),
    {
      status: "unread",
      order: "id",
      direction: "desc",
      limit: 20,
      globally_visible: false,
      published_after: 1_791_752_399,
      published_before: 1_791_752_401,
    },
  )
})

test("uses the same query/visibility with pageSize=1 and no cursor for count reconciliation", () => {
  for (const showHiddenFeeds of [false, true]) {
    assert.deepEqual(buildHomeEntryRequest({ pageSize: 1, showHiddenFeeds }), {
      ...expected,
      limit: 1,
      globally_visible: !showHiddenFeeds,
    })
  }
})

test("asks for at most 100 entries read in the last 24 hours, newest first, with Home visibility", () => {
  const now = Date.parse("2026-12-07T12:00:00.900Z")
  const nowSeconds = Math.floor(now / 1000)
  assert.deepEqual(buildHomeRecentReadRequest({ now, showHiddenFeeds: false }), {
    status: "read",
    order: "published_at",
    direction: "desc",
    limit: 100,
    globally_visible: true,
    published_after: nowSeconds - 24 * 3600,
  })
  assert.equal(buildHomeRecentReadRequest({ now, showHiddenFeeds: true }).globally_visible, false)
})

test("panorama entry pages: id order, no status, visibility, seconds window, id filters only when set", () => {
  assert.deepEqual(
    buildPanoramaEntriesRequest({
      publishedAfter: 1_791_000_000,
      afterEntryId: null,
      beforeEntryId: null,
      limit: 500,
      showHiddenFeeds: false,
    }),
    {
      order: "id",
      direction: "desc",
      limit: 500,
      globally_visible: true,
      published_after: 1_791_000_000,
    },
  )
  assert.deepEqual(
    buildPanoramaEntriesRequest({
      publishedAfter: 1_791_000_000,
      afterEntryId: 9_876,
      beforeEntryId: 8_000,
      limit: 500,
      showHiddenFeeds: true,
    }),
    {
      order: "id",
      direction: "desc",
      limit: 500,
      globally_visible: false,
      published_after: 1_791_000_000,
      after_entry_id: 9_876,
      before_entry_id: 8_000,
    },
  )
})

test("panorama unread ids: one page of unread ids since the window start", () => {
  assert.deepEqual(buildPanoramaUnreadIdsRequest({ publishedAfter: 1_791_000_000 }), {
    status: "unread",
    published_after: 1_791_000_000,
    limit: 10_000,
  })
})
