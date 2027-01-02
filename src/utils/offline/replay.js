import { getValueInCopy, markSent, planReplay } from "./action-queue"
import { withOwnChange } from "./taken-changes"

const REPLAY_BATCH_SIZE = 100
const CHANGED_PAGE_SIZE = 500

export const classifyRefusal = (status) => ([400, 413, 422].includes(status) ? "refused" : "stays")

// An answer that says the request never took effect. After a timeout, a server error or no answer
// it may have, so the app goes on counting that change as its own.
const wasNotTaken = (status) => status >= 400 && status < 500 && status !== 408

/**
 * Sends the changes that wait on the device. The caller holds the copy meanwhile, so a new change
 * calls `interrupt()` instead of waiting for the server's answer: what is left goes the next time.
 * It calls the returned function once it is on the device.
 */
const createReplay = ({
  api,
  readStored,
  readWaiting,
  settleWaiting,
  writeEntries,
  writeRecords,
}) => {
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

  // Keep one state per waiting ID, without retaining the article bodies from the pages. Read by ID:
  // a story that changes meanwhile, or at the same time as others, cannot slip between two pages.
  const getEntriesChangedSince = async (snapshot, signal) => {
    let oldest = Infinity
    let lowestId = Infinity
    let highestId = -Infinity
    for (const { entryId, baseChangedAt } of snapshot) {
      const time = Date.parse(baseChangedAt)
      if (Number.isFinite(time)) {
        oldest = Math.min(oldest, time)
      }
      lowestId = Math.min(lowestId, entryId)
      highestId = Math.max(highestId, entryId)
    }
    const changed = new Map()
    if (!Number.isFinite(oldest)) {
      return changed
    }
    const waiting = new Set(snapshot.map(({ entryId }) => entryId))
    const filters = new URLSearchParams({
      changed_after: String(Math.floor(oldest / 1000)),
      before_entry_id: String(highestId + 1),
      order: "id",
      direction: "asc",
      limit: String(CHANGED_PAGE_SIZE),
    })

    const firstCursor = lowestId - 1
    let cursor = firstCursor
    while (waiting.size > 0) {
      signal.throwIfAborted()
      filters.set("after_entry_id", String(cursor))
      let response
      try {
        response = await api.get(`/v1/entries?${filters}`, { signal })
      } catch (error) {
        // Compatibility with servers that reject the query itself.
        if (!signal.aborted && cursor === firstCursor && error?.status === 400) {
          return changed
        }
        throw error
      }
      const page = response?.entries
      if (!Array.isArray(page)) {
        throw new TypeError("Missing changed entries")
      }
      for (const { id, status, starred, changed_at } of page) {
        if (waiting.delete(id)) {
          changed.set(id, { status, starred, changed_at })
        }
      }
      const lastId = page.at(-1)?.id
      if (page.length < CHANGED_PAGE_SIZE || !(lastId > cursor)) {
        break
      }
      cursor = lastId
    }
    return changed
  }

  // `records`: what waits, by entry ID, kept up to date by `readWaiting` and `writeRecords`.
  const send = async (store, records) => {
    const result = { sent: 0, conflicts: 0, refused: 0 }
    const stop = () => ({ ...result, stopped: true })
    if (interruptions > 0) {
      return stop()
    }
    requests = new AbortController()
    const { signal } = requests
    const snapshot = [...records.values()]
    let changedOnServer
    try {
      changedOnServer = await getEntriesChangedSince(snapshot, signal)
    } catch {
      return stop()
    }
    if (signal.aborted) {
      return stop()
    }
    const stored = await readStored(
      store,
      snapshot.map(({ entryId }) => entryId),
    )
    if (signal.aborted) {
      return stop()
    }
    const { sends, settled, conflicts } = planReplay(snapshot, (entryId) => {
      const entry = changedOnServer.get(entryId)
      const changedAt = stored.get(entryId)?.changed_here ? null : entry?.changed_at
      return entry && { status: entry.status, starred: entry.starred, changedAt }
    })

    // Another tab may have changed or taken back some of these while the server answered: that is
    // what counts now, and it waits for its own turn.
    const stillWaiting = async (changes, field) => {
      await readWaiting(store)
      return changes.filter((change) => {
        const record = records.get(change.entryId)
        return record?.revision === change.revision && record.changes[field ?? change.field]
      })
    }

    // Merge all corrections for a story before writing it back.
    const corrected = new Map()
    const lost = await stillWaiting(conflicts)
    for (const { entryId, field, value } of lost) {
      const entry = corrected.get(entryId) ?? stored.get(entryId)
      if (entry) {
        corrected.set(entryId, { ...entry, [field]: value })
      }
    }
    await writeEntries(store, [...corrected.values()])
    await settleWaiting(store, [
      ...settled,
      ...lost.map((change) => ({ ...change, corrected: true })),
    ])
    result.conflicts = lost.length

    const sendBatch = async (planned, field, value) => {
      if (signal.aborted) {
        return false
      }
      const batch = await stillWaiting(planned, field)
      if (batch.length === 0) {
        return true
      }
      const entryIds = batch.map(({ entryId }) => entryId)
      const before = entryIds.map((entryId) => records.get(entryId))
      // Noted before sending: the server may take these without the answer getting here.
      const kept = await readStored(store, entryIds)
      await writeEntries(
        store,
        [...kept.values()].map((entry) => withOwnChange(entry)),
      )
      await writeRecords(store, markSent(before))

      try {
        await api.put("/v1/entries", { entry_ids: entryIds, [field]: value }, { signal })
      } catch (error) {
        const status = error?.status
        if (signal.aborted || !wasNotTaken(status)) {
          return false
        }
        // The server's time of these stories is not the app's own: what waits, and the stories of
        // a split not tried yet, must still be checked for newer changes the next time.
        const isRefused = classifyRefusal(status) === "refused"
        const single = isRefused && batch.length === 1
        const previousValue = single ? getValueInCopy(before[0].changes[field]) : undefined
        const [refused] = single ? await stillWaiting(batch, field) : []
        const current = await readStored(store, entryIds)
        await writeEntries(
          store,
          [...current.values()].map((entry) => ({
            ...entry,
            changed_here: kept.get(entry.id)?.changed_here,
            ...(refused && { [field]: previousValue }),
          })),
        )

        if (!isRefused) {
          return false
        }
        if (single) {
          await settleWaiting(store, [
            { ...batch[0], field, value: previousValue, corrected: true },
          ])
          result.refused += 1
        } else {
          for (const change of batch) {
            if (!(await sendBatch([change], field, value))) {
              return false
            }
          }
        }
        return true
      }

      await settleWaiting(
        store,
        batch.map((change) => ({ ...change, field, value })),
      )
      result.sent += batch.length
      return true
    }

    for (const { field, value, entries: group } of sends) {
      for (let start = 0; start < group.length; start += REPLAY_BATCH_SIZE) {
        const batch = group.slice(start, start + REPLAY_BATCH_SIZE)
        if (!(await sendBatch(batch, field, value))) {
          return stop()
        }
      }
    }
    return result
  }

  return { interrupt, send }
}

export default createReplay
