import assert from "node:assert/strict"
import { test } from "node:test"

const { default: hasProviderReportedFeedError } = await import(
  new URL("feed-health.js", import.meta.url)
)

test("SUCCESS_RESET_ZERO_HIDES_INDICATOR", () => {
  assert.equal(hasProviderReportedFeedError({ parsing_error_count: 0 }), false)
})

test("ONE_OR_TWO_FAILURES_ARE_TRANSIENT_AND_SHOW_NOTHING", () => {
  assert.equal(hasProviderReportedFeedError({ disabled: false, parsing_error_count: 1 }), false)
  assert.equal(hasProviderReportedFeedError({ disabled: false, parsing_error_count: 2 }), false)
})

test("THREE_FAILURES_SHOW_INDICATOR", () => {
  assert.equal(hasProviderReportedFeedError({ disabled: false, parsing_error_count: 3 }), true)
  assert.equal(hasProviderReportedFeedError({ parsing_error_count: 12 }), true)
})

test("DISABLED_WITH_ERROR_COUNT_SUPPRESSES_ERROR_INDICATOR", () => {
  assert.equal(hasProviderReportedFeedError({ disabled: true, parsing_error_count: 2 }), false)
})

test("MISSING_ERROR_COUNT_SHOWS_NOTHING", () => {
  assert.equal(hasProviderReportedFeedError({}), false)
})

test("dashboard summarizes provider facts without inferring publication cadence", async () => {
  const { summarizeFeedHealth } = await import(new URL("feed-health.js", import.meta.url))
  const now = Date.parse("2026-01-02T00:00:00Z")
  const summary = summarizeFeedHealth(
    [
      { parsing_error_count: 2, disabled: true, checked_at: "2026-01-01T23:00:00Z" },
      { parsing_error_count: 1, checked_at: "2025-12-30T00:00:00Z" },
      { checked_at: "invalid" },
      { checked_at: "2026-01-03T00:00:00Z" },
      {},
    ],
    now,
  )
  assert.deepEqual(summary, {
    total: 5,
    errors: 2,
    errorUnknown: 3,
    disabled: 1,
    recent: 1,
    old: 1,
    unknown: 3,
  })
})

test("dashboard treats a check at the 24-hour boundary as recent", async () => {
  const { summarizeFeedHealth } = await import(new URL("feed-health.js", import.meta.url))
  const now = Date.parse("2026-01-02T00:00:00Z")
  assert.equal(summarizeFeedHealth([{ checked_at: "2026-01-01T00:00:00Z" }], now).recent, 1)
})

test("unknown error and check metadata remain unknown", async () => {
  const { summarizeFeedHealth } = await import(new URL("feed-health.js", import.meta.url))
  const feeds = [
    { parsing_error_count: null, checked_at: null },
    { parsing_error_count: -1, checked_at: "0001-01-01T00:00:00Z" },
    { parsing_error_count: 1.5, checked_at: "not a date" },
    { parsing_error_count: "bad", checked_at: "2100-01-01T00:00:00Z" },
    { parsing_error_count: 0, checked_at: "2026-01-01T00:00:00Z" },
  ]
  const result = summarizeFeedHealth(feeds, Date.parse("2026-01-02T00:00:00Z"))
  assert.equal(result.errorUnknown, 4)
  assert.equal(result.errors, 0)
  assert.equal(result.unknown, 4)
})

test("check timestamps require valid RFC3339 calendar dates and explicit timezones", async () => {
  const { feedCheckTime } = await import(new URL("feed-health.js", import.meta.url))
  const now = Date.parse("2026-12-31T00:00:00Z")
  for (const checked_at of [
    "0",
    "2026-02-30T12:00:00Z",
    "2025-02-29T12:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T00:00:00",
    "2026-01-01T00:00:00+24:00",
    "0001-01-01T00:00:00Z",
    "2027-01-01T00:00:00Z",
  ]) {
    assert.equal(feedCheckTime({ checked_at }, now), null, checked_at)
  }
  assert.equal(
    feedCheckTime({ checked_at: "2024-02-29T12:00:00.123456789Z" }, now),
    Date.parse("2024-02-29T12:00:00.123Z"),
  )
  assert.equal(
    feedCheckTime({ checked_at: "2026-01-01T01:00:00+01:00" }, now),
    Date.parse("2026-01-01T00:00:00Z"),
  )
})

test("disabled count requires an explicit boolean true", async () => {
  const { summarizeFeedHealth } = await import(new URL("feed-health.js", import.meta.url))
  assert.equal(
    summarizeFeedHealth([{ disabled: "true" }, { disabled: 1 }, { disabled: true }]).disabled,
    1,
  )
})

test("HOLDER_OF_SAVED_LINKS_NEVER_COUNTS_AS_ERROR_DISABLED_OR_OLD", async () => {
  const { feedCheckAge, providerErrorStatus, summarizeFeedHealth } = await import(
    new URL("feed-health.js", import.meta.url)
  )
  const { SAVED_LINKS_FEED_URL } = await import(new URL("saved-links.js", import.meta.url))
  const now = Date.parse("2026-11-29T12:00:00Z")
  const holder = {
    feed_url: SAVED_LINKS_FEED_URL,
    disabled: true,
    parsing_error_count: 12,
    checked_at: new Date(now - 40 * 24 * 60 * 60 * 1000).toISOString(),
  }
  assert.equal(hasProviderReportedFeedError(holder), false)
  assert.equal(providerErrorStatus(holder), "none")
  assert.equal(feedCheckAge(holder, now), "recent")
  assert.deepEqual(summarizeFeedHealth([holder], now), {
    total: 1,
    errors: 0,
    errorUnknown: 0,
    disabled: 0,
    recent: 1,
    old: 0,
    unknown: 0,
  })
})
