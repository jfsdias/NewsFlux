const listeners = new Set()
const batchListeners = new Set()

const publishTo = (targets, event, currentSessionRevision) => {
  if (event.sessionRevision !== currentSessionRevision || event.entryIds.length === 0) {
    return false
  }
  for (const listener of targets) {
    listener(event)
  }
  return true
}

export const subscribeEntryStatusMutationEvents = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// The caller supplies the current revision so obsolete settlements are discarded at the boundary.
export const publishEntryStatusMutationEvent = (event, currentSessionRevision) =>
  publishTo(listeners, event, currentSessionRevision)

// Statuses sent in batches (mark all, above, below, the selection, their Undo), after the server
// took each batch: `{ entryIds, targetStatus, sessionRevision }`. A channel of its own, because the
// followers of single changes keep totals that the bulk operations already settle themselves.
export const subscribeEntryStatusBatchEvents = (listener) => {
  batchListeners.add(listener)
  return () => batchListeners.delete(listener)
}

export const publishEntryStatusBatchEvent = (event, currentSessionRevision) =>
  publishTo(batchListeners, event, currentSessionRevision)
