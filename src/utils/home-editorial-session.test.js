import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const {
  appendHomeSessionEntries,
  createHomeEditorialSession,
  createHomePaginationBoundary,
  createHomeSessionKey,
  deduplicateHomeEntriesById,
  getHomePaginationBoundary,
  inspectHomeTieDrainPage,
  hasHomeEditorialCompositionChanged,
  mergeHomeSessionEntries,
  projectHomeSession,
  transitionHomeSession,
} = await import(new URL("home-editorial-session.js", import.meta.url))

const useArticleListSource = readFileSync(
  new URL("../hooks/useArticleList.js", import.meta.url),
  "utf8",
)

const entry = (id, time, feedId = id, status = "unread") => ({
  id,
  status,
  published_at: `2026-10-${String(time).padStart(2, "0")}T00:00:00Z`,
  feed: { id: feedId, category: { id: feedId } },
})

const loaded = [entry(1, 12), entry(2, 11), entry(3, 10), entry(4, 9), entry(5, 8)]
const defaultProjection = { highlightIds: [1, 2, 3], recentIds: [4, 5] }
const fields = {
  identityKey: "server:user",
  showHiddenFeeds: false,
  pageSize: 5,
  sessionRevision: 1,
}
const key = createHomeSessionKey(fields)
const start = (entries = loaded, initialProjection = defaultProjection, sessionRevision = 1) =>
  createHomeEditorialSession({
    requestKey: key,
    sessionRevision,
    entries,
    initialProjection,
  })
const event = (
  entryIds,
  targetStatus,
  outcome,
  previousStatus = "unread",
  sessionRevision = 1,
) => ({
  entryIds: Array.isArray(entryIds) ? entryIds : [entryIds],
  previousStatuses: Object.fromEntries(
    (Array.isArray(entryIds) ? entryIds : [entryIds]).map((id) => [id, previousStatus]),
  ),
  targetStatus,
  outcome,
  sessionRevision,
})
const setStatus = (entries, ids, status) =>
  entries.map((item) => (ids.includes(item.id) ? { ...item, status } : item))
const projection = (session, entries) => projectHomeSession(session, entries)
const projectedShape = ({ highlightIds, recentIds }) => ({
  highlightIds,
  recentIds,
  categoryLanes: [],
  latestIds: recentIds,
  readerRecentIds: recentIds,
})

test("home session key ignores refresh generation", () => {
  assert.equal(
    createHomeSessionKey({ ...fields, articleListRevision: 1 }),
    createHomeSessionKey({ ...fields, articleListRevision: 9 }),
  )
})

test("CONFIRMED_PRIMARY_READ_RETAINS_SLOT — Phase 2D keeps committed Highlights stable", () => {
  const initial = start()
  const pending = transitionHomeSession(initial, event(1, "read", "intent"), loaded)
  const confirmed = transitionHomeSession(
    pending,
    event(1, "read", "confirmed"),
    setStatus(loaded, [1], "read"),
  )

  assert.deepEqual(confirmed.highlightIds, [1, 2, 3])
  assert.deepEqual(projection(confirmed, setStatus(loaded, [1], "read")).highlightIds, [1, 2, 3])
})

test("CONFIRMED_SECONDARY_READ_RETAINS_SLOT — confirmed read does not backfill Highlights", () => {
  const readEntries = setStatus(loaded, [2], "read")
  const confirmed = transitionHomeSession(start(), event(2, "read", "confirmed"), readEntries)

  assert.deepEqual(confirmed.highlightIds, [1, 2, 3])
  assert.deepEqual(projection(confirmed, readEntries).highlightIds, [1, 2, 3])
})

test("CONFIRMED_RECENT_READ_RETAINS_POSITION — committed Recent order survives read settlement", () => {
  const initial = start(loaded, { highlightIds: [1, 2, 3], recentIds: [5, 4] })
  const readEntries = setStatus(loaded, [4], "read")
  const confirmed = transitionHomeSession(initial, event(4, "read", "confirmed"), readEntries)

  assert.deepEqual(projection(confirmed, readEntries).recentIds, [5, 4])
})

