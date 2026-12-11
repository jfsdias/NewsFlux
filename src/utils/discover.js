/*
 * Discover (docs/adr/0004-discover-headlines-sidecar.md): closed vocabularies, setting sanitizers,
 * the headline payload normaliser and the filters that hide followed and blocked sources. Pure and
 * dependency-free so Node's test runner imports it directly.
 */

export const DISCOVER_REGIONS = Object.freeze(["BR", "WORLD"])

// Order is the chip order. NATION exists only for Brazil and WORLD only for World: Google News has
// no "world" section from inside the world, and World's nation section would be one country's.
export const DISCOVER_TOPICS = Object.freeze([
  "TOP",
  "NATION",
  "WORLD",
  "BUSINESS",
  "TECHNOLOGY",
  "SCIENCE",
  "ENTERTAINMENT",
  "SPORTS",
  "HEALTH",
])

const REGION_TOPICS = Object.freeze({
  BR: new Set(DISCOVER_TOPICS.filter((topic) => topic !== "WORLD")),
  WORLD: new Set(DISCOVER_TOPICS.filter((topic) => topic !== "NATION")),
})

export const DISCOVER_WORLD_EDITIONS = Object.freeze([
  "US",
  "PT",
  "GB",
  "ES",
  "FR",
  "DE",
  "AR",
  "MX",
])
export const MAX_WORLD_EDITIONS = 5
export const DISCOVER_REFRESH_MINUTES = Object.freeze([30, 60, 120])
export const MAX_BLOCKED_SOURCES = 200
const MAX_HOST_LENGTH = 253
const MAX_NAME_LENGTH = 120
const MAX_ITEMS = 50

// Keeps the allowed values of `value` in their first-seen order, without duplicates. An unusable
// or empty result falls back.
const sanitizeEnumList = (value, allowed, fallback, max = allowed.length) => {
  if (!Array.isArray(value)) {
    return fallback
  }
  const kept = [...new Set(value.filter((item) => allowed.includes(item)))].slice(0, max)
  return kept.length > 0 ? kept : fallback
}

export const sanitizeDiscoverRegions = (value, fallback) =>
  sanitizeEnumList(value, DISCOVER_REGIONS, fallback)

export const sanitizeDiscoverWorldEditions = (value, fallback) =>
  sanitizeEnumList(value, DISCOVER_WORLD_EDITIONS, fallback, MAX_WORLD_EDITIONS)

export const sanitizeDiscoverTopics = (value, fallback) =>
  sanitizeEnumList(value, DISCOVER_TOPICS, fallback)

// "https://www.Example.test/path" and "example.test" both read as "example.test". Anything that is
// not an http(s) URL or a bare host name reads as "".
export const normalizeSourceHost = (value) => {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return ""
  }
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
  let url
  try {
    url = new URL(candidate)
  } catch {
    return ""
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return ""
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "")
  const bare = host.startsWith("www.") ? host.slice(4) : host
  return bare.length > 0 && bare.length <= MAX_HOST_LENGTH && bare.includes(".") ? bare : ""
}

const cleanName = (value) =>
  typeof value === "string" ? value.replaceAll(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH) : ""

// [{ host, name }], one per host, newest last, at most MAX_BLOCKED_SOURCES (the oldest go first).
export const sanitizeDiscoverBlockedSources = (value, fallback = []) => {
  if (!Array.isArray(value)) {
    return fallback
  }
  const byHost = new Map()
  for (const item of value) {
    const host = normalizeSourceHost(item?.host)
    if (host) {
      byHost.delete(host)
      byHost.set(host, { host, name: cleanName(item?.name) || host })
    }
  }
  return [...byHost.values()].slice(-MAX_BLOCKED_SOURCES)
}

export const sanitizeDiscoverCategoryId = (value, fallback = null) =>
  Number.isSafeInteger(value) && value > 0 ? value : fallback

// The topics a region offers, in chip order, limited to the ones the user keeps.
export const topicsForRegion = (region, selectedTopics = DISCOVER_TOPICS) => {
  const offered = REGION_TOPICS[region] ?? new Set()
  return DISCOVER_TOPICS.filter((topic) => offered.has(topic) && selectedTopics.includes(topic))
}

// RSS-Bridge (and similar proxies) carry the real site in a query parameter of the feed URL.
const BRIDGE_PARAMETERS = ["url", "home_page"]

const hostsOfUrl = (value) => {
  const hosts = []
  const host = normalizeSourceHost(value)
  if (host) {
    hosts.push(host)
  }
  try {
    const { searchParams } = new URL(value)
    for (const name of BRIDGE_PARAMETERS) {
      for (const parameter of searchParams.getAll(name)) {
        const bridged = normalizeSourceHost(parameter)
        if (bridged) {
          hosts.push(bridged)
        }
      }
    }
  } catch {
    // Not a URL: nothing bridged.
  }
  return hosts
}

