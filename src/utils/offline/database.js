// Storage for the offline copy. The runtime only uses this small interface, so the logic can be
// tested against the in-memory implementation below.
export const OFFLINE_DATABASE_NAME = "newsflux-offline"
const OFFLINE_DATABASE_VERSION = 1
export const OFFLINE_STORES = { meta: "key", entries: "id", actions: "entryId", images: "url" }
const REVISION_KEY = "copyRevision"

const tracksCopy = (name) => name !== "images"

const requestToPromise = (request) =>
  new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result))
    request.addEventListener("error", () => reject(request.error))
  })

const transactionDone = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve())
    transaction.addEventListener("error", () => reject(transaction.error))
    transaction.addEventListener("abort", () => reject(transaction.error ?? new Error("aborted")))
  })

export const openIndexedDbStore = async (indexedDBImpl = globalThis.indexedDB) => {
  if (!indexedDBImpl) {
    throw new Error("IndexedDB is unavailable")
  }

  const request = indexedDBImpl.open(OFFLINE_DATABASE_NAME, OFFLINE_DATABASE_VERSION)
  request.addEventListener("upgradeneeded", () => {
    const database = request.result
    for (const [name, keyPath] of Object.entries(OFFLINE_STORES)) {
      if (!database.objectStoreNames.contains(name)) {
        database.createObjectStore(name, { keyPath })
      }
    }
  })
  const database = await requestToPromise(request)
  let closed = false
  // A newer build in another tab may upgrade the database; let it, and reopen on the next use.
  database.addEventListener("versionchange", () => {
    closed = true
    database.close()
  })

  const read = (storeName, method, ...args) =>
    requestToPromise(
      database
        .transaction(storeName, "readonly")
        .objectStore(storeName)
        [method](...args),
    )

  // Advance the revision in the same transaction as the copy change, including a clear. Separate
  // tabs cannot reuse a revision or observe it before the data is committed.
  const commit = async (names, change) => {
    const tracked = names.some((name) => tracksCopy(name))
    const scope = tracked ? [...new Set([...names, "meta"])] : names
    const transaction = database.transaction(scope, "readwrite")
    const done = transactionDone(transaction)
    if (!tracked) {
      change(transaction)
      await done
      return
    }

    const meta = transaction.objectStore("meta")
    const next = new Promise((resolve, reject) => {
      const request = meta.get(REVISION_KEY)
      request.addEventListener("error", () => reject(request.error))
      request.addEventListener("success", () => {
        try {
          const value = (request.result?.value ?? 0) + 1
          change(transaction)
          meta.put({ key: REVISION_KEY, value })
          resolve(value)
        } catch (error) {
          transaction.abort()
          reject(error)
        }
      })
    })
    const [revision] = await Promise.all([next, done])
    return revision
  }

  return {
    isClosed: () => closed,
    getRevision: async () => {
      const record = await read("meta", "get", REVISION_KEY)
      return record?.value ?? 0
    },
    getAll: async (storeName) => {
      const records = await read(storeName, "getAll")
      return storeName === "meta" ? records.filter(({ key }) => key !== REVISION_KEY) : records
    },
    get: (storeName, key) => read(storeName, "get", key),
    write: async (storeName, { put = [], remove = [] }) => {
      if (put.length === 0 && remove.length === 0) {
        return
      }
      return commit([storeName], (transaction) => {
        const objectStore = transaction.objectStore(storeName)
        for (const key of remove) {
          objectStore.delete(key)
        }
        for (const record of put) {
          objectStore.put(record)
        }
      })
    },
    clear: async (names = Object.keys(OFFLINE_STORES)) =>
      commit(names, (transaction) => {
        for (const name of names) {
          transaction.objectStore(name).clear()
        }
      }),
  }
}

const clone = (value) => structuredClone(value)

export const createMemoryStore = () => {
  const stores = new Map(Object.keys(OFFLINE_STORES).map((name) => [name, new Map()]))
  let revision = 0

  return {
    isClosed: () => false,
    getRevision: async () => revision,
    getAll: async (storeName) => [...stores.get(storeName).values()].map((record) => clone(record)),
    get: async (storeName, key) => clone(stores.get(storeName).get(key)),
    write: async (storeName, { put = [], remove = [] }) => {
      const store = stores.get(storeName)
      for (const key of remove) {
        store.delete(key)
      }
      for (const record of put) {
        store.set(record[OFFLINE_STORES[storeName]], clone(record))
      }
      if (tracksCopy(storeName) && (put.length > 0 || remove.length > 0)) {
        revision += 1
        return revision
      }
    },
    clear: async (names = Object.keys(OFFLINE_STORES)) => {
      for (const name of names) {
        stores.get(name).clear()
      }
      if (names.some((name) => tracksCopy(name))) {
        revision += 1
        return revision
      }
    },
  }
}