test("READER_STYLE_STATUS_CAN_CHANGE_WITHOUT_MEMBERSHIP_CHANGE", () => {
  const readEntries = setStatus(loaded, [1], "read")
  const committed = transitionHomeSession(start(), event(1, "read", "confirmed"), readEntries)

  assert.equal(readEntries.find(({ id }) => id === 1).status, "read")
  assert.deepEqual(projection(committed, readEntries).highlightIds, [1, 2, 3])
})

test("CONFIRMED_UNREAD_DOES_NOT_INSERT_NONCOMMITTED_ENTRY", () => {
  const readEntry = entry(6, 13, 6, "read")
  const initialEntries = [...loaded, readEntry]
  const initial = start(initialEntries)
  const unreadEntries = setStatus(initialEntries, [6], "unread")
  const confirmed = transitionHomeSession(
    initial,
    event(6, "unread", "confirmed", "read"),
    unreadEntries,
  )

  assert.deepEqual(projection(confirmed, unreadEntries), projectedShape(defaultProjection))
})

test("REJECTED_READ_DOES_NOT_CHANGE_PROJECTION after status rollback", () => {
  const initial = start()
  const pending = transitionHomeSession(initial, event(1, "read", "intent"), loaded)
  const rolledBack = transitionHomeSession(pending, event(1, "read", "rejected"), loaded)

  assert.deepEqual(projection(rolledBack, loaded), projectedShape(defaultProjection))
})

test("BATCHED_READS_DO_NOT_BACKFILL — exact committed Highlight order remains", () => {
  const readEntries = setStatus(loaded, [1, 2], "read")
  const confirmed = transitionHomeSession(start(), event([1, 2], "read", "confirmed"), readEntries)

  assert.deepEqual(projection(confirmed, readEntries).highlightIds, [1, 2, 3])
})

test("ZERO_UNREAD_SESSION_RETAINS_COMMITTED_PROJECTION", () => {
  const readEntries = setStatus(loaded, [1, 2, 3, 4, 5], "read")
  const confirmed = transitionHomeSession(
    start(),
    event([1, 2, 3, 4, 5], "read", "confirmed"),
    readEntries,
  )

  assert.deepEqual(projection(confirmed, readEntries), projectedShape(defaultProjection))
})

test("LOAD_MORE_APPENDS_WITHOUT_REORDER — newly loaded canonical entries follow committed Recent", () => {
  const initial = start(loaded, { highlightIds: [1, 2, 3], recentIds: [5, 4] })
  const loadedMore = [...loaded, entry(6, 7), entry(7, 6)]
  const appended = appendHomeSessionEntries(initial, loadedMore)

  assert.deepEqual(appended.highlightIds, [1, 2, 3])
  assert.deepEqual(appended.recentIds, [5, 4, 6, 7])

  const readSix = setStatus(loadedMore, [6], "read")
  const confirmed = transitionHomeSession(appended, event(6, "read", "confirmed"), readSix)
  assert.deepEqual(projection(confirmed, readSix).recentIds, [5, 4, 6, 7])
})

