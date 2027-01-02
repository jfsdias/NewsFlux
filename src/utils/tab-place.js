// Where the reader was on each tab, in memory only, so that coming back finds the same list at the
// same height. See docs/design/list-views.md.

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import * as statusEvents from "./entry-status-mutation-events.js"
// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { isHomeEditionOld } from "./home-edition.js"

const MAX_TAB_PLACES = 8
export const TAB_PLACE_AGE_MS = 30 * 60_000

// Home left at its top takes the next edition once the one it had is old.
const isDueForNewEdition = ({ home, place, snapshot }, now) =>
  Boolean(home) &&
  !place &&
  !snapshot.isHomeSnapshotOffline &&
  isHomeEditionOld(home.session.builtAt, now)

export const createTabPlaces = () => {
  const kept = new Map()
  // Raised when every place is dropped: a list loaded before that is not kept either.
  let stamp = 0

  /**
   * What is kept for a tab, or null when it starts at its top instead: another session, more than
   * 30 minutes, another request (refreshed, filtered or ordered otherwise) or a due edition of Home.
   *
   * @param {string} key
   * @param {{ sessionRevision: number, requestKeyOf?: Function, now?: number }} context
   */
  const peek = (key, { sessionRevision, requestKeyOf, now = Date.now() }) => {
    const record = kept.get(key)
    const isCurrent =
      record &&
      record.sessionRevision === sessionRevision &&
      now - record.leftAt <= TAB_PLACE_AGE_MS &&
      record.requestKey === requestKeyOf?.(record.snapshot) &&
      !isDueForNewEdition(record, now)
    return isCurrent ? record : null
  }

  return {
    peek,
    stamp: () => stamp,

    take(key, context) {
      const record = peek(key, context)
      kept.delete(key)
      return record
    },

    keep(key, record, now = Date.now()) {
      if (record.stamp !== undefined && record.stamp !== stamp) {
        return
      }
      kept.delete(key)
      kept.set(key, { ...record, leftAt: now })
      if (kept.size > MAX_TAB_PLACES) {
        kept.delete(kept.keys().next().value)
      }
    },

    /** Read or saved elsewhere: kept lists say so too. History and Saved are then other lists. */
    change(entryIds, fields) {
      const ids = new Set(entryIds)
      for (const [key, record] of kept) {
        if (
          (record.from === "history" && "status" in fields) ||
          (record.from === "starred" && "starred" in fields)
        ) {
          kept.delete(key)
        } else if (record.snapshot?.entries.some(({ id }) => ids.has(id))) {
          const entries = record.snapshot.entries.map((entry) =>
            ids.has(entry.id) ? { ...entry, ...fields } : entry,
          )
          record.snapshot = { ...record.snapshot, entries }
        }
      }
    },

    /** Another account, or a list marked read as a whole. */
    forget() {
      kept.clear()
      stamp += 1
    },
  }
}

export const tabPlaces = createTabPlaces()

statusEvents.subscribeEntryStatusBatchEvents(({ entryIds, targetStatus }) =>
  tabPlaces.change(entryIds, { status: targetStatus }),
)
statusEvents.subscribeEntryStatusMutationEvents(
  ({ entryIds, outcome, previousStatuses, targetStatus }) => {
    for (const id of entryIds) {
      const status = outcome === "rejected" ? previousStatuses[id] : targetStatus
      tabPlaces.change([id], { status })
    }
  },
)