// Every host the user already follows: each feed's site and feed URL, plus the site an RSS-Bridge
// feed wraps.
export const followedSourceHosts = (feeds) => {
  const hosts = new Set()
  for (const feed of Array.isArray(feeds) ? feeds : []) {
    for (const value of [feed?.site_url, feed?.feed_url]) {
      if (typeof value === "string") {
        for (const host of hostsOfUrl(value)) {
          hosts.add(host)
        }
      }
    }
  }
  return hosts
}

const isHttpUrl = (value, { httpsOnly = false } = {}) => {
  if (typeof value !== "string") {
    return false
  }
  try {
    const url = new URL(value)
    const schemes = httpsOnly ? ["https:"] : ["http:", "https:"]
    return schemes.includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

const normalizeItem = (item) => {
  if (!item || typeof item !== "object") {
    return null
  }
  const title =
    typeof item.title === "string" ? item.title.replaceAll(/\s+/g, " ").trim().slice(0, 400) : ""
  const sourceHost = normalizeSourceHost(item.source_host || item.source_url)
  if (
    typeof item.id !== "string" ||
    !item.id ||
    !title ||
    !sourceHost ||
    !isHttpUrl(item.link, { httpsOnly: true }) ||
    !isHttpUrl(item.source_url)
  ) {
    return null
  }
  const published =
    typeof item.published_at === "string" ? Date.parse(item.published_at) : Number.NaN
  return {
    id: item.id,
    title,
    sourceName: cleanName(item.source_name) || sourceHost,
    sourceUrl: item.source_url,
    sourceHost,
    link: item.link,
    publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : null,
    topic: DISCOVER_TOPICS.includes(item.topic) ? item.topic : null,
    region: DISCOVER_REGIONS.includes(item.region) ? item.region : null,
    lang: typeof item.lang === "string" ? item.lang.slice(0, 16) : "",
  }
}

// The sidecar's payload, defensively: malformed items are dropped, ids stay unique.
export const normalizeHeadlinesResponse = (payload) => {
  const seen = new Set()
  const items = []
  for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
    const item = normalizeItem(raw)
    if (item && !seen.has(item.id)) {
      seen.add(item.id)
      items.push(item)
    }
    if (items.length >= MAX_ITEMS) {
      break
    }
  }
  const fetched =
    typeof payload?.fetched_at === "string" ? Date.parse(payload.fetched_at) : Number.NaN
  return {
    items,
    fetchedAt: Number.isFinite(fetched) ? new Date(fetched).toISOString() : null,
    stale: payload?.stale === true,
  }
}

// What Discover shows: headlines from sources the user neither follows nor blocked.
export const visibleHeadlines = (
  items,
  { followedHosts = new Set(), blockedSources = [] } = {},
) => {
  const blocked = new Set(blockedSources.map(({ host }) => host))
  return items.filter(
    ({ sourceHost }) => !followedHosts.has(sourceHost) && !blocked.has(sourceHost),
  )
}

// One or two letters for the source's avatar: no third-party favicons are fetched.
export const sourceMonogram = (name) => {
  const words = cleanName(name)
    .split(/[\s.\-_]+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
  if (words.length === 0) {
    return "?"
  }
  const letters =
    words.length === 1 ? [...words[0]].slice(0, 1) : [[...words[0]][0], [...words[1]][0]]
  return letters.join("").toLocaleUpperCase()
}

// Toggles one value in a list kept in `all`'s order. The last value cannot be removed, and a full
// list takes no more.
export const toggleListValue = (list, value, all, max = all.length) => {
  if (list.includes(value)) {
    return list.length > 1 ? list.filter((item) => item !== value) : list
  }
  return list.length < max ? all.filter((item) => item === value || list.includes(item)) : list
}

// Blocking a source: the newest block goes last and the oldest fall off past MAX_BLOCKED_SOURCES.
// A source that is already blocked moves to the end with its new name.
export const blockSource = (blockedSources, { host, name }) =>
  sanitizeDiscoverBlockedSources([...blockedSources, { host, name }], blockedSources)

export const unblockSource = (blockedSources, host) =>
  blockedSources.filter((source) => source.host !== host)

// Follow's exact duplicate check, the same one Add Feed makes: the discovered feed URL is already
// subscribed, character for character.
export const isFeedUrlFollowed = (feeds, feedUrl) =>
  (Array.isArray(feeds) ? feeds : []).some((feed) => feed?.feed_url === feedUrl)

// The folder Follow preselects: the one remembered from last time while it still exists, else the
// first folder. null when there are no folders.
export const pickFollowCategoryId = (categories, rememberedId) => {
  const list = Array.isArray(categories) ? categories : []
  if (list.some(({ id }) => id === rememberedId)) {
    return rememberedId
  }
  return list[0]?.id ?? null
}

// Milliseconds until auto refresh is due: 0 when overdue. The timer runs only while the page is
// visible, so a page that was hidden past its interval refreshes as soon as it is shown again.
export const msUntilRefresh = ({ lastLoadedAt, minutes, now }) =>
  Math.max(0, lastLoadedAt + minutes * 60_000 - now)
