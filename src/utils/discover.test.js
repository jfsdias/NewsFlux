import assert from "node:assert/strict"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const discover = await import("./discover.js")
const {
  blockSource,
  DISCOVER_TOPICS,
  isFeedUrlFollowed,
  msUntilRefresh,
  pickFollowCategoryId,
  unblockSource,
  followedSourceHosts,
  MAX_BLOCKED_SOURCES,
  normalizeHeadlinesResponse,
  normalizeSourceHost,
  sanitizeDiscoverBlockedSources,
  sanitizeDiscoverCategoryId,
  sanitizeDiscoverRegions,
  sanitizeDiscoverTopics,
  sanitizeDiscoverWorldEditions,
  sourceMonogram,
  toggleListValue,
  topicsForRegion,
  visibleHeadlines,
} = discover

// Invented sources only (ADR 0004): no real outlet appears in this repository.
const item = (overrides = {}) => ({
  id: "a1",
  title: "Harbour lanterns relit after a quiet winter",
  source_name: "Example News",
  source_url: "https://www.example-news.test",
  source_host: "example-news.test",
  link: "https://news.google.com/rss/articles/invented-1",
  published_at: "2026-12-10T21:40:00Z",
  topic: "TOP",
  region: "WORLD",
  lang: "en-US",
  ...overrides,
})

test("hosts are lowercased, lose www. and ignore anything that is not http(s)", () => {
  assert.equal(normalizeSourceHost("https://WWW.Example-News.test/path?q=1"), "example-news.test")
  assert.equal(normalizeSourceHost("example-news.test"), "example-news.test")
  // eslint-disable-next-line unicorn/prefer-https -- the test feeds an http URL on purpose
  assert.equal(normalizeSourceHost("http://sub.example-news.test."), "sub.example-news.test")
  for (const value of ["", "ftp://example.test", "javascript:alert(1)", "localhost", null, 4]) {
    assert.equal(normalizeSourceHost(value), "", String(value))
  }
})

test("followed hosts include site and feed URLs and the site an RSS-Bridge feed wraps", () => {
  const hosts = followedSourceHosts([
    {
      site_url: "https://www.followed-daily.test/",
      feed_url: "https://feeds.followed-daily.test/rss",
    },
    {
      site_url: "https://bridge.example.test",
      feed_url:
        "https://bridge.example.test/?action=display&bridge=CssSelectorBridge&home_page=https%3A%2F%2Fbridged-weekly.test%2Fnews&format=Atom",
    },
    { site_url: "", feed_url: "https://bridge.example.test/?url=https://www.url-param.test/feed" },
    { site_url: null, feed_url: 7 },
  ])
  assert.ok(hosts.has("followed-daily.test"))
  assert.ok(hosts.has("feeds.followed-daily.test"))
  assert.ok(hosts.has("bridge.example.test"))
  assert.ok(hosts.has("bridged-weekly.test"))
  assert.ok(hosts.has("url-param.test"))
  assert.equal(hosts.size, 5)
})

test("followed and blocked sources are hidden from Discover", () => {
  const items = [
    item({
      id: "1",
      source_host: "followed-daily.test",
      source_url: "https://followed-daily.test",
    }),
    item({
      id: "2",
      source_host: "bridged-weekly.test",
      source_url: "https://bridged-weekly.test",
    }),
    item({
      id: "3",
      source_host: "blocked-gazette.test",
      source_url: "https://blocked-gazette.test",
    }),
    item({ id: "4" }),
  ].map((raw) => normalizeHeadlinesResponse({ items: [raw] }).items[0])
  const followedHosts = followedSourceHosts([
    { site_url: "https://www.followed-daily.test", feed_url: "https://followed-daily.test/rss" },
    { site_url: "", feed_url: "https://rss-bridge.test/?home_page=https://bridged-weekly.test" },
  ])
  const visible = visibleHeadlines(items, {
    followedHosts,
    blockedSources: [{ host: "blocked-gazette.test", name: "Blocked Gazette" }],
  })
  assert.deepEqual(
    visible.map(({ id }) => id),
    ["4"],
  )
})