test("HOME_CATEGORY_LANES_FREEZE_ON_INITIAL_SNAPSHOT_AND_LOAD_MORE_GOES_TO_LATEST", () => {
  const categoryEntries = [
    { ...entry(1, 12), feed: { id: 1, category: { id: 1, title: "Highlights" } } },
    { ...entry(2, 11), feed: { id: 2, category: { id: 2, title: "Highlights" } } },
    { ...entry(3, 10), feed: { id: 3, category: { id: 3, title: "Highlights" } } },
    { ...entry(4, 9), feed: { id: 4, category: { id: 10, title: "World" } } },
    { ...entry(5, 8), feed: { id: 5, category: { id: 10, title: "World" } } },
    { ...entry(6, 7), feed: { id: 6, category: { id: 20, title: "Technology" } } },
  ]
  const initial = start(categoryEntries, { highlightIds: [1, 2, 3], recentIds: [4, 5, 6] })
  const laterEntries = [
    ...categoryEntries,
    { ...entry(7, 6), feed: { id: 7, category: { id: 10, title: "Renamed World" } } },
    { ...entry(8, 5), feed: { id: 8, category: { id: 30, title: "Science" } } },
    { ...entry(9, 4), feed: { id: 9, category: { id: 30, title: "Science" } } },
  ]
  const appended = appendHomeSessionEntries(initial, laterEntries)
  const projected = projection(appended, laterEntries)

  assert.deepEqual(appended.categoryLanes, [
    { categoryId: 10, categoryTitle: "World", entryIds: [4, 5] },
  ])
  assert.deepEqual(projected.categoryLanes, appended.categoryLanes)
  assert.deepEqual(projected.latestIds, [6, 7, 8, 9])
  assert.deepEqual(projected.readerRecentIds, [4, 5, 6, 7, 8, 9])
})

test("HOME_CATEGORY_LANE_CAP_SENDS_OTHER_INITIAL_ARTICLES_TO_LATEST", () => {
  const entries = [
    { ...entry(1, 12), feed: { id: 1, category: { id: 10, title: "World" } } },
    { ...entry(2, 11), feed: { id: 2, category: { id: 10, title: "World" } } },
    { ...entry(3, 10), feed: { id: 3, category: { id: 10, title: "World" } } },
    { ...entry(4, 9), feed: { id: 4, category: { id: 10, title: "World" } } },
  ]
  const session = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 7,
    entries,
    initialProjection: { highlightIds: [], recentIds: [1, 2, 3, 4] },
  })

  assert.deepEqual(session.categoryLanes, [
    { categoryId: 10, categoryTitle: "World", entryIds: [1, 2, 3] },
  ])
  assert.deepEqual(projection(session, entries).latestIds, [4])
  assert.deepEqual(projection(session, entries).readerRecentIds, [1, 2, 3, 4])
})

test("HOME_CATEGORY_LANES_DO_NOT_REORDER_AFTER_EXISTING_ENTRY_METADATA_REFRESH", () => {
  const categoryEntries = [
    { ...entry(1, 12), feed: { id: 1, category: { id: 10, title: "World" } } },
    { ...entry(2, 11), feed: { id: 2, category: { id: 10, title: "World" } } },
    { ...entry(3, 10), feed: { id: 3, category: { id: 20, title: "Science" } } },
    { ...entry(4, 9), feed: { id: 4, category: { id: 20, title: "Science" } } },
  ]
  const initial = start(categoryEntries, { highlightIds: [], recentIds: [1, 2, 3, 4] })
  const refreshedMetadata = categoryEntries.map((item) => ({
    ...item,
    published_at: item.id > 2 ? "2026-10-30T00:00:00Z" : "2026-10-01T00:00:00Z",
    feed: {
      ...item.feed,
      category: { id: item.id > 2 ? 10 : 20, title: "Renamed category" },
    },
  }))

  assert.deepEqual(initial.categoryLanes, [
    { categoryId: 10, categoryTitle: "World", entryIds: [1, 2] },
    { categoryId: 20, categoryTitle: "Science", entryIds: [3, 4] },
  ])
  assert.deepEqual(projection(initial, refreshedMetadata).categoryLanes, initial.categoryLanes)
  assert.deepEqual(projection(initial, refreshedMetadata).readerRecentIds, [1, 2, 3, 4])
})

