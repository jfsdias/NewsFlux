import { atom } from "nanostores"

const EMPTY_ENTRY_IDS = new Set()

/**
 * Session-only "Show separately" splits on Home: the entry IDs the reader pulled out of their
 * story group for the snapshot they were reading. A plain atom, never persisted — no storage key,
 * no offline replay — so a reload starts clean, and `resetHomeCoverageSplits` clears it when the
 * Home snapshot refreshes (useHomeEssentialsModel calls it on every new session key).
 *
 * The splits carry the snapshot key they were made on: a split made on an older snapshot never
 * applies to the current one, even in the frame before the reset effect runs.
 */
export const homeCoverageSplitState = atom({ snapshotKey: null, entryIds: EMPTY_ENTRY_IDS })

/**
 * The exclusion set for `snapshotKey`: the splits made on that snapshot, or an empty set when the
 * splits belong to another (older) snapshot. Pass the state read by `useStore` as `state` so React
 * sees the dependency; by default the atom's current value is read.
 */
export const homeCoverageExcludedEntryIds = (snapshotKey, state = homeCoverageSplitState.get()) => {
  const current = state ?? homeCoverageSplitState.get()
  return current.snapshotKey === snapshotKey ? current.entryIds : EMPTY_ENTRY_IDS
}

/** Adds `entryId` to the current session's exclusion set (the split itself). */
export const splitHomeCoverageEntry = (entryId) => {
  const current = homeCoverageSplitState.get()
  const id = String(entryId)
  if (current.entryIds.has(id)) {
    return
  }
  const entryIds = new Set(current.entryIds)
  entryIds.add(id)
  homeCoverageSplitState.set({ ...current, entryIds })
}

/** Removes `entryId` from the exclusion set (the Undo of a split). */
export const unsplitHomeCoverageEntry = (entryId) => {
  const current = homeCoverageSplitState.get()
  const id = String(entryId)
  if (!current.entryIds.has(id)) {
    return
  }
  const entryIds = new Set(current.entryIds)
  entryIds.delete(id)
  homeCoverageSplitState.set({ ...current, entryIds })
}

/**
 * Starts a clean split session for `snapshotKey`, as the Home model does when the snapshot
 * refreshes: the previous snapshot's splits are dropped.
 */
export const resetHomeCoverageSplits = (snapshotKey) => {
  const current = homeCoverageSplitState.get()
  if (current.snapshotKey === snapshotKey && current.entryIds.size === 0) {
    return
  }
  homeCoverageSplitState.set({ snapshotKey, entryIds: EMPTY_ENTRY_IDS })
}
