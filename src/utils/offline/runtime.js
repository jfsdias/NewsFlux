import {
  getPendingCounterDeltas,
  getPendingValues,
  mergeEntryChange,
  planReplay,
  resolveRecordField,
} from "./action-queue"
import { getGloballyHiddenFeedIds, parseEntryQuery, runEntryQuery } from "./entry-query"
import createImageSync from "./image-sync"
import { toKeptEntry, toKeptSnapshot } from "./private-fields"

import { validateMinifluxEntryList } from "@/utils/miniflux-response-validation"
import {
  createOfflineUnavailableError,
  isNetworkUnavailableError,
} from "@/utils/safe-request-error"

const COUNTERS_PATH = "/v1/feeds/counters"
// Small server responses kept so the app can start and show sources offline.
export const OFFLINE_SNAPSHOT_PATHS = [
  "/v1/feeds",
  "/v1/categories",
  COUNTERS_PATH,
  "/v1/me",
  "/v1/integrations/status",
]
const MAX_ENTRY_CONTENT_LENGTH = 1024 * 1024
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

// The app's own changes move the server's time of an entry too, so from the first one on that time
// says nothing about other devices. The next sync brings a time that does.
const withOwnChange = (entry, updates) => ({ ...entry, ...updates, changed_here: true })

const isKeepable = (entry) => (entry.content?.length ?? 0) <= MAX_ENTRY_CONTENT_LENGTH