test("HOME_CATEGORY_LANES_RETAINED_THROUGH_STATUS_AND_STALE_SESSION_EVENTS", () => {
  const categoryEntries = [
    { ...entry(1, 12), feed: { id: 1, category: { id: 10, title: "World" } } },
    { ...entry(2, 11), feed: { id: 2, category: { id: 10, title: "World" } } },
    { ...entry(3, 10), feed: { id: 3, category: { id: 20, title: "Science" } } },
  ]
  const initial = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 7,
    entries: categoryEntries,
    initialProjection: { highlightIds: [], recentIds: [1, 2, 3] },
  })
  const stale = transitionHomeSession(
    initial,
    event(1, "read", "confirmed", "unread", 6),
    categoryEntries,
  )
  const readUpdate = setStatus(categoryEntries, [1], "read")
  const current = transitionHomeSession(
    initial,
    event(1, "read", "confirmed", "unread", 7),
    readUpdate,
  )

  assert.equal(stale, initial)
  assert.deepEqual(current.categoryLanes, initial.categoryLanes)
  assert.deepEqual(projection(current, readUpdate).categoryLanes, initial.categoryLanes)
})

test("STAR_UNSTAR_NO_RECOMPOSE — star-only state keeps the committed projection", () => {
  const initial = start()
  const afterStar = transitionHomeSession(initial, event(1, "starred", "confirmed"), loaded)
  const afterUnstar = transitionHomeSession(afterStar, event(1, "unstarred", "confirmed"), loaded)

  assert.equal(afterStar, initial)
  assert.equal(afterUnstar, initial)
  assert.deepEqual(projection(afterUnstar, loaded), projectedShape(defaultProjection))
})

test("LATE_PROFILE_NO_RECOMPOSE — a late profile result cannot change a committed projection", () => {
  const initial = start()
  const before = projection(initial, loaded)
  const afterLateProfile = projection(initial, loaded)

  assert.deepEqual(afterLateProfile, before)
  assert.deepEqual(afterLateProfile, projectedShape(defaultProjection))
})

test("NEW_SESSION_REBUILDS_FROM_CURRENT_UNREAD", () => {
  const currentUnread = setStatus(loaded, [1], "read")
  const nextSession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 2,
    entries: currentUnread,
  })

  assert.equal(projection(nextSession, currentUnread).highlightIds.includes(1), false)
  assert.deepEqual(projection(nextSession, currentUnread).highlightIds, [2, 3, 4])
})

test("MANUAL_REFRESH_PRESERVES_PROJECTION_AND_APPENDS_NEW_UNREAD_TO_RECENT", () => {
  const initial = start(loaded, { highlightIds: [1, 3, 2], recentIds: [5, 4] })
  const refreshedEntries = [...setStatus(loaded, [1], "read"), entry(6, 13)]
  const refreshedSession = appendHomeSessionEntries(initial, refreshedEntries)

  assert.deepEqual(refreshedSession.highlightIds, [1, 3, 2])
  assert.deepEqual(refreshedSession.recentIds, [5, 4, 6])
  assert.deepEqual(projection(refreshedSession, refreshedEntries), {
    highlightIds: [1, 3, 2],
    recentIds: [5, 4, 6],
    categoryLanes: [],
    latestIds: [5, 4, 6],
    readerRecentIds: [5, 4, 6],
  })
  assert.equal(refreshedEntries.find(({ id }) => id === 1).status, "read")
})

test("REFRESH_MERGE_PRESERVES_SESSION_MEMBERS_AND_USES_CANONICAL_ENTRY_OBJECTS", () => {
  const canonicalUpdate = { ...loaded[0], title: "Fresh title", status: "read" }
  const merged = mergeHomeSessionEntries(loaded, [canonicalUpdate, entry(6, 13)])

  assert.deepEqual(
    merged.map(({ id }) => id),
    [1, 6, 2, 3, 4, 5],
  )
  assert.equal(merged[0], canonicalUpdate)
  assert.equal(
    merged.find(({ id }) => id === 2),
    loaded[1],
  )
})

test("HOME_CANONICAL_ENTRIES_DEDUPLICATE_IDS_WITHOUT_REPLACING_THE_FIRST_ENTRY", () => {
  const first = entry(1, 13)
  const duplicate = { ...first, title: "Duplicate response" }

  assert.deepEqual(deduplicateHomeEntriesById([first, entry(2, 12), duplicate]), [
    first,
    entry(2, 12),
  ])
})