test("the payload normaliser keeps well-formed items and drops the rest", () => {
  const result = normalizeHeadlinesResponse({
    items: [
      item(),
      item({ id: "a1" }),
      // eslint-disable-next-line unicorn/prefer-https -- a plain-http link must be refused
      item({ id: "b", link: "http://news.google.com/rss/articles/plain-http" }),
      item({ id: "c", link: "javascript:alert(1)" }),
      item({ id: "d", source_url: "ftp://example-news.test" }),
      item({ id: "e", title: " ".repeat(3) }),
      item({ id: 5 }),
      item({ id: "f", title: "  Spaced\n  title ", published_at: "not a date", topic: "OTHER" }),
    ],
    fetched_at: "2026-12-10T21:45:00Z",
    stale: true,
  })
  assert.deepEqual(
    result.items.map(({ id }) => id),
    ["a1", "f"],
  )
  assert.equal(result.items[0].sourceName, "Example News")
  assert.equal(result.items[0].sourceHost, "example-news.test")
  assert.equal(result.items[0].publishedAt, "2026-12-10T21:40:00.000Z")
  assert.equal(result.items[1].title, "Spaced title")
  assert.equal(result.items[1].publishedAt, null)
  assert.equal(result.items[1].topic, null)
  assert.equal(result.fetchedAt, "2026-12-10T21:45:00.000Z")
  assert.equal(result.stale, true)
  assert.deepEqual(normalizeHeadlinesResponse(null), { items: [], fetchedAt: null, stale: false })
})

test("the payload normaliser caps the list at 50", () => {
  const items = Array.from({ length: 70 }, (_, index) => item({ id: `n${index}` }))
  assert.equal(normalizeHeadlinesResponse({ items }).items.length, 50)
})

test("each region offers its own topics, in chip order", () => {
  assert.deepEqual(topicsForRegion("BR"), [
    "TOP",
    "NATION",
    "BUSINESS",
    "TECHNOLOGY",
    "SCIENCE",
    "ENTERTAINMENT",
    "SPORTS",
    "HEALTH",
  ])
  assert.ok(!topicsForRegion("WORLD").includes("NATION"))
  assert.ok(topicsForRegion("WORLD").includes("WORLD"))
  assert.deepEqual(topicsForRegion("WORLD", ["SPORTS", "NATION", "TOP"]), ["TOP", "SPORTS"])
  assert.deepEqual(topicsForRegion("MARS"), [])
})

test("setting sanitizers keep closed vocabularies, order and limits", () => {
  assert.deepEqual(sanitizeDiscoverRegions(["WORLD", "BR", "WORLD", "XX"], ["BR"]), ["WORLD", "BR"])
  assert.deepEqual(sanitizeDiscoverRegions([], ["BR"]), ["BR"])
  assert.deepEqual(sanitizeDiscoverRegions("BR", ["WORLD"]), ["WORLD"])
  assert.deepEqual(
    sanitizeDiscoverWorldEditions(["US", "PT", "GB", "ES", "FR", "DE", "BR"], ["US"]),
    ["US", "PT", "GB", "ES", "FR"],
  )
  assert.deepEqual(sanitizeDiscoverWorldEditions(["BR"], ["US"]), ["US"])
  assert.deepEqual(sanitizeDiscoverTopics(["SPORTS", "nope"], DISCOVER_TOPICS), ["SPORTS"])
  assert.equal(sanitizeDiscoverCategoryId(12), 12)
  for (const value of [0, -1, 1.5, "12", null, Number.NaN]) {
    assert.equal(sanitizeDiscoverCategoryId(value), null, String(value))
  }
})

test("blocked sources are unique hosts with names, newest kept, at most 200", () => {
  assert.deepEqual(
    sanitizeDiscoverBlockedSources([
      { host: "https://www.Blocked-Gazette.test/x", name: "  Blocked   Gazette " },
      { host: "nameless.test" },
      { host: "not a host", name: "Bad" },
      "junk",
      { host: "blocked-gazette.test", name: "Blocked Gazette (again)" },
    ]),
    [
      { host: "nameless.test", name: "nameless.test" },
      { host: "blocked-gazette.test", name: "Blocked Gazette (again)" },
    ],
  )
  const many = Array.from({ length: 230 }, (_, index) => ({ host: `s${index}.test`, name: "S" }))
  const kept = sanitizeDiscoverBlockedSources(many)
  assert.equal(kept.length, MAX_BLOCKED_SOURCES)
  assert.equal(kept[0].host, "s30.test")
  assert.deepEqual(sanitizeDiscoverBlockedSources("nope", []), [])
})

