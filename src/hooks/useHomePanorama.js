import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useRef, useState } from "react"

import { getPanoramaEntries, getUnreadEntryIdsSince } from "@/apis"
import { getDataSessionRevision, visibleFeedsState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import { getHomeIdentityKey } from "@/utils/home-page"
import { selectPanoramaCandidates } from "@/utils/home-panorama"
import {
  clearPanoramaCache,
  readPanoramaCache,
  writePanoramaCache,
} from "@/utils/home-panorama-cache"
import loadPanoramaRows from "@/utils/home-panorama-loader"

// The band loads after Home rendered its list and the browser went idle: requestIdleCallback
// with a 3 s timeout, or a 1.5 s timer where that is missing.
const IDLE_TIMEOUT_MS = 3000
const IDLE_FALLBACK_MS = 1500
// Never more often than this per account; within it the last result stays and no request is made.
const MIN_RELOAD_MS = 5 * 60_000

const EMPTY_ROWS = Object.freeze([])
const EMPTY_CANDIDATES = Object.freeze([])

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

// The last network load per account, so a new Home snapshot within five minutes keeps the last
// result instead of asking again.
const lastLoadAtByAccount = new Map()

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
 * selected from them. One load per Home snapshot (`snapshotKey`), started once the browser is idle;
 * with `navigator.connection.saveData` only the cached rows are used, no request. Off (`enabled`
 * false): no request, no cache read, nothing shown, and the cache is cleared.
 *
 * No jumping: the previous stories stay while a new load runs; a new result is applied at once when
 * `atTop` is true, otherwise it waits until `atTop` is true again. Results of an old snapshot,
 * session or account are discarded. Read-state events update the members' status, so a story
 * opened from the band looks read at once.
 */
const useHomePanorama = ({ enabled, snapshotKey, atTop }) => {
  const feeds = useStore(visibleFeedsState)
  // The rows and the instant they were applied: the window slides with the rows, not the render.
  const [rowsState, setRowsState] = useState({ rows: EMPTY_ROWS, now: 0 })
  const rowsStateRef = useRef(rowsState)
  const pendingRowsRef = useRef(null)
  const atTopRef = useRef(atTop)
  const { rows } = rowsState

  useEffect(() => {
    atTopRef.current = atTop
  }, [atTop])

  // A result that waited for the top is applied as soon as the reader is back at the top.
  useEffect(() => {
    if (atTop && pendingRowsRef.current !== null) {
      const pending = pendingRowsRef.current
      pendingRowsRef.current = null
      rowsStateRef.current = pending
      setRowsState(pending)
    }
  }, [atTop])

  useEffect(() => {
    if (!enabled) {
      // Off: nothing shown, nothing requested, nothing kept for the next account.
      clearPanoramaCache()
      pendingRowsRef.current = null
      rowsStateRef.current = { rows: EMPTY_ROWS, now: 0 }
      setRowsState(rowsStateRef.current)
      return
    }

    let cancelled = false
    const sessionRevision = getDataSessionRevision()
    const identityKey = getHomeIdentityKey(homeIdentityState.get())
    // The same revision checks as the rest of Home: the effect re-runs on every new snapshotKey
    // and cancels the older run, and a result of an old session or account is discarded.
    const isCurrent = () =>
      !cancelled &&
      getDataSessionRevision() === sessionRevision &&
      getHomeIdentityKey(homeIdentityState.get()) === identityKey
    const applyRows = (nextRows) => {
      if (!isCurrent()) {
        return
      }
      const nextState = { rows: nextRows, now: Date.now() }
      if (atTopRef.current) {
        pendingRowsRef.current = null
        rowsStateRef.current = nextState
        setRowsState(nextState)
      } else {
        // Nothing below the reader's position may move: wait for the top.
        pendingRowsRef.current = nextState
      }
    }

    const run = async () => {
      const account = await resolvePanoramaAccount()
      if (!account || !isCurrent()) {
        return
      }
      const cache = readPanoramaCache(account)
      const now = Date.now()
      const saveData = globalThis.navigator?.connection?.saveData === true
      const lastLoadAt = lastLoadAtByAccount.get(account) ?? Number.NEGATIVE_INFINITY
      if (saveData || now - lastLoadAt < MIN_RELOAD_MS) {
        // Only the cached rows are used, no request; the last result stays.
        if (cache && rowsStateRef.current.rows.length === 0) {
          applyRows(cache.rows)
        }
        return
      }
      lastLoadAtByAccount.set(account, now)
      const result = await loadPanoramaRows({
        cache,
        api: { getPanoramaEntries, getUnreadEntryIdsSince },
        now,
        isCurrent,
      })
      if (!result || !isCurrent()) {
        return
      }
      writePanoramaCache({ account, maxId: result.maxId, rows: result.rows })
      applyRows(result.rows)
    }

    const cancelIdle = scheduleWhenIdle(() => void run())
    return () => {
      cancelled = true
      cancelIdle()
    }
  }, [enabled, snapshotKey])

  // Read state: a story opened from the band looks read at once (same event shape as
  // transitionHomeSession reads).
  useEffect(() => {
    if (!enabled) {
      return
    }
    return subscribeEntryStatusMutationEvents((event) => {
      if (event.sessionRevision !== getDataSessionRevision()) {
        return
      }
      if (!Array.isArray(event.entryIds) || event.entryIds.length === 0) {
        return
      }
      if (event.targetStatus !== "read" && event.targetStatus !== "unread") {
        return
      }
      const ids = new Set(event.entryIds.map(String))
      const previous = rowsStateRef.current
      let changed = false
      const nextRows = previous.rows.map((row) => {
        if (!ids.has(String(row.id))) {
          return row
        }
        const status =
          event.outcome === "rejected"
            ? (event.previousStatuses?.[row.id] ?? event.targetStatus)
            : event.targetStatus
        if (status === row.status) {
          return row
        }
        changed = true
        return { ...row, status }
      })
      if (changed) {
        const nextState = { rows: nextRows, now: Date.now() }
        rowsStateRef.current = nextState
        setRowsState(nextState)
      }
    })
  }, [enabled])

  const feedsById = useMemo(() => new Map(feeds.map((feed) => [String(feed.id), feed])), [feeds])
  const candidates = useMemo(() => {
    const selected = selectPanoramaCandidates(rows, { feedsById, now: rowsState.now })
    return selected.length > 0 ? selected : EMPTY_CANDIDATES
  }, [rows, rowsState.now, feedsById])
  return candidates
}

export default useHomePanorama