test("HOME_INITIAL_DUPLICATES_KEEP_RAW_CURSOR_AND_LOAD_MORE_SEMANTICS", () => {
  const first = {
    ...entry(101, 18),
    published_at: "2026-10-18T12:00:00Z",
  }
  const second = {
    ...entry(102, 18),
    published_at: "2026-10-18T11:00:00Z",
  }
  const repeatedFirst = {
    ...entry(101, 18),
    published_at: "2026-10-18T10:00:00Z",
    title: "Repeated provider ID with a later boundary timestamp",
  }
  const response = { entries: [first, second, repeatedFirst], total: 3 }
  const visibleEntries = deduplicateHomeEntriesById(response.entries)

  assert.deepEqual(
    visibleEntries.map(({ id }) => id),
    [101, 102],
  )
  assert.equal(visibleEntries[0], first)
  assert.equal(getHomePaginationBoundary(response.entries), Date.parse(second.published_at) / 1000)
  assert.notEqual(
    getHomePaginationBoundary(response.entries),
    getHomePaginationBoundary(visibleEntries),
  )

  const handleResponsesSource = useArticleListSource.slice(
    useArticleListSource.indexOf("const handleResponses = ("),
    useArticleListSource.indexOf(
      "\nconst useArticleList =",
      useArticleListSource.indexOf("const handleResponses = ("),
    ),
  )

  assert.match(
    handleResponsesSource,
    /const homeEntries = isHome \? deduplicateHomeEntriesById\(canonicalEntries\) : canonicalEntries/,
  )
  assert.match(
    handleResponsesSource,
    /isHome && preserveHomeSession\s*\? mergeHomeSessionEntries\(contentState\.get\(\)\.entries, homeEntries\)\s*:\s*homeEntries/,
  )
  assert.match(handleResponsesSource, /setEntries\(preparedEntries\)/)
  assert.match(
    handleResponsesSource,
    /createHomePaginationBoundary\(\{[\s\S]*entries:[\s\S]*\?\? canonicalEntries,[\s\S]*consumedCount: response\.consumedCount,[\s\S]*total: response\.total/,
  )
  assert.match(
    handleResponsesSource,
    /setLoadMoreVisible\(\(response\.consumedCount \?\? canonicalEntries\.length\) < response\.total\)/,
  )
  assert.equal(response.entries.length < response.total, false)
  assert.equal(visibleEntries.length < response.total, true)
})

test("HOME_INITIAL_TRIPLE_DUPLICATE_PAGE_USES_RAW_TOTAL_FOR_LOAD_MORE", () => {
  const rawPage = [entry(101, 18), entry(101, 17), entry(101, 16)]
  const providerTotal = 3
  const visibleEntries = deduplicateHomeEntriesById(rawPage)

  assert.deepEqual(
    visibleEntries.map(({ id }) => id),
    [101],
  )
  assert.equal(rawPage.length < providerTotal, false)
  assert.equal(visibleEntries.length < providerTotal, true)
  assert.match(
    useArticleListSource,
    /setLoadMoreVisible\(\(response\.consumedCount \?\? canonicalEntries\.length\) < response\.total\)/,
  )
})

test("Home pagination boundary uses the second-oldest canonical timestamp for overlap", () => {
  const canonicalPage = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    published_at: new Date(Date.UTC(2026, 9, 18, 12, -index)).toISOString(),
  }))

  assert.equal(
    getHomePaginationBoundary(canonicalPage),
    Math.floor(Date.parse(canonicalPage[18].published_at) / 1000),
  )
  assert.equal(getHomePaginationBoundary([]), null)
})

