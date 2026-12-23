import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react"

import { getPanoramaEntries, getUnreadEntryIdsSince } from "@/apis"
import {
  catalogFeedsByIdState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
} from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { settingsState } from "@/store/settingsState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import {
  subscribeEntryStatusBatchEvents,
  subscribeEntryStatusMutationEvents,
} from "@/utils/entry-status-mutation-events"
import { getHomeIdentityKey } from "@/utils/home-page"
import { clearPanoramaCache, readPanoramaCache } from "@/utils/home-panorama-cache"
import loadPanoramaRows from "@/utils/home-panorama-loader"
import { MIN_RELOAD_MS, panoramaRunRegistry } from "@/utils/home-panorama-run"
import createPanoramaView from "@/utils/home-panorama-view"

// The band loads after Home rendered its list and the browser went idle: requestIdleCallback
// with a 3 s timeout, or a 1.5 s timer where that is missing.
const IDLE_TIMEOUT_MS = 3000
const IDLE_FALLBACK_MS = 1500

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

// One view for the app, not one per visit: coming back to Home shows the same stories at once, with
// everything read elsewhere in the meantime already marked, and without grouping again.
const view = createPanoramaView()
for (const subscribe of [subscribeEntryStatusMutationEvents, subscribeEntryStatusBatchEvents]) {
  subscribe((event) => view.applyStatusEvent(event, Date.now()))
}

const contextOf = () =>
  `${getDataSessionRevision()}:${getHomeIdentityKey(homeIdentityState.get()) ?? ""}`
// The session and account whose rows the view holds.
let viewContext = null

/**
 * The Home panorama band's data (NF-0906): the headline rows of the last 24 h and the candidates
 * selected from them. `snapshotKey` changes with every loaded Home snapshot (requestKey plus the
 * session's snapshotRevision); nothing starts before a snapshot is loaded (null). With nothing on
 * screen yet, the cached rows are applied as soon as the account is known, without idle wait or
 * network. The network run starts once the browser is idle and never more often than every five
 * minutes per account — within that only the unread ids are asked again. With
 * `navigator.connection.saveData` only the cached rows are used, no request. Off (`enabled` false):
 * no request, no cache read, nothing shown, and the cache is cleared.
 *
 * No jumping: the previous stories stay while a new load runs, or when it fails; a new result is
 * applied at once when `atTop` is true, otherwise it waits until `atTop` is true again. Results of
 * an old snapshot, session or account are discarded.
 */
const useHomePanorama = ({ enabled, snapshotKey, atTop }) => {
  const candidates = useSyncExternalStore(view.subscribe, view.getCandidates, view.getCandidates)

  // A result that waits for the top.
  const pendingRef = useRef(null)
  const atTopRef = useRef(atTop)

  useEffect(() => {
    atTopRef.current = atTop
    if (atTop && pendingRef.current !== null) {
      const { rows, now, loadedAt } = pendingRef.current
      pendingRef.current = null
      view.setRows(rows, now, loadedAt)
    }
  }, [atTop])

  // The feeds the selection knows: the catalog, minus the globally hidden ones unless they are
  // shown. These do not change with the unread counters, so counting does not regroup.
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const hiddenFeedIds = useStore(globallyHiddenFeedIdsState)
  const { showHiddenFeeds } = useStore(settingsState, { keys: ["showHiddenFeeds"] })
  const feedsById = useMemo(() => {
    const next = new Map()
    for (const [id, feed] of catalogFeedsById) {
      if (showHiddenFeeds || !hiddenFeedIds.has(feed.id)) {
        next.set(id, feed)
      }
    }
    return next
  }, [catalogFeedsById, hiddenFeedIds, showHiddenFeeds])

  useEffect(() => {
    view.setFeeds(feedsById)
  }, [feedsById])

  useEffect(() => {
    pendingRef.current = null
    if (!enabled) {
      // Off: nothing shown, nothing requested, nothing kept on the device.
      clearPanoramaCache()
      viewContext = null
      view.reset()
      return
    }
    if (snapshotKey == null) {
      // No Home snapshot loaded yet: start nothing.
      return
    }

    let cancelled = false
    let cancelIdle = null
    const context = contextOf()
    if (viewContext !== context) {
      viewContext = context
      view.reset()
    }
    // The run belongs to the session and account; showing its result, to this snapshot too.
    const isRunCurrent = () => contextOf() === context
    const isCurrent = () => !cancelled && isRunCurrent()
    const applyRows = (rows, loadedAt) => {
      const now = Date.now()
      if (atTopRef.current) {
        pendingRef.current = null
        view.setRows(rows, now, loadedAt)
      } else {
        // Nothing below the reader's position may move: wait for the top.
        pendingRef.current = { rows, now, loadedAt }
      }
    }

    const load = (account) => {
      const cache = readPanoramaCache(account)
      const recent = Date.now() - panoramaRunRegistry.lastCompleteLoadAt(account) < MIN_RELOAD_MS
      if (cache && recent) {
        // Within five minutes: only the unread ids of the window are asked again (the entries'
        // pages stay; the cached maxId does not move).
        return loadPanoramaRows({
          cache,
          api: PANORAMA_API,
          now: Date.now(),
          isCurrent,
          maxPages: 0,
        })
      }
      // The run is independent of this component: one per account, awaited by any caller, and it
      // writes the cache itself when it ends — only a complete run.
      return panoramaRunRegistry.start({
        account,
        cache,
        api: PANORAMA_API,
        context,
        isRunCurrent,
      })
    }

    void (async () => {
      const account = await resolvePanoramaAccount()
      if (!account || !isCurrent()) {
        return
      }
      if (!view.hasRows()) {
        const cache = readPanoramaCache(account)
        if (cache && cache.rows.length > 0) {
          // Older than any event of this session.
          applyRows(cache.rows, 0)
        }
      }
      if (globalThis.navigator?.connection?.saveData === true) {
        // Save-data: only the cached rows are used, no request.
        return
      }
      cancelIdle = scheduleWhenIdle(async () => {
        const result = await load(account)
        if (result && isCurrent()) {
          applyRows(result.rows, result.loadedAt)
        }
      })
    })()

    return () => {
      cancelled = true
      cancelIdle?.()
    }
  }, [enabled, snapshotKey])

  // The first render after another sign-in still has the previous account's view: show nothing.
  return enabled && viewContext === contextOf() ? candidates : EMPTY_ROWS
}

export default useHomePanorama
