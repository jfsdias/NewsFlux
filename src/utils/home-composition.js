// What Home shows, once: Essentials first, then Highlights, category lanes and Recent, with no
// story repeated. Pure, no I/O, nothing persisted. Session membership and order come from
// home-editorial-session.js; this only removes repeats and refills Highlights left short.

/* eslint-disable import/extensions */
import { duplicateKey } from "./duplicate-projection.js"
import { selectBackfillCandidate } from "./home-editorial-projection.js"
/* eslint-enable import/extensions */

const ESSENTIALS_ENTRY_LIMIT = 250
/** @type {Set<string>} */
const NO_IDS = new Set()
/** @type {(entry: object) => boolean} */
const isAlwaysNews = () => true

/**
 * The Home entries Essentials ranks for one snapshot (the session commit or a refresh): the
 * loaded entries, the entries read in the Essentials window that Home fetched with it
 * (`readEntries`, Essentials candidates only), the time and the read state as they were then.
 * Load-more pages, reading on scroll and the clock do not reorder Essentials until the next
 * snapshot. `readEntries` keeps only read entries that are not loaded already, each once.
 */
export const createEssentialsSnapshot = ({
  entries,
  now,
  readEntries = [],
  limit = ESSENTIALS_ENTRY_LIMIT,
}) => {
  const loaded = entries.slice(0, limit)
  const seen = new Set(entries.map(({ id }) => String(id)))
  const extra = readEntries.filter(
    (entry) =>
      entry?.status === "read" && !seen.has(String(entry.id)) && seen.add(String(entry.id)),
  )
  const ranked = extra.length > 0 ? [...loaded, ...extra] : loaded
  return {
    entries: ranked,
    now,
    readEntries: extra,
    readEntryIds: new Set(ranked.filter(({ status }) => status === "read").map(({ id }) => id)),
  }
}

/**
 * The entries Essentials works on: the loaded Home entries plus the snapshot's read entries that
 * are not loaded (pass them with mutes already applied). Returns `entries` itself when nothing is
 * added.
 */
export const withRecentReadEntries = (entries, readEntries) => {
  if (readEntries.length === 0) {
    return entries
  }
  const loaded = new Set(entries.map(({ id }) => String(id)))
  const extra = readEntries.filter((entry) => !loaded.has(String(entry.id)))
  return extra.length > 0 ? [...entries, ...extra] : entries
}

// Which snapshot entries are still visible (a mute or a hidden feed removes some), as a string
// that only changes when membership changes, never when an entry is read or starred.
export const liveSnapshotKey = (snapshot, entries) => {
  const live = new Set(entries.map(({ id }) => String(id)))
  return snapshot.entries
    .filter(({ id }) => live.has(String(id)))
    .map(({ id }) => String(id))
    .join(",")
}

export const snapshotEntriesFor = (snapshot, key) => {
  const kept = new Set(key === "" ? [] : key.split(","))
  return snapshot.entries.filter(({ id }) => kept.has(String(id)))
}

// Every identity an entry shares with others: its story group, its duplicate key, its own id.
// Computed once per entry and call (a duplicate key may parse a URL). An entry the reader split
// out of its story ("Show separately") keeps no duplicate key: it stands as its own story, so
// composition never folds it back under the copy it left.
const createKeysOf = (groups, duplicateOption, excludedEntryIds) => {
  const groupIndexById = new Map()
  for (const [index, { entries }] of groups.entries()) {
    for (const member of entries) {
      groupIndexById.set(String(member.id), index)
    }
  }
  const keysById = new Map()
  return (entry) => {
    const id = String(entry.id)
    let keys = keysById.get(id)
    if (keys === undefined) {
      keys = [`id:${id}`]
      const groupIndex = groupIndexById.get(id)
      if (groupIndex !== undefined) {
        keys.push(`story:${groupIndex}`)
      }
      const duplicate =
        excludedEntryIds !== undefined && excludedEntryIds.has(id)
          ? null
          : duplicateKey(entry, duplicateOption)
      if (duplicate !== null) {
        keys.push(`copy:${duplicate}`)
      }
      keysById.set(id, keys)
    }
    return keys
  }
}

// A Highlight that is not news goes to its hour among the other stories.
const putBack = (ids, items, entryById) => {
  const order = [...ids]
  for (const item of items) {
    const published = Date.parse(item.published_at)
    const place = order.findIndex(
      (id) => Date.parse(entryById.get(String(id))?.published_at) < published,
    )
    order.splice(place === -1 ? order.length : place, 0, item.id)
  }
  return order
}

/**
 * Home sections without repeats. `projection` is the session's `{ highlightIds, categoryLanes,
 * latestIds }`; `groups` are the story groups of the loaded entries (copies only when grouping is
 * off), already split by the session's `excludedEntryIds` ("Show separately"); `essentialsIds` the
 * headlines Essentials shows (empty when it is off). The first place a story appears keeps it:
 * Essentials, then the panorama band (`panoramaStories`: every loaded member of a story belongs to
 * the story's `id`), then Highlights, lanes and Recent. Later copies are dropped and listed in
 * `othersById` under the id of the entry that kept the story, an Essential's or a panorama story's
 * included, so every dropped entry stays one tap away. Highlights emptied by Essentials are
 * refilled from Recent with the session's diversity rule, with the stories that were unread when the
 * order was made (`editionEntryIds`; the ones unread now when absent): one that came later stays at
 * the end, and one read since keeps the place it took. A Highlight
 * id with no loaded entry stays a vacant slot, as in the session. With no `panoramaStories` the output is exactly as before.
 * What is not news is no Highlight: one that `standsOut` refuses goes on to Latest, one gathered at
 * the end of Home (`gatheredIds`) leaves, and the next story takes the place.
 */
