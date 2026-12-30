import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

/* eslint-disable import/extensions -- Node's direct unit runner requires the extension */
import { getAttentionItems, getFeedFailureCount, getOpenableSiteUrl } from "./source-attention.js"
import { getSourceHealth } from "./source-health.js"
import { formatNavigationBadge, SOURCES_BADGE_MAX } from "./source-navigation.js"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const badge = (count) => formatNavigationBadge(count, { max: SOURCES_BADGE_MAX })
const lookup = (locale, key) => {
  let node = locale
  for (const part of key.split(".")) {
    node = node?.[part]
  }
  return node
}

const NOW = Date.parse("2026-11-29T12:00:00Z")
const DAY = 24 * 60 * 60 * 1000
const at = (msAgo) => new Date(NOW - msAgo).toISOString()

const feeds = [
  { id: 1, title: "Alpha ok", checked_at: at(1000), parsing_error_count: 0 },
  { id: 2, title: "Beta stale 3d", checked_at: at(3 * DAY + 1000), parsing_error_count: 0 },
  { id: 3, title: "Gamma error x3", checked_at: at(1000), parsing_error_count: 3 },
  { id: 4, title: "Delta paused", checked_at: at(1000), disabled: true, parsing_error_count: 5 },
  { id: 5, title: "Epsilon error x7", checked_at: at(1000), parsing_error_count: 7 },
  { id: 6, title: "Zeta stale 9d", checked_at: at(9 * DAY + 1000), parsing_error_count: 0 },
  { id: 7, title: "Eta unchecked", checked_at: "", parsing_error_count: 0 },
]
const healthByFeed = new Map(feeds.map((feed) => [feed.id, getSourceHealth(feed, NOW)]))

test("healthy and unchecked sources are not in the attention list", () => {
  const ids = new Set(getAttentionItems(feeds, healthByFeed).map(({ feed }) => feed.id))
  assert.equal(ids.has(1), false)
  assert.equal(ids.has(7), false)
})

test("errors first (most failures first), then paused, then stale (longest first)", () => {
  assert.deepEqual(
    getAttentionItems(feeds, healthByFeed).map(({ feed }) => feed.id),
    [5, 3, 4, 6, 2],
  )
})

test("ties are ordered by title and the input is not mutated", () => {
  const same = [
    { id: 11, title: "Bravo", checked_at: at(1000), parsing_error_count: 3 },
    { id: 12, title: "Alpha", checked_at: at(1000), parsing_error_count: 3 },
  ]
  const health = new Map(same.map((feed) => [feed.id, getSourceHealth(feed, NOW)]))
  assert.deepEqual(
    getAttentionItems(same, health).map(({ feed }) => feed.id),
    [12, 11],
  )
  assert.deepEqual(
    same.map(({ id }) => id),
    [11, 12],
  )
})

test("a feed without health data is skipped", () => {
  assert.deepEqual(getAttentionItems(feeds, new Map()), [])
})

test("failure count tolerates missing and malformed values", () => {
  assert.equal(getFeedFailureCount({ parsing_error_count: 3 }), 3)
  for (const value of [undefined, null, "x", -2, Number.NaN]) {
    assert.equal(getFeedFailureCount({ parsing_error_count: value }), 0)
  }
})

test("only http and https site addresses can be opened", () => {
  assert.equal(getOpenableSiteUrl({ site_url: "https://example.com/a" }), "https://example.com/a")
  assert.equal(getOpenableSiteUrl({ site_url: " https://example.com " }), "https://example.com/")
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "ftp://example.com",
    "example.com",
    "",
    null,
    undefined,
    42,
  ]) {
    assert.equal(getOpenableSiteUrl({ site_url: value }), null, String(value))
  }
})

test("a source shows its exact count up to 999, then 999+, and nothing at zero", () => {
  assert.equal(badge(0), null)
  assert.equal(badge(1), "1")
  assert.equal(badge(100), "100")
  assert.equal(badge(999), "999")
  assert.equal(badge(1000), "999+")
  assert.equal(badge(12_345), "999+")
})

test("every Sources and sidebar count is the shared CountBadge: 99 in the sidebar, 999 in Sources", () => {
  const badge = read("../components/ui/CountBadge.jsx")
  assert.match(badge, /max = RAIL_NAVIGATION_BADGE_MAX/)
  assert.match(badge, /srLabel/)
  const sources = read("../components/Sources/CategoryCard.jsx")
  const counts = sources.match(/<CountBadge[\s\S]*?\/>/g) ?? []
  assert.equal(counts.length, 2)
  for (const count of counts) {
    assert.match(count, /max=\{SOURCES_BADGE_MAX\}/)
    assert.match(count, /sources\.unread_count/)
  }
  const sidebar = read("../components/Sidebar/Sidebar.jsx")
  assert.equal((sidebar.match(/<CountBadge/g) ?? []).length, 3)
  assert.doesNotMatch(sidebar, /SOURCES_BADGE_MAX/)
  for (const file of ["SourcesPage.jsx", "CategoryCard.jsx"]) {
    assert.doesNotMatch(read(`../components/Sources/${file}`), /· \$\{[^}]*\} unread/)
  }
})

test("every sources.* string the Sources page asks for exists in the English locale", () => {
  const locale = JSON.parse(read("../locales/en-US.json"))
  for (const key of [
    "access_denied",
    "gone",
    "unreachable",
    "tls",
    "invalid_feed",
    "rate_limited",
    "server_error",
    "generic",
  ]) {
    assert.equal(typeof locale.sources.attention.error[key], "string", key)
  }
  const files = [
    "SourcesPage.jsx",
    "CategoryCard.jsx",
    "SourceShortcuts.jsx",
    "AttentionSection.jsx",
    "SourceHealthPill.jsx",
  ]
  const keys = new Set()
  for (const file of files) {
    const source = read(`../components/Sources/${file}`)
    for (const [, key] of source.matchAll(/polyglot\.t\(\s*"(sources\.[\w.]+)"/g)) {
      keys.add(key)
    }
    // The card's local helper t("...") resolves under sources.attention.
    for (const [, key] of source.matchAll(/\bt\(\s*"(\w+)"/g)) {
      keys.add(`sources.attention.${key}`)
    }
    for (const [, key] of source.matchAll(/\bt\(\s*`(\w+)_error`/g)) {
      keys.add(`sources.attention.${key}_error`)
    }
  }
  for (const key of ["disable_error", "resume_error"]) {
    keys.add(`sources.attention.${key}`)
  }
  for (const status of ["error", "paused", "stale", "unchecked"]) {
    keys.add(`sources.pill_${status}`)
  }
  assert.ok(keys.size > 30)
  for (const key of keys) {
    const value = lookup(locale, key)
    assert.equal(typeof value, "string", key)
  }
})

test("the Sources page has no hard-coded English labels left", () => {
  const source = ["SourcesPage.jsx", "CategoryCard.jsx", "SourceShortcuts.jsx"]
    .map((file) => read(`../components/Sources/${file}`))
    .join("\n")
  for (const text of [
    ">Add source<",
    'Search sources"',
    "No sources match",
    "Clear filters",
    "Not checked",
    "Update failed",
  ]) {
    assert.equal(source.includes(text), false, text)
  }
})

test("resuming a source checks it immediately after the provider accepts the change", () => {
  const hook = read("../hooks/useFeedOperations.js")
  assert.match(
    hook,
    /if \(!disabled\) \{[\s\S]*?await refreshFeed\(feedId\)[\s\S]*?refreshFeedData/,
  )
})
