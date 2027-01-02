import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node's direct unit runner requires the extension */
import {
  formatShortAge,
  getSourceHealth,
  matchesSourceHealthFilter,
  SOURCE_HEALTH_FILTERS,
} from "./source-health.js"

const NOW = Date.parse("2026-11-29T12:00:00Z")
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const checked = (msAgo) => new Date(NOW - msAgo).toISOString()

test("a feed checked within a day is ok", () => {
  const health = getSourceHealth({ checked_at: checked(3 * HOUR), parsing_error_count: 0 }, NOW)
  assert.equal(health.status, "ok")
})

test("a feed not checked for more than a day is stale and reports whole days", () => {
  const health = getSourceHealth({ checked_at: checked(9 * DAY + HOUR) }, NOW)
  assert.deepEqual([health.status, health.days], ["stale", 9])
  assert.equal(getSourceHealth({ checked_at: checked(25 * HOUR) }, NOW).days, 1)
})

test("a provider-reported error wins over staleness", () => {
  const feed = { checked_at: checked(9 * DAY), parsing_error_count: 3 }
  assert.equal(getSourceHealth(feed, NOW).status, "error")
})

test("one or two failed refreshes are transient: the source stays ok", () => {
  for (const count of [1, 2]) {
    const feed = { checked_at: checked(HOUR), parsing_error_count: count }
    assert.equal(getSourceHealth(feed, NOW).status, "ok", `count ${count}`)
  }
})

test("a disabled feed is paused, not an error", () => {
  const feed = { checked_at: checked(HOUR), disabled: true, parsing_error_count: 3 }
  assert.equal(getSourceHealth(feed, NOW).status, "paused")
})

test("a missing or invalid check time is unchecked", () => {
  assert.equal(getSourceHealth({}, NOW).status, "unchecked")
  assert.equal(getSourceHealth({ checked_at: "0001-01-01T00:00:00Z" }, NOW).status, "unchecked")
})

test("filters match one status or all", () => {
  const feeds = [
    { checked_at: checked(HOUR) },
    { checked_at: checked(3 * DAY) },
    { checked_at: checked(HOUR), parsing_error_count: 1 },
    { checked_at: checked(HOUR), disabled: true },
  ]
  const health = getSourceHealth(feeds[1], NOW)
  assert.equal(matchesSourceHealthFilter(health, SOURCE_HEALTH_FILTERS.STALE), true)
  assert.equal(matchesSourceHealthFilter(health, SOURCE_HEALTH_FILTERS.ERROR), false)
  assert.equal(matchesSourceHealthFilter(health, SOURCE_HEALTH_FILTERS.ALL), true)
})

test("short ages use minutes, hours and days", () => {
  assert.equal(formatShortAge(NOW - 20_000, NOW), "just now")
  assert.equal(formatShortAge(NOW - 12 * 60_000, NOW), "12 min ago")
  assert.equal(formatShortAge(NOW - 3 * HOUR, NOW), "3 h ago")
  assert.equal(formatShortAge(NOW - 50 * HOUR, NOW), "2 d ago")
  assert.equal(formatShortAge(NOW + HOUR, NOW), "just now")
})

test("the holder of saved links is never paused, stale, unchecked or failing", async () => {
  const { SAVED_LINKS_FEED_URL } = await import("./saved-links.js")
  const holder = {
    feed_url: SAVED_LINKS_FEED_URL,
    disabled: true,
    parsing_error_count: 9,
    checked_at: checked(30 * DAY),
  }
  const health = getSourceHealth(holder, NOW)
  assert.equal(health.status, "ok")
  assert.equal(matchesSourceHealthFilter(health, SOURCE_HEALTH_FILTERS.STALE), false)
  assert.equal(matchesSourceHealthFilter(health, SOURCE_HEALTH_FILTERS.ERROR), false)
  // Even with no check time at all, it stays ok.
  assert.equal(getSourceHealth({ ...holder, checked_at: undefined }, NOW).status, "ok")
})
