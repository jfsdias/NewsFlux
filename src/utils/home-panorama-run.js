// One panorama network run per account, independent of any mounted component (NF-0906): leaving
// Home during the load does not throw the work away — a second caller with the same context (session
// and identity) awaits the same promise. The run writes the cache when it ends, but only a COMPLETE
// one: a failed or discarded run writes nothing and starts no five-minute clock. Pure registry,
// I/O injected; the hook wires the real loader and cache.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { writePanoramaCache } from "./home-panorama-cache.js"
import loadPanoramaRows from "./home-panorama-loader.js"
/* eslint-enable import/extensions */

// Never a full network run more often than this per account.
export const MIN_RELOAD_MS = 5 * 60_000

/**
 * Creates the registry. `start({ account, cache, api, context, isRunCurrent })` returns the run's
 * promise: the loader's result, or null when the run failed or was discarded (the caller keeps what
 * it shows). `context` identifies the session and identity a run belongs to.
 */
export const createPanoramaRunRegistry = ({
  load = loadPanoramaRows,
  writeCache = writePanoramaCache,
  now = () => Date.now(),
} = {}) => {
  const activeRunsByAccount = new Map()
  const lastCompleteLoadAtByAccount = new Map()

  const start = ({ account, cache, api, context, isRunCurrent = () => true }) => {
    const existing = activeRunsByAccount.get(account)
    if (existing && existing.context === context) {
      return existing.promise
    }
    const promise = load({ cache, api, now: now(), isCurrent: isRunCurrent }).then((result) => {
      // A failed or discarded run writes no cache and starts no clock.
      if (!result?.complete) {
        return null
      }
      const { cutAt, maxId, rows } = result
      writeCache({ account, maxId, rows, ...(cutAt && { cutAt }) })
      lastCompleteLoadAtByAccount.set(account, now())
      return result
    })
    activeRunsByAccount.set(account, { promise, context })
    const cleanup = () => {
      if (activeRunsByAccount.get(account)?.promise === promise) {
        activeRunsByAccount.delete(account)
      }
    }
    void promise.then(cleanup, cleanup)
    return promise
  }

  return {
    start,
    // When the last COMPLETE run of the account ended; -Infinity when there was none.
    lastCompleteLoadAt: (account) =>
      lastCompleteLoadAtByAccount.get(account) ?? Number.NEGATIVE_INFINITY,
  }
}

export const panoramaRunRegistry = createPanoramaRunRegistry()
