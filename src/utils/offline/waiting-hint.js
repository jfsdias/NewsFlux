// Says, before anything opens the offline copy, that changes made without a connection still wait
// to be sent (see runtime.js). It holds only a "1": the queue in IndexedDB is what counts, and a
// wrong hint costs one look at it or a later refresh, never a change.
const WAITING_HINT_KEY = "nf-offline-waiting-v1"

export const mayHaveWaitingChanges = () => {
  try {
    return globalThis.localStorage.getItem(WAITING_HINT_KEY) !== null
  } catch {
    return false // disabled storage
  }
}

export const rememberWaitingChanges = (isWaiting) => {
  try {
    if (isWaiting) {
      globalThis.localStorage.setItem(WAITING_HINT_KEY, "1")
    } else {
      globalThis.localStorage.removeItem(WAITING_HINT_KEY)
    }
  } catch {
    // Disabled or full storage: the changes are sent once the app is idle, as without the hint.
  }
}
