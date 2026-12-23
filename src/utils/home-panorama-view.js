// The band's view over its rows (NF-0906): the selection (the grouping of about 1,750 titles) runs
// only when the rows or the feeds change; the read state is kept apart — a map by id over the
// candidates' members, applied after the selection — so a status event never regroups. Pure, no I/O;
// the hook in useHomePanorama.js feeds it. `groupCalls` counts the selections, so a test can prove a
// status event does not select again.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { selectPanoramaCandidates } from "./home-panorama.js"
/* eslint-enable import/extensions */

const EMPTY = Object.freeze([])

/**
 * Creates the view. `setRows`/`setFeeds` regroup; `applyStatusEvent` only re-marks the members.
 * `getCandidates` returns a stable array while nothing changed; `subscribe` follows the changes.
 */
export const createPanoramaView = () => {
  let rows = EMPTY
  let now = 0
  let feedsById = new Map()
  let memberIds = new Set()
  let memberStatusById = new Map()
  let statusById = new Map()
  let candidates = EMPTY
  let view = EMPTY
  let groupCalls = 0
  const listeners = new Set()

  const applyStatus = () => {
    if (statusById.size === 0) {
      view = candidates
      return
    }
    view = candidates.map((candidate) => ({
      ...candidate,
      entries: candidate.entries.map((member) => {
        const status = statusById.get(String(member.id))
        return status === undefined || status === member.status ? member : { ...member, status }
      }),
    }))
  }

  const recompute = () => {
    groupCalls += 1
    candidates = selectPanoramaCandidates(rows, { feedsById, now })
    memberIds = new Set()
    memberStatusById = new Map()
    for (const candidate of candidates) {
      for (const member of candidate.entries) {
        memberIds.add(String(member.id))
        memberStatusById.set(String(member.id), member.status)
      }
    }
    applyStatus()
  }

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    // New rows carry authoritative statuses, so the map starts empty.
    setRows(nextRows, nextNow) {
      rows = nextRows ?? EMPTY
      now = nextNow
      statusById = new Map()
      recompute()
      notify()
    },
    setFeeds(nextFeedsById) {
      feedsById = nextFeedsById ?? new Map()
      recompute()
      notify()
    },
    /**
     * One read/unread event (the shape `transitionHomeSession` reads): re-marks the candidates'
     * members. Returns whether the view changed.
     */
    applyStatusEvent({ entryIds, targetStatus, previousStatuses, outcome }) {
      if (!Array.isArray(entryIds) || entryIds.length === 0) {
        return false
      }
      if (targetStatus !== "read" && targetStatus !== "unread") {
        return false
      }
      let changed = false
      for (const id of entryIds) {
        const key = String(id)
        if (!memberIds.has(key)) {
          continue
        }
        const status =
          outcome === "rejected"
            ? (previousStatuses?.[id] ?? previousStatuses?.[key] ?? targetStatus)
            : targetStatus
        if (status !== "read" && status !== "unread") {
          continue
        }
        const current = statusById.get(key) ?? memberStatusById.get(key)
        if (current !== status) {
          statusById.set(key, status)
          changed = true
        }
      }
      if (changed) {
        applyStatus()
        notify()
      }
      return changed
    },
    getCandidates: () => view,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get groupCalls() {
      return groupCalls
    },
  }
}

export default createPanoramaView
