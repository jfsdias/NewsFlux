import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { getPanoramaEntries, getUnreadEntryIdsSince } from "@/apis"
import {
  catalogFeedsByIdState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
} from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { settingsState } from "@/store/settingsState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import { getHomeIdentityKey } from "@/utils/home-page"
import {
  clearPanoramaCache,
  readPanoramaCache,
  writePanoramaCache,
} from "@/utils/home-panorama-cache"
import loadPanoramaRows from "@/utils/home-panorama-loader"
import createPanoramaView from "@/utils/home-panorama-view"

// The band loads after Home rendered its list and the browser went idle: requestIdleCallback
// with a 3 s timeout, or a 1.5 s timer where that is missing.
const IDLE_TIMEOUT_MS = 3000
const IDLE_FALLBACK_MS = 1500
// Never a full network run more often than this per account; within it the last result stays and
// only the unread ids are asked again.
const MIN_RELOAD_MS = 5 * 60_000

const EMPTY_ROWS = Object.freeze([])

const PANORAMA_API = { getPanoramaEntries, getUnreadEntryIdsSince }

// The account key of the cache, as resolveAccount in readingSignalsState.js computes it:
// the continuity fingerprint of the Home identity key, remembered per key.
const digestByIdentityKey = new Map()
const resolvePanoramaAccount = async () => {
  const key = getHomeIdentityKey(homeIdentityState.get())
  if (!key) {
    return null
  }
  if (!digestByIdentityKey.has(key)) {
    digestByIdentityKey.set(key, await continuityFingerprint(key))
  }
  return digestByIdentityKey.get(key)
}

// One network run per account, independent of any mounted component: leaving Home during the load
// does not throw the work away, and a second caller (Home again, the same session and identity)
// awaits the same promise. The run writes the cache when it ends — only a complete one — and only a
// complete run starts the five-minute clock.
const activeRunsByAccount = new Map()
const lastCompleteLoadAtByAccount = new Map()

const startPanoramaRun = ({ account, cache, sessionRevision, identityKey }) => {
  const existing = activeRunsByAccount.get(account)
  if (
    existing &&
    existing.sessionRevision === sessionRevision &&
    existing.identityKey === identityKey
  ) {
    return existing.promise
  }
  const isCurrent = () =>
    getDataSessionRevision() === sessionRevision &&
    getHomeIdentityKey(homeIdentityState.get()) === identityKey
  const promise = loadPanoramaRows({ cache, api: PANORAMA_API, now: Date.now(), isCurrent }).then(
    (result) => {
      // A failed or discarded run writes no cache and starts no clock.
      if (result && result.complete) {
        writePanoramaCache({ account, maxId: result.maxId, rows: result.rows })
        lastCompleteLoadAtByAccount.set(account, Date.now())
      }
      return result
    },
  )
  activeRunsByAccount.set(account, { promise, sessionRevision, identityKey })
  const cleanup = () => {
    if (activeRunsByAccount.get(account)?.promise === promise) {
      activeRunsByAccount.delete(account)
    }
  }
  void promise.then(cleanup, cleanup)
  return promise
}

const scheduleWhenIdle = (callback) => {
  if (typeof globalThis.requestIdleCallback === "function") {
    const idleId = globalThis.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS })
    return () => {
      if (typeof globalThis.cancelIdleCallback === "function") {
        globalThis.cancelIdleCallback(idleId)
      }
    }
  }
  const timer = globalThis.setTimeout(callback, IDLE_FALLBACK_MS)
  return () => globalThis.clearTimeout(timer)
}

/**
 * The Home panorama band's data (NF-0906): the headline rows of the last 24 h and the candidates
 * selected from them. `snapshotKey` changes with every loaded Home snapshot (requestKey plus the
 * session's snapshotRevision); nothing starts before a snapshot is loaded (null). The cached rows
 * are applied as soon as the account is known, without idle wait or network; the network run
 * starts once the browser is idle and never more often than every five minutes per account —
 * within that only the unread ids are asked again. With `navigator.connection.saveData` only the
 * cached rows are used, no request. Off (`enabled` false): no request, no cache read, nothing
 * shown, and the cache is cleared.
 *
 * No jumping: the previous stories stay while a new load runs; a new result is applied at once when
 * `atTop` is true, otherwise it waits until `atTop` is true again. Results of an old snapshot,
 * session or account are discarded. Read-state events update the members' status through the view,
 * so a story opened from the band looks read at once — without regrouping.
 */
