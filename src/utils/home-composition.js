// What Home shows, once: Essentials first, then Highlights, category lanes and Recent, with no
// story repeated. Pure, no I/O, nothing persisted. Session membership and order come from
// home-editorial-session.js; this only removes repeats and refills Highlights left short.

/* eslint-disable import/extensions */
import { duplicateKey } from "./duplicate-projection.js"
import { selectBackfillCandidate } from "./home-editorial-projection.js"
/* eslint-enable import/extensions */

const ESSENTIALS_ENTRY_LIMIT = 250
const ESSENTIAL = Symbol("essential")
const NOT_SHOWN = Symbol("not shown")

/**
 * The Home entries Essentials ranks for one snapshot (the session commit or a refresh): the
 * loaded entries, the time and the read state as they were then. Load-more pages, reading on
 * scroll and the clock do not reorder Essentials until the next snapshot.
 */
export const createEssentialsSnapshot = ({ entries, now, limit = ESSENTIALS_ENTRY_LIMIT }) => {
  const loaded = entries.slice(0, limit)
  return {
    entries: loaded,
    now,
    readEntryIds: new Set(loaded.filter(({ status }) => status === "read").map(({ id }) => id)),
  }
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
const createKeysOf = (groups, duplicateOption) => {
  const groupIndexById = new Map()
  for (const [index, { entries }] of groups.entries()) {
    for (const member of entries) {
      groupIndexById.set(String(member.id), index)
    }
  }
  return (entry) => {
    const keys = [`id:${entry.id}`]
    const groupIndex = groupIndexById.get(String(entry.id))
    if (groupIndex !== undefined) {
      keys.push(`story:${groupIndex}`)
    }
    const duplicate = duplicateKey(entry, duplicateOption)
    if (duplicate !== null) {
      keys.push(`copy:${duplicate}`)
    }
    return keys
  }
}

/**
 * Home sections without repeats. `projection` is the session's `{ highlightIds, categoryLanes,
 * latestIds }`; `groups` are Essentials' story groups (empty when grouping is off);
 * `essentialsIds` the headlines Essentials shows (empty when it is off). The first place a story
 * appears keeps it: Essentials, then Highlights, lanes and Recent. Later copies are dropped and
 * listed under the kept entry in `othersById` (copies of an Essential are already listed there).
 * Highlights emptied by Essentials are refilled from Recent with the session's diversity rule; a
 * Highlight id with no loaded entry stays a vacant slot, as in the session.
 */
export const composeHomeSections = ({
  projection,
  entries,
  groups,
  duplicateOption,
  essentialsIds,
}) => {
  const entryById = new Map()
  for (const item of entries) {
    if (!entryById.has(String(item.id))) {
      entryById.set(String(item.id), item)
    }
  }
  const keysOf = createKeysOf(groups, duplicateOption)
  const ownerByKey = new Map()
  const othersById = new Map()
  const claim = (item, owner) => {
    for (const key of keysOf(item)) {
      if (!ownerByKey.has(key)) {
        ownerByKey.set(key, owner)
      }
    }
  }
  // The kept entry this one repeats: its id, ESSENTIAL, or NOT_SHOWN when the story is new.
  const ownerOf = (item) => {
    const key = keysOf(item).find((candidate) => ownerByKey.has(candidate))
    return key === undefined ? NOT_SHOWN : ownerByKey.get(key)
  }
  const keep = (id) => {
    const item = entryById.get(String(id))
    if (!item) {
      return true
    }
    const owner = ownerOf(item)
    if (owner === NOT_SHOWN) {
      claim(item, id)
      return true
    }
    if (owner !== ESSENTIAL && String(owner) !== String(id)) {
      othersById.set(owner, [...(othersById.get(owner) ?? []), item])
    }
    claim(item, owner)
    return false
  }

  for (const id of essentialsIds) {
    const item = entryById.get(String(id))
    if (item) {
      claim(item, ESSENTIAL)
    }
  }

  const highlightIds = projection.highlightIds.filter((id) => keep(id))
  const laneIds = projection.categoryLanes.flatMap(({ entryIds }) => entryIds)
  const recentOrder = [...laneIds, ...projection.latestIds]
  const refilled = new Set()
  while (highlightIds.length < projection.highlightIds.length) {
    const candidates = recentOrder
      .filter((id) => !refilled.has(String(id)))
      .map((id) => entryById.get(String(id)))
      .filter((item) => item && ownerOf(item) === NOT_SHOWN)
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
  const latestIds = projection.latestIds.filter((id) => keepRecent(id))
  return {
    highlightIds,
    categoryLanes,
    latestIds,
    readerRecentIds: [...categoryLanes.flatMap(({ entryIds }) => entryIds), ...latestIds],
    othersById,
  }
}
