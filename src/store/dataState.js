import { computed, map } from "nanostores"

import { settingsState } from "./settingsState"

import { clearSummaryCache } from "@/utils/article-summary-cache"
import { sortMixedLanguageArray } from "@/utils/locales"
import { selectStore } from "@/utils/nanostores"

const createResourceLoadState = () => ({
  hasSnapshot: false,
  snapshotRevision: 0,
  activity: "idle",
  error: null,
})

/** @returns {import("@/app-types").DataState} */
const createDefaultValue = (sessionRevision = 0) => ({
  sessionRevision,
  unreadInfo: {},
  unreadStarredCount: 0,
  unreadTodayCount: 0,
  starredCount: 0,
  historyCount: 0,
  knownCounts: {},
  feedsData: [],
  categoriesData: [],
  currentUser: null,
  version: "",
  verifiedAuthSessionKey: "",
  hasIntegrations: false,
  loadState: {
    catalog: createResourceLoadState(),
    counts: createResourceLoadState(),
    identity: createResourceLoadState(),
    serverInfo: createResourceLoadState(),
  },
  resourceRevisions: {
    catalog: 0,
    counts: 0,
    identity: 0,
    serverInfo: 0,
  },
})

export const dataState = map(createDefaultValue())
export const hasIntegrationsState = selectStore(dataState, ({ hasIntegrations }) => hasIntegrations)

const categoriesDataState = selectStore(dataState, ({ categoriesData }) => categoriesData)
const feedsDataState = selectStore(dataState, ({ feedsData }) => feedsData)
const unreadInfoState = selectStore(dataState, ({ unreadInfo }) => unreadInfo)
const languageState = selectStore(settingsState, ({ language }) => language)
const showHiddenFeedsState = selectStore(settingsState, ({ showHiddenFeeds }) => showHiddenFeeds)

export const catalogFeedsState = computed([feedsDataState, languageState], (feeds, language) =>
  sortMixedLanguageArray(feeds, "title", language),
)

export const catalogFeedsByIdState = computed(
  catalogFeedsState,
  (feeds) => new Map(feeds.map((feed) => [String(feed.id), feed])),
)

export const catalogCategoriesState = computed(
  [categoriesDataState, languageState],
  (categories, language) => sortMixedLanguageArray(categories, "title", language),
)

export const feedsState = computed([catalogFeedsState, unreadInfoState], (feeds, unreadInfo) =>
  feeds.map((feed) => ({
    ...feed,
    unreadCount: unreadInfo[feed.id] ?? 0,
  })),
)

const addFeedStatsToCategories = (categories, feeds) => {
  const categoryStatsById = new Map()

  for (const feed of feeds) {
    const categoryId = feed.category.id
    const stats = categoryStatsById.get(categoryId) ?? { unreadCount: 0, feedCount: 0 }
    stats.unreadCount += feed.unreadCount
    stats.feedCount += 1
    categoryStatsById.set(categoryId, stats)
  }

  return categories.map((category) => ({
    ...category,
    ...(categoryStatsById.get(category.id) ?? { unreadCount: 0, feedCount: 0 }),
  }))
}

export const categoriesState = computed([catalogCategoriesState, feedsState], (categories, feeds) =>
  addFeedStatsToCategories(categories, feeds),
)

const globallyHiddenCategoryIdSetState = computed(catalogCategoriesState, (categories) => {
  const hiddenCategoryIdSet = new Set()

  for (const category of categories) {
    if (category.hide_globally) {
      hiddenCategoryIdSet.add(category.id)
    }
  }

  return hiddenCategoryIdSet
})

const globallyHiddenFeedIdSetState = computed(
  [catalogFeedsState, globallyHiddenCategoryIdSetState],
  (feeds, hiddenCategoryIds) => {
    const hiddenFeedIdSet = new Set()

    for (const feed of feeds) {
      if (feed.hide_globally || hiddenCategoryIds.has(feed.category.id)) {
        hiddenFeedIdSet.add(feed.id)
      }
    }

    return hiddenFeedIdSet
  },
)