// One offline copy per signed-in credential. Every read and write first checks that the copy
// belongs to the current one, and wipes it when it does not (another account or server).
export const createOfflineRuntime = ({
  openStore,
  imageCache,
  api,
  getSessionKey,
  digest,
  getSettings,
  getServerVersion,
  storage,
  publish,
  // The app's own answer for a snapshot path from moments ago, or undefined (see syncEntries).
  recentSnapshot = () => {},
  // The phone app's last answer from while it was closed, `{ receivedAt, response }`, or null.
  takeArrivals = async () => null,
  now = Date.now,
}) => {
  let storePromise = null
  let generation = 0
  let account = null
  let entries = null
  let records = new Map()
  let unstoredArrivals = null
  // Set while a sync waits for the server's lists; aborting it ends that sync.
  let listRequests = null
  let chain = Promise.resolve()
  // Changes the server took since the lists of the last sync were asked for, by entry ID.
  let takenSinceSync = new Map()
  const syncImages = createImageSync({ imageCache, storage, now })

  // Operations run one at a time so a clear, a replay and a queued change never interleave.
  const exclusive = (operation) => {
    const result = chain.then(operation)
    chain = result.catch(() => null)
    return result
  }

  const getStore = async () => {
    const store = await (storePromise ??= openStore())
    if (store.isClosed()) {
      storePromise = null
      return getStore()
    }
    return store
  }

  const publishPending = () => {
    publish.setPending(
      new Map([...records.values()].map((record) => [record.entryId, getPendingValues(record)])),
    )
  }

  const reset = () => {
    account = null
    entries = null
    records = new Map()
    takenSinceSync = new Map()
    publish.setAvailable(false)
    publishPending()
  }

  const loadRecords = async (store) => {
    const stored = await store.getAll("actions")
    records = new Map(stored.map((record) => [record.entryId, record]))
    publishPending()
  }

  const wipe = async (store) => {
    generation += 1
    listRequests?.abort()
    await store.clear()
    await imageCache.clear()
    reset()
  }

  // Returns the meta record of the current account's copy, or null when there is none.
  const activate = async () => {
    const sessionKey = getSessionKey()
    if (account?.sessionKey === sessionKey) {
      return account.meta
    }

    const store = await getStore()
    const key = sessionKey ? await digest(sessionKey) : null
    const accountRecord = await store.get("meta", "account")
    const meta = accountRecord?.value ?? null
    if (meta && meta.key !== key) {
      await wipe(store)
    }

    if (!key || sessionKey !== getSessionKey()) {
      reset()
      return null
    }

    account = { sessionKey, key, meta: meta?.key === key ? meta : null }
    await loadRecords(store)
    publish.setAvailable(Boolean(account.meta?.syncedAt))
    return account.meta
  }

  // Every tab shares the storage, and `account` and `records` are only what this one last saw of it.
  // What decides on a waiting change reads them again: another tab may have added one, made the copy
  // or removed it.
  const reactivate = () => {
    account = null
    return activate()
  }

  const loadEntries = async () => {
    if (!entries) {
      const store = await getStore()
      const stored = await store.getAll("entries")
      entries = new Map(stored.map(({ id, entry }) => [id, entry]))
    }
    return entries
  }

  // These entries as the storage has them now, by ID: another tab may have changed some since this
  // one loaded them, or removed them.
  const readStored = async (store, ids) => {
    const found = await Promise.all(ids.map((id) => store.get("entries", id)))
    return new Map(found.filter(Boolean).map(({ id, entry }) => [id, entry]))
  }

  const readMeta = async (key) => {
    const store = await getStore()
    const record = await store.get("meta", key)
    return record?.value
  }

  const isAvailable = async () => {
    const meta = await activate()
    return Boolean(meta?.syncedAt)
  }

  // An entry from an answer that may be older than what the server took since.
  const withTaken = (entry) => {
    const taken = takenSinceSync.get(entry.id)
    return taken ? withOwnChange(entry, taken) : entry
  }

  // Adds these entries to the unread counters of the copy, or takes them out (`step` -1).
  const countUnread = async (store, changed, step) => {
    const key = `response:${COUNTERS_PATH}`
    const counters = changed.length > 0 && (await readMeta(key))
    if (!counters) {
      return
    }
    const unreads = { ...counters.unreads }
    for (const { feed_id: feedId } of changed) {
      unreads[feedId] = Math.max(0, (unreads[feedId] ?? 0) + step)
    }
    await store.write("meta", { put: [{ key, value: { ...counters, unreads } }] })
  }

  // Stories that reached the phone after the last sync join the copy, counted as unread, so they
  // can be read in full without a connection.
  const addArrivals = async () => {
    const { key } = account
    const taken = await takeArrivals()
    const arrivals = taken ? { ...taken, key } : unstoredArrivals
    unstoredArrivals = null
    if (arrivals?.key !== key || !(arrivals.receivedAt > account.meta.syncedAt)) {
      return
    }
    const stored = await loadEntries()
    const fresh = validateMinifluxEntryList(arrivals.response)
      .entries.filter((entry) => !stored.has(entry.id) && isKeepable(entry))
      .slice(0, getSettings().offlineArticleLimit)
      .map((entry) => withTaken(entry))
    if (fresh.length === 0) {
      return
    }
    const store = await getStore()
    try {
      await writeEntries(store, fresh)
    } catch (error) {
      // The phone hands them over only once: the next read tries again.
      unstoredArrivals = arrivals
      throw error
    }
    await countUnread(
      store,
      fresh.filter(({ status }) => status === "unread"),
      1,
    )
  }

  const prepareRead = async () => {
    if (!(await isAvailable())) {
      return false
    }
    // An answer that cannot be used never stops the copy from being read.
    await addArrivals().catch(() => null)
    return true
  }

  const readEntryList = (url) =>
    exclusive(async () => {
      const query = parseEntryQuery(url)
      if (!query || !(await prepareRead())) {
        return
      }
      const [stored, feeds, categories] = await Promise.all([
        loadEntries(),
        readMeta("response:/v1/feeds"),
        readMeta("response:/v1/categories"),
      ])
      const result = runEntryQuery([...stored.values()], query, {
        hiddenFeedIds: getGloballyHiddenFeedIds({ feeds, categories }),
      })
      return { ...result, offline: true }
    })

  const readEntry = (entryId) =>
    exclusive(async () => {
      if (!(await prepareRead())) {
        return
      }
      const stored = await loadEntries()
      const entry = stored.get(Number(entryId))
      if (!entry) {
        throw createOfflineUnavailableError("reader")
      }
      return entry
    })

  const readSnapshot = (path) =>
    exclusive(async () => {
      if (!(await prepareRead())) {
        return
      }
      const value = await readMeta(`response:${path}`)
      if (value === undefined || path !== COUNTERS_PATH) {
        return value
      }

      // Counters as of the last sync, with the changes made here since.
      const unreads = { ...value.unreads }
      for (const [feedId, delta] of Object.entries(
        getPendingCounterDeltas([...records.values()]),
      )) {
        unreads[feedId] = Math.max(0, (unreads[feedId] ?? 0) + delta)
      }
      return { ...value, unreads }
    })

  const writeEntries = async (store, newEntries, removedIds = []) => {
    const nextEntries = newEntries.map((entry) => toKeptEntry(entry))
    await store.write("entries", {
      put: nextEntries.map((entry) => ({ id: entry.id, entry, savedAt: now() })),
      remove: removedIds,
    })
    if (entries) {
      for (const id of removedIds) {
        entries.delete(id)
      }
      for (const entry of nextEntries) {
        entries.set(entry.id, entry)
      }
    }
  }

  const writeRecords = async (store, changed) => {
    const put = []
    const remove = []
    for (const [entryId, record] of changed) {
      if (record) {
        records.set(entryId, record)
        put.push(record)
      } else {
        records.delete(entryId)
        remove.push(entryId)
      }
    }
    await store.write("actions", { put, remove })
    publishPending()
  }

  // Keeps a change that the server took: the copy shows it when the connection goes.
  const keepTakenChange = (entryIds, updates) =>
    exclusive(async () => {
      await activate()
      const ids = [...new Set(entryIds.map(Number))]
      for (const id of ids) {
        takenSinceSync.set(id, { ...takenSinceSync.get(id), ...updates })
      }
      if (!(await isAvailable())) {
        return
      }
      const store = await getStore()
      const stored = await readStored(store, ids)
      const kept = [...stored.values()]
      const { status } = updates
      await writeEntries(
        store,
        kept.map((entry) => withOwnChange(entry, updates)),
      )
      await countUnread(
        store,
        kept.filter((entry) => status && entry.status !== status),
        status === "read" ? -1 : 1,
      )
    })

  // Saves a read, unread or star change made without a connection. False when there is no
  // offline copy to hold it, so the caller reports the failure as before. `mayBeTaken`: it was
  // sent, and only the answer is missing.
  const enqueueEntryUpdates = (entryIds, updates, { mayBeTaken = false } = {}) =>
    exclusive(async () => {
      await reactivate()
      if (!(await isAvailable())) {
        return false
      }
      // Lists on their way do not have this change: the sync ends, and the next one sends it first.
      listRequests?.abort()
      const store = await getStore()
      const ids = [...new Set(entryIds.map(Number))]
      const stored = await readStored(store, ids)
      const changed = new Map()
      const updatedEntries = []
      for (const entryId of ids) {
        const entry = stored.get(entryId)
        changed.set(
          entryId,
          mergeEntryChange(records.get(entryId), { entryId, updates, entry, now: now() }),
        )
        if (entry) {
          updatedEntries.push(mayBeTaken ? withOwnChange(entry, updates) : { ...entry, ...updates })
        }
      }
      await writeRecords(store, changed)
      await writeEntries(store, updatedEntries)
      return true
    })

  // An online change replaces any offline change of the same field for those entries.
  const discardChanges = (entryIds, updates) =>
    exclusive(async () => {
      if (records.size === 0 || !(await activate())) {
        return
      }
      const changed = new Map()
      for (const entryId of entryIds.map(Number)) {
        let record = records.get(entryId)
        for (const field of Object.keys(updates)) {
          record = resolveRecordField(record, field, record?.revision)
        }
        if (record !== records.get(entryId)) {
          changed.set(entryId, record)
        }
      }
      if (changed.size > 0) {
        await writeRecords(await getStore(), changed)
      }
    })

  // Entries the server changed after the oldest queued change was made: { id -> entry }. An entry
  // that is not listed still has the state it had then.
  const getEntriesChangedSince = async (snapshot) => {
    const times = snapshot
      .map(({ baseChangedAt }) => Date.parse(baseChangedAt))
      .filter((time) => Number.isFinite(time))
    if (times.length === 0) {
      return new Map()
    }
    const since = Math.floor(Math.min(...times) / 1000)
    const response = await api.get(
      `/v1/entries?changed_after=${since}&order=changed_at&direction=desc&limit=${CHANGED_SCAN_LIMIT}`,
    )
    return new Map((response?.entries ?? []).map((entry) => [entry.id, entry]))
  }

  const replayLocked = async () => {
    if (records.size === 0 || !(await activate())) {
      return { sent: 0, conflicts: 0 }
    }
    const store = await getStore()
    const snapshot = [...records.values()]
    let changedOnServer
    try {
      changedOnServer = await getEntriesChangedSince(snapshot)
    } catch (error) {
      if (shouldRetryLater(error)) {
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
        const batch = group.slice(start, start + REPLAY_BATCH_SIZE)
        // Noted before sending: the server may take these without the answer getting here.
        const kept = batch.map(({ entryId }) => stored.get(entryId)).filter(Boolean)
        await writeEntries(
          store,
          kept.map((entry) => withOwnChange(entry)),
        )
        try {
          await api.put("/v1/entries", {
            entry_ids: batch.map(({ entryId }) => entryId),
            [field]: value,
          })
        } catch (error) {
          if (shouldRetryLater(error)) {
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

  // Sends what waits, changes left by an earlier visit or another tab included. `answered` says that
  // the server was asked and answered.
  const replay = () =>
    exclusive(async () => {
      await reactivate()
      const hadChanges = records.size > 0
      const result = await replayLocked()
      return { ...result, answered: hadChanges && !result.stopped }
    })

  const fetchEntries = async (filter, { limit, signal }) => {
    const showHidden = getSettings().showHiddenFeeds
    const response = await api.get(
      `/v1/entries?${filter}&limit=${limit}&globally_visible=${!showHidden}`,
      { signal },
    )
    return validateMinifluxEntryList(response).entries.filter((entry) => isKeepable(entry))
  }

  // Sends what waits. Null when there is no copy to refresh, or while those changes cannot be sent.
  const beginSync = async () => {
    const limit = getSettings().offlineArticleLimit
    const sessionKey = getSessionKey()
    await activate()
    if (limit <= 0 || !account || account.sessionKey !== sessionKey) {
      return null
    }

    const startGeneration = generation
    const isCurrent = () => generation === startGeneration && getSessionKey() === sessionKey
    const { sent, stopped } = await replayLocked()
    if (stopped) {
      return null
    }
    listRequests = new AbortController()
    const isCountCurrent = sent === 0 && takenSinceSync.size === 0
    takenSinceSync = new Map()
    return { isCountCurrent, isCurrent, limit, sent, signal: listRequests.signal }
  }

  const requestLists = async ({ isCountCurrent, limit, sent, signal }) => {
    // The app has just loaded these on startup; when the replay sent nothing they are still the
    // server's answer, so they are kept instead of being requested a second time. The counters
    // also move with what was read here since.
    const getSnapshot = (path) => {
      const isRecent = path === COUNTERS_PATH ? isCountCurrent : sent === 0
      return (isRecent ? recentSnapshot(path) : undefined) ?? api.get(path, { signal })
    }
    try {
      const [snapshots, unread, starred] = await Promise.all([
        Promise.all(OFFLINE_SNAPSHOT_PATHS.map((path) => getSnapshot(path))),
        fetchEntries("status=unread&order=published_at&direction=desc", { limit, signal }),
        fetchEntries("starred=true&order=changed_at&direction=desc", { limit, signal }),
      ])
      return { snapshots, unread, starred }
    } catch (error) {
      if (signal.aborted) {
        return null
      }
      throw error
    }
  }

  const keepLists = async ({ isCurrent, signal }, { snapshots, unread, starred }) => {
    await activate()
    if (!account || signal.aborted || !isCurrent()) {
      return null
    }

    // This tab's changes were sent or settled before the lists were requested; none came since.
    const store = await getStore()
    // What the server took meanwhile may be missing from them.
    const nextEntries = new Map(
      [...unread, ...starred].map((entry) => [entry.id, withTaken(entry)]),
    )
    const current = await loadEntries()
    const removed = [...current.keys()].filter((id) => !nextEntries.has(id))
    await writeEntries(store, [...nextEntries.values()], removed)

    const meta = {
      key: account.key,
      syncedAt: now(),
      version: getServerVersion() || account.meta?.version || "",
    }
    await store.write("meta", {
      put: [
        { key: "account", value: meta },
        ...OFFLINE_SNAPSHOT_PATHS.map((path, index) => ({
          key: `response:${path}`,
          value: toKeptSnapshot(path, snapshots[index]),
        })),
      ],
    })
    account.meta = meta
    publish.setAvailable(true)
    return { store, entries: [...nextEntries.values()], isCurrent }
  }

  // Refreshes the copy: replays queued changes, then keeps the newest unread and the starred
  // entries (up to the configured number each) and the sources. Lists and images are requested
  // outside the lock, so reading and queuing changes never wait for the server's answer.
  const syncEntries = async () => {
    const run = await exclusive(beginSync)
    const lists = run && (await requestLists(run))
    return lists && exclusive(() => keepLists(run, lists))
  }

  const runSync = async () => {
    publish.setSyncing(true)
    try {
      const synced = await syncEntries()
      if (!synced) {
        return { status: "skipped" }
      }
      await syncImages(synced.store, synced.entries, synced.isCurrent)
      if (storage.shouldPersist()) {
        await storage.persist().catch(() => false)
      }
      return { status: "synced", entryCount: synced.entries.length }
    } finally {
      publish.setSyncing(false)
    }
  }

  // Concurrent requests (app open, reconnect, foreground) share one run.
  let syncInFlight = null
  const sync = () => {
    syncInFlight ??= runSync().finally(() => {
      syncInFlight = null
    })
    return syncInFlight
  }

  const clear = () =>
    exclusive(async () => {
      await wipe(await getStore())
    })

  // Offline reading was turned off: changes made without a connection are sent first, then the copy
  // goes. `retired` is false when there was no copy, or while those changes still wait for the
  // server; `answered` says that the server was asked and answered.
  const retire = () =>
    exclusive(async () => {
      const store = await getStore()
      await reactivate()
      if (!(await isAvailable())) {
        if (account) {
          // An interrupted sync, an interrupted removal or another tab may have left articles or
          // images without the record that makes them a copy.
          await wipe(store)
        }
        return { retired: false, answered: false }
      }
      const answered = records.size > 0
      const { stopped } = await replayLocked()
      if (!stopped) {
        // What another tab added while these were being sent waits for the next time.
        await loadRecords(store)
      }
      if (records.size > 0) {
        return { retired: false, answered: answered && !stopped }
      }
      await wipe(store)
      return { retired: true, answered }
    })

  const getSummary = () =>
    exclusive(async () => {
      const meta = await activate()
      const store = await getStore()
      const [storedEntries, images, estimate, persisted] = await Promise.all([
        meta ? loadEntries() : new Map(),
        meta ? store.getAll("images") : [],
        storage.estimate().catch(() => null),
        storage.persisted().catch(() => false),
      ])
      return {
        entryCount: storedEntries.size,
        imageBytes: images.reduce((total, { bytes }) => total + bytes, 0),
        syncedAt: meta?.syncedAt ?? null,
        persisted,
        usage: estimate?.usage ?? null,
        quota: estimate?.quota ?? null,
      }
    })

  const getServerVersionForResume = () =>
    exclusive(async () => {
      const meta = await activate()
      return meta?.syncedAt ? meta.version || null : null
    })

  return {
    clear,
    discardChanges,
    enqueueEntryUpdates,
    getServerVersionForResume,
    getSummary,
    isAvailable: () => exclusive(isAvailable),
    keepTakenChange,
    readEntry,
    readEntryList,
    readSnapshot,
    replay,
    retire,
    sync,
  }
}
