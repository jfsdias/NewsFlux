// eslint-disable-next-line import/extensions
import { createHomeCategoryLanes, projectHomeCategoryEntries } from "./home-category-projection.js"
// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { selectInitialHighlightIds } from "./home-editorial-projection.js"

const HOME_CATEGORY_LANE_MAX_ENTRIES = 3

const byPublishedAt = (left, right) =>
  Date.parse(right.published_at) - Date.parse(left.published_at) ||
  Number(left.id) - Number(right.id)

export const deduplicateHomeEntriesById = (entries) => {
  const seen = new Set()
  return entries.filter((entry) => {
    if (entry?.id === undefined || entry?.id === null || seen.has(entry.id)) {
      return false
    }
    seen.add(entry.id)
    return true
  })
}

// The request generation is intentionally absent: a refresh retains the committed projection
// until its canonical response succeeds.
export const createHomeSessionKey = ({ identityKey, showHiddenFeeds, pageSize, sessionRevision }) =>
  JSON.stringify({ identityKey, showHiddenFeeds, pageSize, sessionRevision })

const isOrderedIdSequence = (values) =>
  Array.isArray(values) &&
  values.every(
    (value) =>
      (typeof value === "number" && Number.isFinite(value)) ||
      (typeof value === "string" && value.length > 0),
  )

const sameOrderedIds = (left, right) =>
  isOrderedIdSequence(left) &&
  isOrderedIdSequence(right) &&
  left.length === right.length &&
  left.every((id, index) => String(id) === String(right[index]))

const isCategoryLaneSequence = (lanes) =>
  Array.isArray(lanes) &&
  lanes.every(
    (lane) =>
      lane &&
      ((typeof lane.categoryId === "number" && Number.isFinite(lane.categoryId)) ||
        (typeof lane.categoryId === "string" && lane.categoryId.length > 0)) &&
      isOrderedIdSequence(lane.entryIds),
  )

const sameCategoryLanes = (left, right) =>
  isCategoryLaneSequence(left) &&
  isCategoryLaneSequence(right) &&
  left.length === right.length &&
  left.every(
    (lane, index) =>
      String(lane.categoryId) === String(right[index].categoryId) &&
      sameOrderedIds(lane.entryIds, right[index].entryIds),
  )

// Disclosure follows the final rendered Home, not the intermediate personalized Recent order.
export const hasHomeEditorialCompositionChanged = (baseline, candidate) => {
  if (!baseline || !candidate) {
    return false
  }

  if (
    !isOrderedIdSequence(baseline.highlightIds) ||
    !isOrderedIdSequence(candidate.highlightIds) ||
    !isCategoryLaneSequence(baseline.categoryLanes) ||
    !isCategoryLaneSequence(candidate.categoryLanes) ||
    !isOrderedIdSequence(baseline.latestIds) ||
    !isOrderedIdSequence(candidate.latestIds)
  ) {
    return false
  }

  return (
    !sameOrderedIds(baseline.highlightIds, candidate.highlightIds) ||
    !sameCategoryLanes(baseline.categoryLanes, candidate.categoryLanes) ||
    !sameOrderedIds(baseline.latestIds, candidate.latestIds)
  )
}

// A canonical refresh updates entries returned by Miniflux while retaining older members
// of the committed Home session that fell outside the refreshed page.
export const mergeHomeSessionEntries = (previousEntries, refreshedEntries) => {
  const merged = deduplicateHomeEntriesById(refreshedEntries)
  const seen = new Set(merged.map(({ id }) => id))
  for (const entry of deduplicateHomeEntriesById(previousEntries)) {
    if (!seen.has(entry.id)) {
      merged.push(entry)
      seen.add(entry.id)
    }
  }
  return merged
}

// Keep the canonical page boundary separate from older retained Home session entries.
export const getHomePaginationBoundary = (entries) => {
  const timestamps = [
    ...new Set(entries.map(({ published_at }) => Math.floor(Date.parse(published_at) / 1000))),
  ].toSorted((left, right) => right - left)

  if (timestamps.length === 0) {
    return null
  }

  return timestamps[timestamps.length > 1 ? timestamps.length - 2 : 0]
}

export const getHomeTieDrainBucketSecond = ({
  entries,
  total,
  pageSize,
  consumedCount = entries?.length,
}) => {
  if (
    !Array.isArray(entries) ||
    pageSize <= 1 ||
    consumedCount !== pageSize ||
    !Number.isFinite(total) ||
    total <= consumedCount
  ) {
    return null
  }

  const seconds = entries.map(({ published_at }) => Math.floor(Date.parse(published_at) / 1000))
  if (!Number.isFinite(seconds[0]) || seconds.some((second) => second !== seconds[0])) {
    return null
  }

  return seconds[0]
}

export const createHomePaginationBoundary = ({
  entries,
  total,
  pageSize,
  consumedCount = entries?.length,
}) => {
  const cursor = getHomePaginationBoundary(entries)
  const bucketSecond = getHomeTieDrainBucketSecond({ entries, total, pageSize, consumedCount })

  return {
    cursor,
    ...(bucketSecond !== null && {
      tieDrain: { bucketSecond, beforeEntryId: null },
    }),
  }
}

