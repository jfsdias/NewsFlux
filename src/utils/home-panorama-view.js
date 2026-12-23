// The band's view over its rows (NF-0906): the selection (the grouping of about 1,750 titles) runs
// only when the rows or the feeds change; the read state is kept apart — the status events by id and
// time, applied after the selection — so a status event never regroups, and rows asked for before an
// event never undo it. Pure, no I/O; the hook in useHomePanorama.js feeds it. `groupCalls` counts the
// selections, so a test can prove a status event does not select again.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { selectPanoramaCandidates } from "./home-panorama.js"
/* eslint-enable import/extensions */

const EMPTY = Object.freeze([])

/**
 * Creates the view. `setRows`/`setFeeds` regroup; `applyStatusEvent` only re-marks the members.
 * `getCandidates` returns a stable array while nothing changed; `subscribe` follows the changes.
 */
const createPanoramaView = () => {
  let rows = EMPTY
  let now = 0
  let feedsById = new Map()
  let memberStatusById = new Map()
  // id -> { status, at }: every event since the shown rows were asked for, members or not.
  let eventById = new Map()
  let candidates = EMPTY
  let view = EMPTY
  let groupCalls = 0
  const listeners = new Set()

  const applyStatus = () => {
    if (eventById.size === 0) {
      view = candidates
      return
    }
    view = candidates.map((candidate) => ({
      ...candidate,
      entries: candidate.entries.map((member) => {
        const status = eventById.get(String(member.id))?.status
        return status === undefined || status === member.status ? member : { ...member, status }
      }),
    }))
  }

  const recompute = () => {
    groupCalls += 1
    candidates = selectPanoramaCandidates(rows, { feedsById, now })
    memberStatusById = new Map()
    for (const candidate of candidates) {
      for (const member of candidate.entries) {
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
    // Rows asked for at `loadedAt` carry the statuses of that instant: older events are settled in
    // them, newer ones still apply.
    setRows(nextRows, nextNow, loadedAt = nextNow) {
      rows = nextRows ?? EMPTY
      now = nextNow
      eventById = new Map([...eventById].filter(([, event]) => event.at > loadedAt))
      recompute()
      notify()
    },
    hasRows: () => rows.length > 0,
    // Another session or account: nothing of the previous one stays.
    reset() {
      rows = EMPTY
      eventById = new Map()
      recompute()
      notify()
    },
    setFeeds(nextFeedsById) {
      feedsById = nextFeedsById ?? new Map()
      recompute()
      notify()
    },
    /**
     * One read/unread event (the shape `transitionHomeSession` reads) at the instant `at`: re-marks
     * the candidates' members. Returns whether the view changed.
     */
    applyStatusEvent({ entryIds, targetStatus, previousStatuses, outcome }, at) {
      if (!Array.isArray(entryIds) || entryIds.length === 0) {
        return false
      }
      if (targetStatus !== "read" && targetStatus !== "unread") {
        return false
      }
      let changed = false
      for (const id of entryIds) {
        const key = String(id)
        const status =
          outcome === "rejected"
            ? (previousStatuses?.[id] ?? previousStatuses?.[key] ?? targetStatus)
            : targetStatus
        if (status !== "read" && status !== "unread") {
          continue
        }
        const current = eventById.get(key)?.status ?? memberStatusById.get(key)
        eventById.set(key, { status, at })
        if (memberStatusById.has(key) && current !== status) {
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