test("Home pagination boundary starts a transient drain for a saturated one-second page", () => {
  const timestamp = "2026-10-18T12:00:00.250Z"
  const entries = Array.from({ length: 20 }, (_, index) => ({
    id: 20 - index,
    published_at: timestamp,
  }))
  assert.deepEqual(createHomePaginationBoundary({ entries, total: 21, pageSize: 20 }), {
    cursor: Math.floor(Date.parse(timestamp) / 1000),
    tieDrain: {
      bucketSecond: Math.floor(Date.parse(timestamp) / 1000),
      beforeEntryId: null,
    },
  })
  assert.equal(
    createHomePaginationBoundary({ entries, total: 20, pageSize: 20 }).tieDrain,
    undefined,
  )
})

test("session identity or visibility change discards old Highlights", () => {
  assert.notEqual(key, createHomeSessionKey({ ...fields, identityKey: "other" }))
  assert.notEqual(key, createHomeSessionKey({ ...fields, showHiddenFeeds: true }))
})

test("stale status settlement cannot mutate the current Home session", () => {
  const session = start()
  assert.equal(
    transitionHomeSession(session, event(1, "read", "confirmed", "unread", 0), loaded),
    session,
  )
})

test("a new Home session retains canonical Phase 2C order before personalization", () => {
  const session = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries: loaded,
  })
  assert.deepEqual(projection(session, loaded), projectedShape(defaultProjection))
})

test("retains an explicitly committed personalized projection", () => {
  const session = start(loaded, { highlightIds: [1, 3, 2], recentIds: [5, 4] })
  assert.deepEqual(
    projection(session, loaded),
    projectedShape({ highlightIds: [1, 3, 2], recentIds: [5, 4] }),
  )
})

test("intermediate Recent reordering is not a visible Home composition change when lanes absorb it", () => {
  const entries = Array.from({ length: 12 }, (_, index) => {
    const categoryId = (index % 3) + 701
    return {
      ...entry(7001 + index, 12 - index, categoryId),
      feed: { id: categoryId, category: { id: categoryId, title: `Category ${categoryId}` } },
    }
  })
  const baselineSession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries,
  })
  const baseline = projectHomeSession(baselineSession, entries)
  const reorderedRecentIds = [7004, 7007, 7010, 7005, 7008, 7011, 7006, 7009, 7012]
  const personalizedSession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries,
    initialProjection: {
      highlightIds: baseline.highlightIds,
      recentIds: reorderedRecentIds,
    },
  })
  const personalized = projectHomeSession(personalizedSession, entries)

  assert.notDeepEqual(reorderedRecentIds, baseline.recentIds)
  assert.deepEqual(personalized.categoryLanes, baseline.categoryLanes)
  assert.deepEqual(personalized.latestIds, baseline.latestIds)
  assert.equal(hasHomeEditorialCompositionChanged(baseline, personalized), false)
})

test("visible Secondary and Category Lane changes are part of the final Home comparison", () => {
  const entries = [
    ...[1, 2, 3].map((id) => entry(id, 12 - id, id)),
    ...[4, 5].map((id) => ({
      ...entry(id, 12 - id, 10),
      feed: { id: 10, category: { id: 10, title: "World" } },
    })),
    ...[6, 7].map((id) => ({
      ...entry(id, 12 - id, 20),
      feed: { id: 20, category: { id: 20, title: "Science" } },
    })),
  ]
  const baselineSession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries,
    initialProjection: { highlightIds: [1, 2, 3], recentIds: [4, 5, 6, 7] },
  })
  const baseline = projectHomeSession(baselineSession, entries)
  const secondarySession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries,
    initialProjection: { highlightIds: [1, 3, 2], recentIds: [4, 5, 6, 7] },
  })
  const secondary = projectHomeSession(secondarySession, entries)
  const laneSession = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries,
    initialProjection: { highlightIds: [1, 2, 4], recentIds: [3, 5, 6, 7] },
  })
  const laneChange = projectHomeSession(laneSession, entries)

  assert.equal(hasHomeEditorialCompositionChanged(baseline, secondary), true)
  assert.notDeepEqual(laneChange.categoryLanes, baseline.categoryLanes)
  assert.equal(hasHomeEditorialCompositionChanged(baseline, laneChange), true)
})