export const inspectHomeTieDrainPage = ({
  entries,
  bucketSecond,
  beforeEntryId,
  pageSize,
  consumedCount = entries?.length,
  paginationEntries = entries,
}) => {
  if (!Array.isArray(entries) || consumedCount > pageSize) {
    return { advances: false, entries: [], exhausted: false, nextBeforeEntryId: beforeEntryId }
  }

  const ids = paginationEntries.map(({ id }) => Number(id))
  const previousId = beforeEntryId === null ? Infinity : Number(beforeEntryId)
  const idsAdvance = ids.every(
    (id, index) => Number.isSafeInteger(id) && id < (index === 0 ? previousId : ids[index - 1]),
  )
  if (entries.length > 0 && !idsAdvance) {
    return { advances: false, entries: [], exhausted: false, nextBeforeEntryId: beforeEntryId }
  }

  const bucketEntries = entries.filter(
    ({ published_at }) => Math.floor(Date.parse(published_at) / 1000) === bucketSecond,
  )
  return {
    advances: true,
    entries: bucketEntries,
    exhausted: consumedCount < pageSize,
    nextBeforeEntryId: entries.length > 0 ? ids.at(-1) : beforeEntryId,
  }
}

export const createHomeEditorialSession = ({
  requestKey,
  sessionRevision,
  entries,
  initialProjection,
  projectionApplied = false,
  disclosureVisible = false,
  scrollRoot = null,
}) => {
  const highlightIds = initialProjection?.highlightIds ?? selectInitialHighlightIds(entries)
  const highlighted = new Set(highlightIds)
  const pageEntries = deduplicateHomeEntriesById(entries)
  const unreadEntries = pageEntries.filter(({ status }) => status === "unread")
  const recentIds =
    initialProjection?.recentIds ??
    unreadEntries
      .filter((entry) => !highlighted.has(entry.id))
      .toSorted(byPublishedAt)
      .map((entry) => entry.id)

  return {
    requestKey,
    sessionRevision,
    highlightIds: [...highlightIds],
    recentIds: [...recentIds],
    categoryLanes:
      initialProjection?.categoryLanes ??
      createHomeCategoryLanes({
        entries,
        highlightIds,
        recentIds,
        maxEntriesPerCategory: HOME_CATEGORY_LANE_MAX_ENTRIES,
      }),
    // What there was to choose from when the order was made: later entries only go to its end, and
    // reading one takes no place from it.
    editionEntryIds: unreadEntries.map(({ id }) => id),
    // IDs in the initial canonical page cannot be inserted later by status settlement.
    observedEntryIds: pageEntries.map(({ id }) => id),
    pendingStatusById: {},
    projectionApplied: Boolean(projectionApplied),
    disclosureVisible: Boolean(projectionApplied && disclosureVisible),
    scrollRoot,
  }
}

const appendableRecentEntries = (session, entries) => {
  const observed = new Set(session.observedEntryIds)
  const highlighted = new Set(session.highlightIds)
  return deduplicateHomeEntriesById(entries)
    .filter(
      (entry) => entry.status === "unread" && !observed.has(entry.id) && !highlighted.has(entry.id),
    )
    .toSorted(byPublishedAt)
}

// Load-more extends the committed Recent tail with new canonical unread entries only.
export const appendHomeSessionEntries = (session, entries) => {
  const currentIds = deduplicateHomeEntriesById(entries).map(({ id }) => id)
  const observed = new Set(session.observedEntryIds)
  const unseenIds = currentIds.filter((id) => !observed.has(id))
  if (unseenIds.length === 0) {
    return session
  }

  const newRecentIds = appendableRecentEntries(session, entries).map(({ id }) => id)
  const recentIds = [...session.recentIds]
  const recentSet = new Set(recentIds)
  for (const id of newRecentIds) {
    if (!recentSet.has(id)) {
      recentIds.push(id)
      recentSet.add(id)
    }
  }

  return {
    ...session,
    recentIds,
    observedEntryIds: [...(session.observedEntryIds ?? []), ...unseenIds],
  }
}

export const projectHomeSession = (session, entries) => {
  const additionalRecentIds = appendableRecentEntries(session, entries).map(({ id }) => id)
  const recentIds = [...session.recentIds]
  const seenRecentIds = new Set(recentIds)
  for (const id of additionalRecentIds) {
    if (!seenRecentIds.has(id)) {
      recentIds.push(id)
      seenRecentIds.add(id)
    }
  }

  // Membership and order are committed for this Home session. Entry objects remain live so
  // readers can reflect read/star state without removing or promoting cards.
  return {
    highlightIds: [...session.highlightIds],
    recentIds,
    ...projectHomeCategoryEntries({ recentIds, categoryLanes: session.categoryLanes }),
  }
}

export const transitionHomeSession = (session, event) => {
  if (!session || event.sessionRevision !== session.sessionRevision) {
    return session
  }
  if (event.targetStatus !== "read" && event.targetStatus !== "unread") {
    return session
  }

  const pendingStatusById = { ...session.pendingStatusById }
  const pendingAfterSettlement = new Set(
    event.pendingEntryIds ??
      event.entryIds.filter(
        (id) => pendingStatusById[id] && pendingStatusById[id].targetStatus !== event.targetStatus,
      ),
  )
  const settledStatus = (id) =>
    event.outcome === "confirmed"
      ? event.targetStatus
      : (pendingStatusById[id]?.confirmedStatus ?? event.previousStatuses[id])

  for (const id of event.entryIds) {
    const pending = pendingStatusById[id]
    if (event.outcome === "intent") {
      pendingStatusById[id] = {
        previousStatus: pending?.previousStatus ?? event.previousStatuses[id],
        targetStatus: event.targetStatus,
        confirmedStatus: pending?.confirmedStatus ?? event.previousStatuses[id],
      }
      continue
    }
    if (pendingAfterSettlement.has(id)) {
      pendingStatusById[id] = {
        ...pending,
        confirmedStatus: settledStatus(id),
      }
      continue
    }
    delete pendingStatusById[id]
  }

  return { ...session, pendingStatusById }
}