test("monograms take one or two letters", () => {
  assert.equal(sourceMonogram("Example News"), "EN")
  assert.equal(sourceMonogram("gazette"), "G")
  assert.equal(sourceMonogram("example-news.test"), "EN")
  assert.equal(sourceMonogram("  "), "?")
})

test("toggling keeps order, at least one value and the maximum", () => {
  const all = ["A", "B", "C"]
  assert.deepEqual(toggleListValue(["C"], "A", all), ["A", "C"])
  assert.deepEqual(toggleListValue(["A", "C"], "A", all), ["C"])
  assert.deepEqual(toggleListValue(["C"], "C", all), ["C"])
  assert.deepEqual(toggleListValue(["A", "B"], "C", all, 2), ["A", "B"])
})

test("blocking a source keeps it once, newest last, and unblocking removes only that host", () => {
  const first = blockSource([], {
    host: "https://www.Blocked-Gazette.test/x",
    name: "Blocked Gazette",
  })
  assert.deepEqual(first, [{ host: "blocked-gazette.test", name: "Blocked Gazette" }])
  const second = blockSource(first, { host: "other-paper.test", name: "Other Paper" })
  assert.deepEqual(
    blockSource(second, { host: "blocked-gazette.test", name: "Blocked Gazette Daily" }),
    [
      { host: "other-paper.test", name: "Other Paper" },
      { host: "blocked-gazette.test", name: "Blocked Gazette Daily" },
    ],
  )
  assert.deepEqual(blockSource(first, { host: "not a host", name: "Bad" }), first)
  assert.deepEqual(unblockSource(second, "blocked-gazette.test"), [
    { host: "other-paper.test", name: "Other Paper" },
  ])
  const full = Array.from({ length: MAX_BLOCKED_SOURCES }, (_, index) => ({
    host: `s${index}.test`,
    name: "S",
  }))
  const blocked = blockSource(full, { host: "newest.test", name: "Newest" })
  assert.equal(blocked.length, MAX_BLOCKED_SOURCES)
  assert.equal(blocked[0].host, "s1.test")
  assert.equal(blocked.at(-1).host, "newest.test")
})

test("the duplicate check compares the feed URL exactly", () => {
  const feeds = [{ feed_url: "https://feeds.example-news.test/rss.xml" }, {}, null]
  assert.equal(isFeedUrlFollowed(feeds, "https://feeds.example-news.test/rss.xml"), true)
  assert.equal(isFeedUrlFollowed(feeds, "https://feeds.example-news.test/rss.xml/"), false)
  assert.equal(isFeedUrlFollowed(feeds, "https://FEEDS.example-news.test/rss.xml"), false)
  assert.equal(isFeedUrlFollowed(undefined, "https://a.test/feed"), false)
})

test("Follow preselects the remembered folder while it exists, else the first", () => {
  const categories = [{ id: 3 }, { id: 9 }]
  assert.equal(pickFollowCategoryId(categories, 9), 9)
  assert.equal(pickFollowCategoryId(categories, 12), 3)
  assert.equal(pickFollowCategoryId(categories, null), 3)
  assert.equal(pickFollowCategoryId([], 9), null)
})

test("auto refresh is due one interval after the last load and never negative", () => {
  const base = { lastLoadedAt: 1_000_000, minutes: 30 }
  assert.equal(msUntilRefresh({ ...base, now: 1_000_000 }), 30 * 60_000)
  assert.equal(msUntilRefresh({ ...base, now: 1_000_000 + 10 * 60_000 }), 20 * 60_000)
  assert.equal(msUntilRefresh({ ...base, now: 1_000_000 + 31 * 60_000 }), 0)
})
