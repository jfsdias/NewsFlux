// What a read, unread or star change needs to know while it is on its way to the server.

const changesOnTheirWay = new Map()

/**
 * Registers a change. One that goes to the device long after it was made must not replace a later
 * one there: `getCurrent` gives the stories for which this is still the last.
 *
 * @param {number[]} entryIds
 * @param {Record<string, unknown>} updates
 */
export const trackChange = (entryIds, updates) => {
  const change = {}
  const getKeys = (entryId) => Object.keys(updates).map((field) => `${entryId}:${field}`)
  const keys = entryIds.flatMap((entryId) => getKeys(entryId))
  for (const key of keys) {
    changesOnTheirWay.set(key, change)
  }
  return {
    getCurrent: () =>
      entryIds.filter((entryId) =>
        getKeys(entryId).every((key) => changesOnTheirWay.get(key) === change),
      ),
    end: () => {
      for (const key of keys) {
        if (changesOnTheirWay.get(key) === change) {
          changesOnTheirWay.delete(key)
        }
      }
    },
  }
}

/**
 * Whether the app leaves the screen before `promise` settles. It may be closed from there without
 * another word.
 *
 * @param {Promise<unknown>} promise
 */
export const isLeavingBefore = async (promise) => {
  const listening = new AbortController()
  const leaving = new Promise((resolve) => {
    const check = () => {
      if (globalThis.document.visibilityState !== "visible") {
        resolve(true)
      }
    }
    globalThis.document.addEventListener("visibilitychange", check, { signal: listening.signal })
    check()
  })
  try {
    return await Promise.race([promise.then(() => false), leaving])
  } finally {
    listening.abort()
  }
}
