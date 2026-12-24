import {
  getPendingCounterDeltas,
  getPendingValues,
  mergeEntryChange,
  planReplay,
  resolveRecordField,
} from "./action-queue"
import { getGloballyHiddenFeedIds, parseEntryQuery, runEntryQuery } from "./entry-query"
import { collectEntryImages } from "./image-cache"
import { toKeptEntry, toKeptSnapshot } from "./private-fields"

import { validateMinifluxEntryList } from "@/utils/miniflux-response-validation"
import {
  createOfflineUnavailableError,
  isNetworkUnavailableError,
} from "@/utils/safe-request-error"

// Small server responses kept so the app can start and show sources offline.
export const OFFLINE_SNAPSHOT_PATHS = [
  "/v1/feeds",
  "/v1/categories",
  "/v1/feeds/counters",
  "/v1/me",
  "/v1/integrations/status",
]
const DEFAULT_IMAGE_BUDGET_BYTES = 80 * 1024 * 1024
const FALLBACK_IMAGE_BUDGET_BYTES = 40 * 1024 * 1024
const MAX_ENTRY_CONTENT_LENGTH = 1024 * 1024
const MAX_IMAGE_DOWNLOADS_PER_SYNC = 400
const IMAGE_DOWNLOAD_CONCURRENCY = 4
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

  const readMeta = async (key) => {
    const store = await getStore()
    const record = await store.get("meta", key)
    return record?.value
  }

  const isAvailable = async () => {
    const meta = await activate()
    return Boolean(meta?.syncedAt)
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
    const countersKey = "response:/v1/feeds/counters"
    const counters = await readMeta(countersKey)
    if (counters) {
      const unreads = { ...counters.unreads }
      for (const entry of fresh.filter(({ status }) => status === "unread")) {
        unreads[entry.feed_id] = (unreads[entry.feed_id] ?? 0) + 1
      }
      await store.write("meta", { put: [{ key: countersKey, value: { ...counters, unreads } }] })
    }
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
      if (value === undefined || path !== "/v1/feeds/counters") {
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

  // Saves a read, unread or star change made without a connection. False when there is no
  // offline copy to hold it, so the caller reports the failure as before.
  const enqueueEntryUpdates = (entryIds, updates) =>
    exclusive(async () => {
      await reactivate()
      if (!(await isAvailable())) {
        return false
      }
      // Lists on their way do not have this change: the sync ends, and the next one sends it first.
      listRequests?.abort()
      const store = await getStore()
      const stored = await loadEntries()
      const changed = new Map()
      const updatedEntries = []
      for (const entryId of new Set(entryIds.map(Number))) {
        const entry = stored.get(entryId)
        changed.set(
          entryId,
          mergeEntryChange(records.get(entryId), { entryId, updates, entry, now: now() }),
        )
        if (entry) {
          updatedEntries.push({ ...entry, ...updates })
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
    const { sends, settled, conflicts } = planReplay(snapshot, (entryId) => {
      const entry = changedOnServer.get(entryId)
      return entry && { status: entry.status, starred: entry.starred, changedAt: entry.changed_at }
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
    const stored = await loadEntries()
    const corrected = conflicts
      .filter(({ entryId }) => stored.has(entryId))
      .map(({ entryId, field, value }) => ({ ...stored.get(entryId), [field]: value }))
    await writeEntries(store, corrected)
    await resolve([...settled, ...conflicts])

    let sent = 0
    for (const { field, value, entries: group } of sends) {
      for (let start = 0; start < group.length; start += REPLAY_BATCH_SIZE) {
        const batch = group.slice(start, start + REPLAY_BATCH_SIZE)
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

  const getImageBudget = async (keptBytes) => {
    const estimate = await storage.estimate().catch(() => null)
    if (!estimate?.quota) {
      return FALLBACK_IMAGE_BUDGET_BYTES
    }
    // Leave half of the remaining origin quota to everything else.
    const free = Math.max(0, estimate.quota - (estimate.usage ?? 0))
    return Math.min(DEFAULT_IMAGE_BUDGET_BYTES, keptBytes + free / 2)
  }

  const syncImages = async (store, orderedEntries, isCurrent) => {
    const groups = new Map()
    for (const entry of orderedEntries) {
      for (const group of collectEntryImages(entry)) {
        const existing = groups.get(group.url)
        if (existing) {
          existing.entryIds.push(entry.id)
        } else {
          groups.set(group.url, { ...group, entryIds: [entry.id] })
        }
      }
    }

    const storedImages = await store.getAll("images")
    const stored = new Map(storedImages.map((record) => [record.url, record]))
    const unused = [...stored.values()].filter(({ url }) => !groups.has(url))
    await imageCache.remove(unused)
    await store.write("images", { remove: unused.map(({ url }) => url) })

    const keptBytes = [...stored.values()]
      .filter(({ url }) => groups.has(url))
      .reduce((total, { bytes }) => total + bytes, 0)
    const budget = await getImageBudget(keptBytes)
    const syncedAt = now()
    const keep = []
    const evict = []
    let total = 0
    let downloads = 0
    const pending = [...groups.values()]

    // Newest entries first: once the budget is reached, older images are dropped.
    while (pending.length > 0 && isCurrent()) {
      const batch = pending.splice(0, IMAGE_DOWNLOAD_CONCURRENCY)
      const results = await Promise.all(
        batch.map((group) => {
          if (stored.has(group.url)) {
            return stored.get(group.url)
          }
          if (total >= budget || downloads >= MAX_IMAGE_DOWNLOADS_PER_SYNC) {
            return null
          }
          downloads += 1
          return imageCache.download(group)
        }),
      )
      for (const [index, result] of results.entries()) {
        if (!result) {
          continue
        }
        if (total + result.bytes > budget) {
          evict.push(result)
          continue
        }
        total += result.bytes
        keep.push({ ...result, entryIds: batch[index].entryIds, lastUsedAt: syncedAt })
      }
    }

    if (!isCurrent()) {
      await imageCache.remove([...keep, ...evict].filter(({ url }) => !stored.has(url)))
      return
    }
    await imageCache.remove(evict)
    await store.write("images", { put: keep, remove: evict.map(({ url }) => url) })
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
    return { isCurrent, limit, sent, signal: listRequests.signal }
  }

  const requestLists = async ({ limit, sent, signal }) => {
    // The app has just loaded these on startup; when the replay sent nothing they are still the
    // server's answer, so they are kept instead of being requested a second time.
    const getSnapshot = (path) =>
      (sent === 0 ? recentSnapshot(path) : undefined) ?? api.get(path, { signal })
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

    // Every change was sent or settled before the lists were requested, and none was queued since.
    const store = await getStore()
    const nextEntries = new Map([...unread, ...starred].map((entry) => [entry.id, entry]))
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
    readEntry,
    readEntryList,
    readSnapshot,
    replay,
    retire,
    sync,
  }
}