test("category lane order, lane entries, and Latest order each affect disclosure", () => {
  const baseline = {
    highlightIds: [1, 2, 3],
    categoryLanes: [
      { categoryId: 10, entryIds: [4, 5] },
      { categoryId: 20, entryIds: [6, 7] },
    ],
    latestIds: [8, 9],
  }

  assert.equal(
    hasHomeEditorialCompositionChanged(baseline, {
      ...baseline,
      categoryLanes: baseline.categoryLanes.toReversed(),
    }),
    true,
  )
  assert.equal(
    hasHomeEditorialCompositionChanged(baseline, {
      ...baseline,
      categoryLanes: [{ categoryId: 10, entryIds: [5, 4] }, baseline.categoryLanes[1]],
    }),
    true,
  )
  assert.equal(
    hasHomeEditorialCompositionChanged(baseline, { ...baseline, latestIds: [9, 8] }),
    true,
  )
  assert.equal(
    hasHomeEditorialCompositionChanged(baseline, {
      ...baseline,
      categoryLanes: [{ categoryId: 10, entryIds: [4, null] }],
    }),
    false,
  )
})

test("Home session accepts one committed disclosure decision and defaults it off", () => {
  const withoutDisclosure = start()
  const withDisclosure = createHomeEditorialSession({
    requestKey: key,
    sessionRevision: 1,
    entries: loaded,
    initialProjection: defaultProjection,
    projectionApplied: true,
    disclosureVisible: true,
  })

  assert.equal(withoutDisclosure.projectionApplied, false)
  assert.equal(withoutDisclosure.disclosureVisible, false)
  assert.equal(withDisclosure.projectionApplied, true)
  assert.equal(withDisclosure.disclosureVisible, true)
})

test("Home session mutations and Load More preserve the committed disclosure decision", () => {
  const initial = {
    ...start(),
    projectionApplied: true,
    disclosureVisible: false,
  }
  const appended = appendHomeSessionEntries(initial, [...loaded, entry(6, 7)])
  const transitioned = transitionHomeSession(appended, event(1, "read", "confirmed"), loaded)
  const projected = projection(transitioned, loaded)

  assert.equal(transitioned.projectionApplied, true)
  assert.equal(transitioned.disclosureVisible, false)
  assert.deepEqual(projected.highlightIds, initial.highlightIds)
  assert.deepEqual(transitioned.recentIds, [4, 5, 6])
})

test("load-more ignores already observed IDs and read entries", () => {
  const initial = start()
  const appended = appendHomeSessionEntries(initial, [
    ...loaded,
    entry(6, 7, 6, "read"),
    entry(7, 6),
  ])

  assert.deepEqual(appended.recentIds, [4, 5, 7])
  assert.deepEqual(appendHomeSessionEntries(appended, [...loaded, entry(7, 6)]), appended)
})

test("a skipped slot keeps a full Home second open until all 39 valid entries are visible", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: 40 - i,
    published_at: "2026-12-20T00:00:00Z",
  }))
  const first = { entries: rows.slice(1, 20), consumedCount: 20, total: 40, pageSize: 20 }
  const { tieDrain } = createHomePaginationBoundary(first)
  assert.ok(tieDrain)
  const replay = inspectHomeTieDrainPage({ ...first, ...tieDrain })
  assert.equal(replay.exhausted, false)
  assert.equal(replay.nextBeforeEntryId, 21)
  const next = inspectHomeTieDrainPage({
    ...first,
    ...tieDrain,
    entries: rows.slice(20),
    beforeEntryId: replay.nextBeforeEntryId,
  })
  assert.deepEqual(
    deduplicateHomeEntriesById([...first.entries, ...replay.entries, ...next.entries]),
    rows.slice(1),
  )
})