export const composeHomeSections = ({
  projection,
  editionEntryIds,
  entries,
  groups,
  duplicateOption,
  essentialsIds,
  excludedEntryIds,
  panoramaStories = [],
  gatheredIds = NO_IDS,
  standsOut = isAlwaysNews,
}) => {
  const entryById = new Map()
  for (const item of entries) {
    if (!entryById.has(String(item.id))) {
      entryById.set(String(item.id), item)
    }
  }
  // Entry ids arrive as numbers or strings; the keys are strings.
  const excluded = new Set()
  for (const id of excludedEntryIds ?? []) {
    excluded.add(String(id))
  }
  const keysOf = createKeysOf(groups, duplicateOption, excluded)
  const ownerByKey = new Map()
  const othersById = new Map()
  const claim = (item, owner) => {
    for (const key of keysOf(item)) {
      if (!ownerByKey.has(key)) {
        ownerByKey.set(key, owner)
      }
    }
  }
  // The id of the kept entry this one repeats, or null when the story is new.
  const ownerOf = (item) => {
    for (const key of keysOf(item)) {
      const owner = ownerByKey.get(key)
      if (owner !== undefined) {
        return owner
      }
    }
    return null
  }
  const keep = (id) => {
    const item = entryById.get(String(id))
    if (!item) {
      return true
    }
    const owner = ownerOf(item)
    if (owner === null) {
      claim(item, id)
      return true
    }
    if (String(owner) !== String(id)) {
      const listed = othersById.get(owner)
      if (listed) {
        listed.push(item)
      } else {
        othersById.set(owner, [item])
      }
    }
    claim(item, owner)
    return false
  }

  for (const id of essentialsIds) {
    const item = entryById.get(String(id))
    if (item) {
      claim(item, id)
    }
  }

  // The panorama band claims its stories after Essentials and before Highlights: every loaded
  // member belongs to the story's id, so the story leaves Highlights, lanes and Latest, and any
  // other copy composition hides under it is listed in othersById under that id (the band adds it
  // to the row's articles), so nothing becomes unreachable.
  for (const story of panoramaStories) {
    for (const entryId of story?.entryIds ?? []) {
      const item = entryById.get(String(entryId))
      if (item) {
        claim(item, story.id)
      }
    }
  }

  const isHighlight = (id) => {
    const item = entryById.get(String(id))
    return item ? standsOut(item) : !gatheredIds.has(String(id))
  }
  const highlightIds = projection.highlightIds.filter((id) => isHighlight(id) && keep(id))
  const orderedLatestIds = putBack(
    projection.latestIds,
    projection.highlightIds
      .filter((id) => !isHighlight(id))
      .map((id) => entryById.get(String(id)))
      .filter(Boolean),
    entryById,
  )
  const laneIds = projection.categoryLanes.flatMap(({ entryIds }) => entryIds)
  const recentOrder = [...laneIds, ...orderedLatestIds]
    .map((id) => entryById.get(String(id)))
    .filter(Boolean)
  const editionIds = editionEntryIds && new Set(editionEntryIds)
  // By what was unread then, not by what is now: a refill that is read keeps its place.
  const refills = recentOrder.filter(({ id, status }) =>
    editionIds ? editionIds.has(id) : status === "unread",
  )
  const refilled = new Set()
  while (highlightIds.length < projection.highlightIds.length) {
    const candidates = refills.filter(
      (item) => !refilled.has(String(item.id)) && ownerOf(item) === null && standsOut(item),
    )
    const surviving = highlightIds.map((id) => entryById.get(String(id))).filter(Boolean)
    const next = selectBackfillCandidate(candidates, surviving)
    if (!next) {
      break
    }
    refilled.add(String(next.id))
    claim(next, next.id)
    highlightIds.push(next.id)
  }

  const keepRecent = (id) => !refilled.has(String(id)) && keep(id)
  const categoryLanes = projection.categoryLanes
    .map((lane) => ({ ...lane, entryIds: lane.entryIds.filter((id) => keepRecent(id)) }))
    .filter(({ entryIds }) => entryIds.length > 0)
  const latestIds = orderedLatestIds.filter((id) => keepRecent(id))
  return {
    highlightIds,
    categoryLanes,
    latestIds,
    readerRecentIds: [...categoryLanes.flatMap(({ entryIds }) => entryIds), ...latestIds],
    othersById,
  }
}

/**
 * Essentials items with the articles composition hid under them added to their "+N" list (copies
 * under the duplicate setting that are not in the Essential's story group), each once. Returns
 * `items` itself when nothing was added. A lone Essential that gains copies explains them as one
 * article.
 */
export const withHiddenOthers = (items, othersById) => {
  let changed = false
  const merged = items.map((item) => {
    const hidden = othersById.get(item.entry.id) ?? []
    const seen = new Set([item.entry.id, ...item.others.map(({ id }) => id)])
    const added = hidden.filter(({ id }) => !seen.has(id) && seen.add(id))
    if (added.length === 0) {
      return item
    }
    changed = true
    return { ...item, others: [...item.others, ...added], reason: item.reason ?? "duplicate" }
  })
  return changed ? merged : items
}
