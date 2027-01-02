// Answers the entry list requests NewsFlux makes from the saved articles, with the filters,
// ordering and paging Miniflux applies. Only the parameters the app sends are supported.
const ENTRY_LIST_PATH = /^\/v1\/(?:entries|feeds\/(\d+)\/entries|categories\/(\d+)\/entries)$/

const ORDER_FIELDS = {
  id: (entry) => entry.id,
  published_at: (entry) => Date.parse(entry.published_at),
  changed_at: (entry) => Date.parse(entry.changed_at),
}

const toNumber = (value) => (value === null || value === "" ? null : Number(value))

// Returns the parsed query, or null for a request that is not an entry list.
export const parseEntryQuery = (url) => {
  const { pathname, searchParams } = new URL(url, "https://offline.invalid")
  const match = ENTRY_LIST_PATH.exec(pathname)
  if (!match) {
    return null
  }
  return {
    feedId: match[1] ? Number(match[1]) : null,
    categoryId: match[2] ? Number(match[2]) : null,
    params: searchParams,
  }
}

// IDs of feeds that globally visible lists leave out, hidden directly or through their category.
export const getGloballyHiddenFeedIds = ({ feeds, categories }) => {
  const hiddenCategoryIds = new Set(
    (categories ?? []).filter((category) => category.hide_globally).map(({ id }) => id),
  )
  return new Set(
    (feeds ?? [])
      .filter((feed) => feed.hide_globally || hiddenCategoryIds.has(feed.category?.id))
      .map(({ id }) => id),
  )
}

const stripTags = (html) => html.replaceAll(/<[^>]*>/g, " ")

const matchesSearch = (entry, terms) => {
  const text = `${entry.title ?? ""} ${stripTags(entry.content ?? "")}`.toLowerCase()
  return terms.every((term) => text.includes(term))
}

const matchesDate = (value, after, before) => {
  const seconds = Date.parse(value) / 1000
  return (after === null || seconds > after) && (before === null || seconds < before)
}

const createFilter = ({ feedId, categoryId, params }, hiddenFeedIds) => {
  const status = params.get("status")
  const starred = params.get("starred")
  const search = params.get("search")?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  const publishedAfter = toNumber(params.get("published_after"))
  const publishedBefore = toNumber(params.get("published_before"))
  const changedAfter = toNumber(params.get("changed_after"))
  const changedBefore = toNumber(params.get("changed_before"))
  const needsPublished = publishedAfter !== null || publishedBefore !== null
  const needsChanged = changedAfter !== null || changedBefore !== null
  const afterEntryId = toNumber(params.get("after_entry_id"))
  const beforeEntryId = toNumber(params.get("before_entry_id"))
  const globallyVisible = params.get("globally_visible") === "true"

  return (entry) => {
    const entryFeedId = entry.feed_id ?? entry.feed?.id
    return (
      (!status || entry.status === status) &&
      (starred !== "true" || entry.starred === true) &&
      (feedId === null || entryFeedId === feedId) &&
      (categoryId === null || entry.feed?.category?.id === categoryId) &&
      (!globallyVisible || !hiddenFeedIds.has(entryFeedId)) &&
      (afterEntryId === null || entry.id > afterEntryId) &&
      (beforeEntryId === null || entry.id < beforeEntryId) &&
      (!needsPublished || matchesDate(entry.published_at, publishedAfter, publishedBefore)) &&
      (!needsChanged || matchesDate(entry.changed_at, changedAfter, changedBefore)) &&
      (search.length === 0 || matchesSearch(entry, search))
    )
  }
}

// `total` counts every match, before offset and limit, like the server's.
export const runEntryQuery = (entries, query, { hiddenFeedIds = new Set() } = {}) => {
  const { params } = query
  const sortBy = ORDER_FIELDS[params.get("order")] ?? ORDER_FIELDS.published_at
  const sign = params.get("direction") === "asc" ? 1 : -1
  const matches = entries.filter(createFilter(query, hiddenFeedIds))
  const ordered =
    matches.length < 2
      ? matches
      : matches
          .map((entry) => ({ entry, order: sortBy(entry) }))
          .toSorted((a, b) => sign * (a.order - b.order || a.entry.id - b.entry.id))
          .map(({ entry }) => entry)

  const offset = toNumber(params.get("offset")) ?? 0
  const limit = toNumber(params.get("limit"))
  return {
    total: matches.length,
    entries: ordered.slice(offset, limit === null ? undefined : offset + limit),
  }
}
