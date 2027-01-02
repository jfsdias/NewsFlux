// Offline read, unread and star changes, one record per entry. A record keeps, per field, the value
// the reader asked for and the value the server had before ("base"), and the entry's server
// `changed_at` when the change was made. Values are absolute, so sending one twice is harmless.
// On replay a change already on the server is dropped, and a change to an entry the server has
// changed since (another device or a rule) is dropped too: the newer server state wins.
const QUEUE_FIELDS = ["status", "starred"]

const oppositeValue = (field, value) => {
  if (field === "status") {
    return value === "read" ? "unread" : "read"
  }
  return !value
}

const isValidValue = (field, value) =>
  field === "status" ? value === "read" || value === "unread" : typeof value === "boolean"

// What the copy had before a change. Changes saved by earlier versions do not say.
export const getValueInCopy = ({ base, inCopy = base }) => inCopy

// Returns the next record, or null when every field is back to its base (nothing to send). Once a
// record was sent, answered or not, the server may no longer hold the base: going back is sent too.
export const mergeEntryChange = (record, { entryId, updates, entry, mayBeTaken = false, now }) => {
  const next = {
    entryId,
    feedId: record?.feedId ?? entry?.feed_id ?? entry?.feed?.id ?? null,
    baseChangedAt: record ? record.baseChangedAt : (entry?.changed_at ?? null),
    isSent: mayBeTaken || (record?.isSent ?? false),
    changes: { ...record?.changes },
    revision: (record?.revision ?? 0) + 1,
    updatedAt: now,
  }

  for (const field of QUEUE_FIELDS) {
    if (!Object.hasOwn(updates, field) || !isValidValue(field, updates[field])) {
      continue
    }
    const value = updates[field]
    // The UI only sends a change that differs from what it shows, so the opposite value is what
    // the server held when the field was first changed offline.
    const waiting = next.changes[field]
    const base = waiting?.base ?? oppositeValue(field, value)
    // The copy, with its counters, can be older than what the reader sees.
    const inCopy = waiting ? getValueInCopy(waiting) : (entry?.[field] ?? base)
    if (value === base && value === inCopy && !record?.isSent) {
      delete next.changes[field]
    } else {
      next.changes[field] = { value, base, inCopy }
    }
  }

  return Object.keys(next.changes).length > 0 ? next : null
}

// The records as they are when a request with them leaves, by entry ID.
export const markSent = (records) =>
  new Map(records.filter(Boolean).map((record) => [record.entryId, { ...record, isSent: true }]))

export const getPendingValues = (record) =>
  Object.fromEntries(Object.entries(record.changes).map(([field, { value }]) => [field, value]))

const toTime = (value) => (value ? Date.parse(value) : Number.NaN)

const changedElsewhere = (record, server) =>
  toTime(server?.changedAt) > toTime(record.baseChangedAt)

// What to send. `serverState(entryId)` returns what the server reports now: { status, starred,
// changedAt }, where a missing value is unknown (the change is then sent; it is idempotent).
export const planReplay = (records, serverState) => {
  const sends = new Map()
  const settled = []
  const conflicts = []

  for (const record of records) {
    const server = serverState(record.entryId)
    for (const [field, { value }] of Object.entries(record.changes)) {
      const current = server?.[field]
      if (current === value) {
        settled.push({ entryId: record.entryId, field, value, revision: record.revision })
      } else if (current !== undefined && changedElsewhere(record, server)) {
        conflicts.push({
          entryId: record.entryId,
          field,
          value: current,
          revision: record.revision,
        })
      } else {
        const key = `${field}:${value}`
        const group = sends.get(key) ?? { field, value, entries: [] }
        group.entries.push({ entryId: record.entryId, revision: record.revision })
        sends.set(key, group)
      }
    }
  }

  return { sends: [...sends.values()], settled, conflicts }
}

// Removes a field from a record once it is resolved, unless the reader changed it again meanwhile.
export const resolveRecordField = (record, field, revision) => {
  if (!record || record.revision !== revision || !record.changes[field]) {
    return record
  }
  const changes = { ...record.changes }
  delete changes[field]
  return Object.keys(changes).length > 0 ? { ...record, changes } : null
}

// Prepare the queue, counter and screen changes for fields that still match the replayed revision.
export const planSettlement = (records, settled) => {
  const changed = new Map()
  const moves = []
  const corrections = new Map()
  for (const { entryId, field, revision, value, corrected } of settled) {
    const record = changed.has(entryId) ? changed.get(entryId) : records.get(entryId)
    const next = resolveRecordField(record, field, revision)
    if (next === record) {
      continue
    }
    changed.set(entryId, next)
    if (corrected) {
      corrections.set(entryId, { ...corrections.get(entryId), [field]: value })
    }
    if (field === "status") {
      const from = getValueInCopy(record.changes.status)
      moves.push({ feedId: record.feedId, from, to: value })
    }
  }
  return { changed, moves, corrections }
}

// Unread count adjustments per feed for the pending status changes.
export const getPendingCounterDeltas = (records) => {
  const deltas = {}
  for (const { feedId, changes } of records) {
    const { status } = changes
    if (!status || status.value === getValueInCopy(status) || feedId === null) {
      continue
    }
    deltas[feedId] = (deltas[feedId] ?? 0) + (status.value === "read" ? -1 : 1)
  }
  return deltas
}
