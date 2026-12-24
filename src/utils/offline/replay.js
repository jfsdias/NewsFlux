import { markSent, planReplay, resolveRecordField } from "./action-queue"
import { withOwnChange } from "./taken-changes"

import { isNetworkUnavailableError } from "@/utils/safe-request-error"

const REPLAY_BATCH_SIZE = 100
// Larger offline gaps fall back to sending every queued change (each is idempotent).
const CHANGED_SCAN_LIMIT = 500

// No connection, rate limit, server error or expired session: queued changes wait for a later try.
const shouldRetryLater = (error) => {
  const status = error?.status
  return (
    isNetworkUnavailableError(error) || !status || status === 401 || status === 429 || status >= 500
  )
}

/**
 * Sends the changes that wait on the device. The caller holds the copy meanwhile, so a new change
 * calls `interrupt()` instead of waiting for the server's answer: what is left goes the next time.
 * It calls the returned function once it is on the device.
 */
const createReplay = ({ api, readStored, writeEntries, writeRecords }) => {
  /** @type {AbortController | null} */
  let requests = null
  let interruptions = 0

  const interrupt = () => {
    interruptions += 1
    requests?.abort()
    return () => {
      interruptions -= 1
    }
  }

  // Entries the server changed after the oldest queued change was made: { id -> entry }. An entry
  // that is not listed still has the state it had then.
  const getEntriesChangedSince = async (snapshot, signal) => {
    const times = snapshot
      .map(({ baseChangedAt }) => Date.parse(baseChangedAt))
      .filter((time) => Number.isFinite(time))
    if (times.length === 0) {
      return new Map()
    }
    const since = Math.floor(Math.min(...times) / 1000)
    const response = await api.get(
      `/v1/entries?changed_after=${since}&order=changed_at&direction=desc&limit=${CHANGED_SCAN_LIMIT}`,
      { signal },
    )
    return new Map((response?.entries ?? []).map((entry) => [entry.id, entry]))
  }

  // `records`: what waits, by entry ID, kept up to date by `writeRecords`.
  const send = async (store, records) => {
    if (interruptions > 0) {
      return { sent: 0, conflicts: 0, stopped: true }
    }
    requests = new AbortController()
    const { signal } = requests
    const snapshot = [...records.values()]
    let changedOnServer
    try {
      changedOnServer = await getEntriesChangedSince(snapshot, signal)
    } catch (error) {
      if (signal.aborted || shouldRetryLater(error)) {
        return { sent: 0, conflicts: 0, stopped: true }
      }
      // A server that cannot answer the query: every change is sent as it is.
      changedOnServer = new Map()
    }
    const stored = await readStored(
      store,
      snapshot.map(({ entryId }) => entryId),
    )
    const { sends, settled, conflicts } = planReplay(snapshot, (entryId) => {
      const entry = changedOnServer.get(entryId)
      const changedAt = stored.get(entryId)?.changed_here ? null : entry?.changed_at
      return entry && { status: entry.status, starred: entry.starred, changedAt }
    })

    const resolve = async (resolved) => {
      const changed = new Map()
      for (const { entryId, field, revision } of resolved) {
        const current = changed.has(entryId) ? changed.get(entryId) : records.get(entryId)
        changed.set(entryId, resolveRecordField(current, field, revision))
      }
      await writeRecords(store, changed)
    }

    // A conflict leaves the copy showing what the server has.
    const corrected = conflicts
      .filter(({ entryId }) => stored.has(entryId))
      .map(({ entryId, field, value }) => ({ ...stored.get(entryId), [field]: value }))
    await writeEntries(store, corrected)
    await resolve([...settled, ...conflicts])

    let sent = 0
    for (const { field, value, entries: group } of sends) {
      for (let start = 0; start < group.length; start += REPLAY_BATCH_SIZE) {
        if (signal.aborted) {
          return { sent, conflicts: conflicts.length, stopped: true }
        }
        const batch = group.slice(start, start + REPLAY_BATCH_SIZE)
        const entryIds = batch.map(({ entryId }) => entryId)
        // Noted before sending: the server may take these without the answer getting here.
        const kept = await readStored(store, entryIds)
        await writeEntries(
          store,
          [...kept.values()].map((entry) => withOwnChange(entry)),
        )
        await writeRecords(store, markSent(entryIds.map((entryId) => records.get(entryId))))
        try {
          await api.put("/v1/entries", { entry_ids: entryIds, [field]: value }, { signal })
        } catch (error) {
          if (signal.aborted || shouldRetryLater(error)) {
            return { sent, conflicts: conflicts.length, stopped: true }
          }
          // The server refused these entries (for example, deleted); retrying would not help.
        }
        await resolve(batch.map(({ entryId, revision }) => ({ entryId, field, revision })))
        sent += batch.length
      }
    }
    return { sent, conflicts: conflicts.length }
  }

  return { interrupt, send }
}

export default createReplay