export const globallyHiddenFeedIdsState = globallyHiddenFeedIdSetState

export const visibleFeedsState = computed(
  [feedsState, globallyHiddenFeedIdSetState, showHiddenFeedsState],
  (feeds, hiddenFeedIds, showHiddenFeeds) =>
    feeds.filter((feed) => showHiddenFeeds || !hiddenFeedIds.has(feed.id)),
)

export const visibleCategoriesState = computed(
  [
    catalogCategoriesState,
    visibleFeedsState,
    globallyHiddenCategoryIdSetState,
    showHiddenFeedsState,
  ],
  (categories, visibleFeeds, hiddenCategoryIds, showHiddenFeeds) =>
    addFeedStatsToCategories(
      categories.filter((category) => showHiddenFeeds || !hiddenCategoryIds.has(category.id)),
      visibleFeeds,
    ),
)

export const isEntryScopeFullyVisible = (scope, sourceId) => {
  if (showHiddenFeedsState.get() || scope === "feed") {
    return true
  }
  if (!dataState.get().loadState.catalog.hasSnapshot) {
    return false
  }

  const hiddenFeedIds = globallyHiddenFeedIdSetState.get()
  switch (scope) {
    case "global": {
      return hiddenFeedIds.size === 0
    }
    case "category": {
      const categoryId = Number(sourceId)
      const category = catalogCategoriesState.get().find((candidate) => candidate.id === categoryId)
      if (!category) {
        return false
      }
      return (
        Boolean(category.hide_globally) ||
        catalogFeedsState
          .get()
          .every((feed) => feed.category.id !== categoryId || !hiddenFeedIds.has(feed.id))
      )
    }
    default: {
      return false
    }
  }
}

export const feedsGroupedByIdState = computed(visibleFeedsState, (feeds) => {
  const groupedFeeds = {}

  for (const feed of feeds) {
    const { id } = feed.category

    if (!groupedFeeds[id]) {
      groupedFeeds[id] = []
    }

    groupedFeeds[id].push(feed)
  }

  return groupedFeeds
})

export const unreadTotalState = computed(visibleFeedsState, (feeds) =>
  feeds.reduce((total, feed) => total + feed.unreadCount, 0),
)

// Undefined until the server has said how many: nothing is not zero.
export const knownUnreadTotalState = computed(
  [dataState, unreadTotalState],
  ({ knownCounts }, total) => (knownCounts.unreadInfo ? total : undefined),
)

const incrementResourceRevision = (resourceRevisions, resource) => ({
  ...resourceRevisions,
  [resource]: resourceRevisions[resource] + 1,
})

const withKnownCounts = (knownCounts, fields) =>
  fields.every((field) => knownCounts[field])
    ? knownCounts
    : { ...knownCounts, ...Object.fromEntries(fields.map((field) => [field, true])) }

const createResourceFieldSetter = (fieldName, resource) => (updater) => {
  const currentState = dataState.get()
  const currentValue = currentState[fieldName]
  const nextValue = typeof updater === "function" ? updater(currentValue) : updater
  // A total comes from the server; an updater only adjusts what is there.
  const knownCounts =
    resource === "counts" && typeof updater !== "function"
      ? withKnownCounts(currentState.knownCounts, [fieldName])
      : currentState.knownCounts

  if (Object.is(currentValue, nextValue)) {
    if (knownCounts !== currentState.knownCounts) {
      dataState.set({ ...currentState, knownCounts })
    }
    return
  }

  dataState.set({
    ...currentState,
    [fieldName]: nextValue,
    knownCounts,
    resourceRevisions: incrementResourceRevision(currentState.resourceRevisions, resource),
  })
}

