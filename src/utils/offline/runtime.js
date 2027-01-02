import {
  getPendingCounterDeltas,
  getPendingValues,
  getValueInCopy,
  mergeEntryChange,
  planSettlement,
} from "./action-queue"
import createCopyRevision from "./copy-revision"
import { getGloballyHiddenFeedIds, parseEntryQuery, runEntryQuery } from "./entry-query"
import createImageSync from "./image-sync"
import { keepOnlyWaiting, takeKept } from "./kept"
import { toKeptEntry, toKeptSnapshot } from "./private-fields"
import recount from "./recount"
import createReplay from "./replay"
import { COUNTERS_PATH, isKeepable, OFFLINE_SNAPSHOT_PATHS, requestLists } from "./server-lists"
import describeCopy from "./summary"
import { createTakenChanges, withOwnChange } from "./taken-changes"

import { validateMinifluxEntryList } from "@/utils/miniflux-response-validation"
import { createOfflineUnavailableError } from "@/utils/safe-request-error"

// One offline copy per signed-in credential. Every read and write first checks that the copy
// belongs to the current one, and wipes it when it does not (another account or server).
const createOfflineRuntime = ({
  openStore,
  changeChannel,
  imageCache,
  api,
  getSessionKey,
  getServer,
  digest,
  getSettings,
  getServerVersion,
  storage,
  publish,
  // The app's own answer for a snapshot path from moments ago, or undefined (see syncEntries).
  recentSnapshot = () => {},
  getWaitingChanges = async () => [],
  // The phone app's last answer from while it was closed, `{ receivedAt, response }`, or null.
  takeArrivals = async () => null,
  now = Date.now,
}) => {
  let storePromise = null
  let generation = 0
  let account = null
  let entries = null
  let records = new Map()
  // The revision of each, by entry ID, as this tab knew them when it last acted. What the others
  // tell it in between is shown, and still counts as theirs.
  let known = new Map()
  let unstoredArrivals = null
  // Set while a sync waits for the server's lists; aborting it ends that sync.
  let listRequests = null
  let chain = Promise.resolve()
  const copy = createCopyRevision(changeChannel)
  const takenChanges = createTakenChanges()
  const syncImages = createImageSync({ imageCache, storage, now })

  // Operations run one at a time so a clear, a replay and a queued change never interleave.
  const exclusive = (operation) => {
    const result = chain.then(operation).finally(copy.announce)
    chain = result.catch(() => null)
    return result
  }

  const getStore = async () => {
    const store = await (storePromise ??= openStore().then(copy.track))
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
    known = new Map()
    takenChanges.clear()
    publish.setAvailable(false)
    publishPending()
  }

  const loadRecords = async (store) => {
    const stored = await store.getAll("actions")
    records.clear() // In place: a replay under way holds this map.
    for (const record of stored) {
      records.set(record.entryId, record)
    }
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
  const activate = async ({ external = false } = {}) => {
    const sessionKey = getSessionKey()
    const isActive = account?.sessionKey === sessionKey
    if (isActive && !copy.hasMissedChanges()) {
      return account.meta
    }

    const server = getServer()
    const store = await getStore()
    if (await copy.check(store)) {
      entries = null
    }
    const key = sessionKey ? await digest(sessionKey) : null
    const accountRecord = await store.get("meta", "account")
    let meta = accountRecord?.value ?? null
    if (external && meta?.key !== key) {
      reset()
      return null
    }
    // Signed out, nothing is read and nothing is erased: signing out does that by itself.
    if (meta && key && meta.key !== key) {
      await wipe(store)
      meta = null
    }

    if (!key || sessionKey !== getSessionKey()) {
      reset()
      return null
    }

    meta ??= await takeKept(store, { key, server, digest, wipe })
    account = { sessionKey, key, meta }
    await loadRecords(store)
    if (!isActive && !external) {
      known = new Map([...records.values()].map(({ entryId, revision }) => [entryId, revision]))
    }
    publish.setAvailable(Boolean(account.meta?.syncedAt))
    return account.meta
  }

  // Every tab shares the storage, and `account` and `records` are only what this one last saw of it.
  // What decides on a waiting change reads them again: another tab may have added one, made the copy
  // or removed it.
  const reactivate = (options) => {
    account = null
    return activate(options)
  }

  const checkCopyRevision = () =>
    exclusive(async () => {
      if (account && (await copy.check(await getStore()))) {
        entries = null
        if (await reactivate({ external: true })) {
          await publish.refreshVisibleOfflineEntries?.(loadEntries)
        }
      }
    })
  changeChannel?.addEventListener("message", () => void checkCopyRevision().catch(() => null))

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

  // Whose copy is stored now: another tab may have removed it, or begun one of another account.
  const readOwner = () => readMeta("account").then((meta) => meta?.key)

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
      .map((entry) => takenChanges.applyToOlder(entry))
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
    const unread = fresh.filter(({ status }) => status === "unread")
    await recount(
      store,
      unread.map(({ feed_id: feedId }) => ({ feedId, from: null, to: "unread" })),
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
        known.set(entryId, record.revision)
        put.push(record)
      } else {
        records.delete(entryId)
        known.delete(entryId)
        remove.push(entryId)
      }
    }
    await store.write("actions", { put, remove })
    publishPending()
  }

  // What the server settled does not wait any more: { entryId, field, revision, value }, with the
  // value it has now. Keep the copy's counters and any corrected choices on screen in step.
  const settleWaiting = async (store, settled) => {
    // Another tab may have changed one of them again while the server answered.
    await loadRecords(store)
    const { changed, moves, corrections } = planSettlement(records, settled)
    if (changed.size > 0) {
      takenChanges.note([], {}) // The app's loaded counters are old now: sync asks again.
      await writeRecords(store, changed)
      await recount(store, moves)
      if (corrections.size > 0) {
        publish.correctEntries?.(corrections)
      }
    }
  }

  // For a change that the server answered: these entries, and what still waits for the same fields.
  // Without those that this tab had saved and another one changed again: that later change waits.
  const reactivateFor = async (entryIds, updates) => {
    const before = known
    await reactivate()
    const isLatest = (id) =>
      !before.has(id) || !records.has(id) || records.get(id).revision === before.get(id)
    const ids = [...new Set(entryIds.map(Number))].filter((id) => isLatest(id))
    const waiting = ids.flatMap((entryId) => {
      const { changes = {}, revision } = records.get(entryId) ?? {}
      return Object.keys(updates)
        .filter((field) => changes[field])
        .map((field) => ({ entryId, field, revision, inCopy: getValueInCopy(changes[field]) }))
    })
    return { ids, waiting }
  }

  // Keeps a change that the server took: it does not wait here any more, and the copy shows it when
  // the connection goes.
  const takeChange = async (entryIds, updates) => {
    const { ids, waiting } = await reactivateFor(entryIds, updates)
    takenChanges.note(ids, updates)
    if (!(await isAvailable())) {
      return
    }
    const store = await getStore()
    const stored = await readStored(store, ids)
    const { status } = updates
    const unsaved = [...stored.values()].filter(
      ({ id }) => status && !records.get(id)?.changes.status,
    )
    await settleWaiting(
      store,
      waiting.map((change) => ({ ...change, value: updates[change.field] })),
    )
    await writeEntries(
      store,
      [...stored.values()].map((entry) => withOwnChange(entry, updates)),
    )
    await recount(
      store,
      unsaved.map((entry) => ({ feedId: entry.feed_id, from: entry.status, to: status })),
    )
  }

  const keepTakenChange = (entryIds, updates) => exclusive(() => takeChange(entryIds, updates))

  const saveChange = async (entryIds, updates, { mayBeTaken }) => {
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
        mergeEntryChange(records.get(entryId), {
          entryId,
          updates,
          entry,
          mayBeTaken,
          now: now(),
        }),
      )
      if (entry) {
        updatedEntries.push(mayBeTaken ? withOwnChange(entry, updates) : { ...entry, ...updates })
      }
    }
    await writeRecords(store, changed)
    await writeEntries(store, updatedEntries)
    return true
  }

  // Saves a read, unread or star change on the device until the server takes it. False when there is
  // no offline copy to hold it. `mayBeTaken`: it is sent as well, or it was, without an answer yet.
  const enqueueEntryUpdates = (entryIds, updates, { mayBeTaken = false } = {}) => {
    const endInterruption = interrupt()
    return exclusive(() => saveChange(entryIds, updates, { mayBeTaken })).finally(endInterruption)
  }

  const hasWaiting = (entryId, updates) =>
    Object.keys(updates).some((field) => records.get(Number(entryId))?.changes[field])

  // A choice made in a widget or a notification, which the phone sends. An earlier one of the same
  // story that waits here takes its value: it may be on its way to the server, and is then followed
  // by this one.
  const keepOutsideChange = (entryIds, updates) => {
    const endInterruption = interrupt()
    return exclusive(async () => {
      await reactivate()
      const waiting = entryIds.filter((entryId) => hasWaiting(entryId, updates))
      const others = entryIds.filter((entryId) => !hasWaiting(entryId, updates))
      if (waiting.length > 0) {
        await saveChange(waiting, updates, { mayBeTaken: true })
      }
      if (others.length > 0) {
        await takeChange(others, updates)
      }
    }).finally(endInterruption)
  }

  // Forgets what waits for these fields of these entries, as when the server refused it: the copy
  // goes back to what it had.
  const discardChanges = (entryIds, updates) =>
    exclusive(async () => {
      if (records.size === 0) {
        return
      }
      const { ids, waiting } = await reactivateFor(entryIds, updates)
      if (waiting.length === 0) {
        return
      }
      const store = await getStore()
      const stored = await readStored(store, ids)
      for (const { entryId, field, inCopy } of waiting) {
        if (stored.has(entryId)) {
          stored.set(entryId, { ...stored.get(entryId), [field]: inCopy })
        }
      }
      await settleWaiting(
        store,
        waiting.map((change) => ({ ...change, value: change.inCopy })),
      )
      await writeEntries(store, [...stored.values()])
    })

  const { interrupt, send } = createReplay({
    api,
    readStored,
    readWaiting: loadRecords,
    settleWaiting,
    writeEntries,
    writeRecords,
  })

  const replayLocked = async () => {
    if (records.size === 0 || !(await activate())) {
      return { sent: 0, conflicts: 0, refused: 0 }
    }
    return send(await getStore(), records)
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
    takenChanges.listsAsked()
    // The lists may still lack what waits on the phone, even if it is sent before they arrive.
    for (const { id, read, starred } of await getWaitingChanges()) {
      takenChanges.note([id], {
        ...(typeof read === "boolean" && { status: read ? "read" : "unread" }),
        ...(typeof starred === "boolean" && { starred }),
      })
    }
    return { isCurrent, limit, sent, owner: await readOwner(), signal: listRequests.signal }
  }

  const keepLists = async ({ isCurrent, owner, signal }, { snapshots, unread, starred }) => {
    await activate()
    if (!account || signal.aborted || !isCurrent() || (await readOwner()) !== owner) {
      return null
    }
    const store = await getStore()
    // What waited was sent or settled before the lists were requested. What waits now came from
    // another tab since, and the lists do not have it: the next sync sends it first.
    await loadRecords(store)
    if (records.size > 0) {
      return null
    }

    // What the server took meanwhile may be missing from them.
    const listed = new Map([...unread, ...starred].map((entry) => [entry.id, entry]))
    const nextEntries = new Map(
      [...listed].map(([id, entry]) => [id, takenChanges.applyToListed(entry)]),
    )
    const moves = [...listed.values()].map((entry) => ({
      feedId: entry.feed_id ?? entry.feed?.id ?? null,
      from: entry.status,
      to: nextEntries.get(entry.id).status,
    }))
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
    await recount(store, moves)
    account.meta = meta
    takenChanges.listsKept()
    publish.setAvailable(true)
    return { store, entries: [...nextEntries.values()], isCurrent }
  }

  // Refreshes the copy: replays queued changes, then keeps the newest unread and the starred
  // entries (up to the configured number each) and the sources. Lists and images are requested
  // outside the lock, so reading and queuing changes never wait for the server's answer.
  const syncEntries = async () => {
    const run = await exclusive(beginSync)
    const lists =
      run &&
      (await requestLists(
        { api, showHidden: getSettings().showHiddenFeeds, recentSnapshot, takenChanges },
        run,
      ))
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

  // The server refused the key: the copy goes, and what waits to be sent stays. True when it did.
  const keepWaiting = ({ sessionKey, server }) => {
    const endInterruption = interrupt()
    listRequests?.abort()
    return exclusive(async () => {
      const store = await getStore()
      generation += 1
      const key = await digest(sessionKey)
      const mark = await digest(server)
      const stayed = await keepOnlyWaiting(store, { key, mark, imageCache })
      if (stayed) {
        reset()
      } else {
        await wipe(store)
      }
      return stayed
    }).finally(endInterruption)
  }

  // Offline reading was turned off: changes made without a connection are sent first, then the copy
  // goes. `retired` is false when there was no copy, or while those changes still wait for the
  // server; `answered` says that the server was asked and answered.
  const retire = () =>
    exclusive(async () => {
      const store = await getStore()
      await reactivate()
      // Changes kept through a sign-out have no copy yet, and are sent like any other.
      if (!(await isAvailable()) && records.size === 0) {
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
      const stored = meta ? await loadEntries() : new Map()
      return describeCopy({ meta, entryCount: stored.size, store: await getStore(), storage })
    })

  const getServerVersionForResume = () =>
    exclusive(async () => {
      const meta = await activate()
      return meta?.syncedAt ? meta.version || null : null
    })

  return {
    checkCopyRevision,
    clear,
    discardChanges,
    enqueueEntryUpdates,
    getServerVersionForResume,
    getSummary,
    isAvailable: () => exclusive(isAvailable),
    keepOutsideChange,
    keepTakenChange,
    keepWaiting,
    readEntry,
    readEntryList,
    readSnapshot,
    replay,
    retire,
    sync,
  }
}

export default createOfflineRuntime