const useHomePanorama = ({ enabled, snapshotKey, atTop }) => {
  // The view holds the selection; grouping runs only when the rows or the feeds change.
  const [view] = useState(() => createPanoramaView())
  const candidates = useSyncExternalStore(view.subscribe, view.getCandidates, view.getCandidates)

  // The rows and the instant they were applied: the window slides with the rows, not the render.
  const pendingRef = useRef(null)
  const atTopRef = useRef(atTop)

  useEffect(() => {
    atTopRef.current = atTop
  }, [atTop])

  // A result that waited for the top is applied as soon as the reader is back at the top.
  useEffect(() => {
    if (atTop && pendingRef.current !== null) {
      const pending = pendingRef.current
      pendingRef.current = null
      view.setRows(pending.rows, pending.now)
    }
  }, [atTop, view])

  // The feeds the selection knows: the catalog, minus the globally hidden ones unless they are
  // shown. These do not change with the unread counters, so counting does not regroup.
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const hiddenFeedIds = useStore(globallyHiddenFeedIdsState)
  const showHiddenFeeds = useStore(settingsState, { keys: ["showHiddenFeeds"] })
  const feedsById = useMemo(() => {
    const next = new Map()
    for (const [id, feed] of catalogFeedsById) {
      if (!showHiddenFeeds && hiddenFeedIds.has(feed.id)) {
        continue
      }
      next.set(id, feed)
    }
    return next
  }, [catalogFeedsById, hiddenFeedIds, showHiddenFeeds])

  useEffect(() => {
    view.setFeeds(feedsById)
  }, [view, feedsById])

  useEffect(() => {
    if (!enabled) {
      // Off: nothing shown, nothing requested, nothing kept for the next account.
      clearPanoramaCache()
      pendingRef.current = null
      view.setRows(EMPTY_ROWS, 0)
      return
    }
    if (snapshotKey == null) {
      // No Home snapshot loaded yet: start nothing.
      return
    }

    let cancelled = false
    let cancelIdle = null
    const sessionRevision = getDataSessionRevision()
    const identityKey = getHomeIdentityKey(homeIdentityState.get())
    // The same revision checks as the rest of Home: the effect re-runs on every new snapshotKey
    // and cancels the older run, and a result of an old session or account is discarded.
    const isCurrent = () =>
      !cancelled &&
      getDataSessionRevision() === sessionRevision &&
      getHomeIdentityKey(homeIdentityState.get()) === identityKey
    const applyRows = (nextRows, now = Date.now()) => {
      if (!isCurrent()) {
        return
      }
      if (atTopRef.current) {
        pendingRef.current = null
        view.setRows(nextRows, now)
      } else {
        // Nothing below the reader's position may move: wait for the top.
        pendingRef.current = { rows: nextRows, now }
      }
    }

    void (async () => {
      const account = await resolvePanoramaAccount()
      if (!account || !isCurrent()) {
        return
      }
      const cache = readPanoramaCache(account)
      // The cached rows at once, as soon as the account is known: no idle wait, no network.
      if (cache && cache.rows.length > 0) {
        applyRows(cache.rows)
      }
      if (globalThis.navigator?.connection?.saveData === true) {
        // Save-data: only the cached rows are used, no request.
        return
      }
      const lastCompleteAt = lastCompleteLoadAtByAccount.get(account) ?? Number.NEGATIVE_INFINITY
      if (Date.now() - lastCompleteAt < MIN_RELOAD_MS) {
        // Within five minutes: only the unread ids of the window are asked again (the entries'
        // pages stay; the cached maxId does not move).
        if (cache) {
          cancelIdle = scheduleWhenIdle(() => {
            void loadPanoramaRows({
              cache,
              api: PANORAMA_API,
              now: Date.now(),
              isCurrent,
              maxPages: 0,
            }).then((result) => {
              if (result && isCurrent()) {
                applyRows(result.rows)
              }
              return null
            })
          })
        }
        return
      }
      cancelIdle = scheduleWhenIdle(() => {
        // The run is independent of this component: one per account, awaited by any caller.
        void startPanoramaRun({ account, cache, sessionRevision, identityKey }).then((result) => {
          if (!result || !isCurrent()) {
            return null
          }
          applyRows(result.rows)
          return null
        })
      })
    })()

    return () => {
      cancelled = true
      if (cancelIdle) {
        cancelIdle()
      }
    }
  }, [enabled, snapshotKey, view])

  // Read state: a story opened from the band looks read at once (same event shape as
  // transitionHomeSession reads) — re-marked over the selection, never regrouping it.
  useEffect(() => {
    if (!enabled) {
      return
    }
    return subscribeEntryStatusMutationEvents((event) => {
      if (event.sessionRevision !== getDataSessionRevision()) {
        return
      }
      view.applyStatusEvent(event)
    })
  }, [enabled, view])

  return candidates
}

export default useHomePanorama