const commitResourceData = (resource, resourceData, error = null) => {
  const currentState = dataState.get()

  dataState.set({
    ...currentState,
    ...resourceData,
    loadState: {
      ...currentState.loadState,
      [resource]: {
        hasSnapshot: true,
        snapshotRevision: currentState.loadState[resource].snapshotRevision + 1,
        activity: "idle",
        error,
      },
    },
    resourceRevisions: incrementResourceRevision(currentState.resourceRevisions, resource),
  })
}

export const getDataResourceRevision = (resource) => dataState.get().resourceRevisions[resource]

export const getDataSessionRevision = () => dataState.get().sessionRevision

export const setDataResourceLoadState = (resource, loadStateChanges) => {
  const currentState = dataState.get()
  const currentLoadState = currentState.loadState[resource]
  const hasLoadStateChanges = Object.entries(loadStateChanges).some(
    ([key, value]) => !Object.is(currentLoadState[key], value),
  )

  if (!hasLoadStateChanges) {
    return
  }

  dataState.set({
    ...currentState,
    loadState: {
      ...currentState.loadState,
      [resource]: { ...currentLoadState, ...loadStateChanges },
    },
  })
}

export const commitCatalogData = ({ feedsData, categoriesData }) =>
  commitResourceData("catalog", { feedsData, categoriesData })

// One of the two count requests may have failed: only the counts that came are known.
export const commitCountsData = (countsData, error = null) =>
  commitResourceData(
    "counts",
    {
      ...countsData,
      knownCounts: withKnownCounts(dataState.get().knownCounts, Object.keys(countsData)),
    },
    error,
  )

export const commitIdentityData = (currentUser) => commitResourceData("identity", { currentUser })

export const commitServerInfoData = (serverInfoData, error = null) =>
  commitResourceData("serverInfo", serverInfoData, error)

export const setCategoriesData = createResourceFieldSetter("categoriesData", "catalog")
export const setFeedsData = createResourceFieldSetter("feedsData", "catalog")
export const setHistoryCount = createResourceFieldSetter("historyCount", "counts")
export const setStarredCount = createResourceFieldSetter("starredCount", "counts")
export const setVerifiedServer = ({ authSessionKey, version }) => {
  const currentState = dataState.get()

  if (currentState.verifiedAuthSessionKey === authSessionKey && currentState.version === version) {
    return
  }

  dataState.set({
    ...currentState,
    verifiedAuthSessionKey: authSessionKey,
    version,
    resourceRevisions: incrementResourceRevision(currentState.resourceRevisions, "serverInfo"),
  })
}
export const setUnreadInfo = createResourceFieldSetter("unreadInfo", "counts")
// Entries read or unread here change the counts by feed ID. A count the server has not answered yet
// stays unknown: its answer will include them.
export const adjustUnreadInfo = (changesByFeedId) => {
  const { knownCounts } = dataState.get()
  setUnreadInfo((previous) => {
    const next = { ...previous }
    for (const [feedId, change] of Object.entries(changesByFeedId)) {
      if (knownCounts.unreadInfo || previous[feedId] !== undefined) {
        next[feedId] = Math.max(0, (previous[feedId] ?? 0) + change)
      }
    }
    return next
  })
}
// The Unread list of "All" came back empty: no visible feed has anything unread, whatever the
// per-feed counters (loaded before another client read the articles) still say.
export const clearVisibleUnreadCounts = () => {
  const stale = visibleFeedsState.get().filter((feed) => feed.unreadCount > 0)
  if (stale.length === 0) {
    return
  }
  setUnreadInfo((previous) => ({
    ...previous,
    ...Object.fromEntries(stale.map((feed) => [feed.id, 0])),
  }))
}
export const setUnreadStarredCount = createResourceFieldSetter("unreadStarredCount", "counts")
export const setUnreadTodayCount = createResourceFieldSetter("unreadTodayCount", "counts")
export const resetData = () => {
  clearSummaryCache()
  const nextSessionRevision = dataState.get().sessionRevision + 1
  dataState.set(createDefaultValue(nextSessionRevision))
}
