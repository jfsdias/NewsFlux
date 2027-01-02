// Storage for the offline copy. The runtime only uses this small interface, so the logic can be
// tested against the in-memory implementation below.
export const OFFLINE_DATABASE_NAME = "newsflux-offline"
const OFFLINE_DATABASE_VERSION = 1
export const OFFLINE_STORES = { meta: "key", entries: "id", actions: "entryId", images: "url" }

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

  return {
    isClosed: () => closed,
    getAll: (storeName) => read(storeName, "getAll"),
    get: (storeName, key) => read(storeName, "get", key),
    write: async (storeName, { put = [], remove = [] }) => {
      const transaction = database.transaction(storeName, "readwrite")
      const objectStore = transaction.objectStore(storeName)
      for (const key of remove) {
        objectStore.delete(key)
      }
      for (const record of put) {
        objectStore.put(record)
      }
      await transactionDone(transaction)
    },
    clear: async (names = Object.keys(OFFLINE_STORES)) => {
      const transaction = database.transaction(names, "readwrite")
      for (const name of names) {
        transaction.objectStore(name).clear()
      }
      await transactionDone(transaction)
    },
  }
}

const clone = (value) => structuredClone(value)

export const createMemoryStore = () => {
  const stores = new Map(Object.keys(OFFLINE_STORES).map((name) => [name, new Map()]))

  return {
    isClosed: () => false,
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
    },
    clear: async (names = Object.keys(OFFLINE_STORES)) => {
      for (const name of names) {
        stores.get(name).clear()
      }
    },
  }
}
