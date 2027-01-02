import assert from "node:assert/strict"
import { test } from "node:test"

import {
  createMemoryStore,
  OFFLINE_DATABASE_NAME,
  OFFLINE_STORES,
  openIndexedDbStore,
} from "./database.js" // eslint-disable-line import/extensions

// Just enough of IndexedDB for openIndexedDbStore: requests and transactions that complete on a
// microtask, object stores backed by maps.
const createFakeIndexedDb = () => {
  const data = new Map()
  const opened = []
  const fakeRequest = (compute) => {
    const target = new EventTarget()
    Object.assign(target, { result: undefined, error: null })
    queueMicrotask(() => {
      target.result = compute()
      target.dispatchEvent(new Event("success"))
    })
    return target
  }
  const database = Object.assign(new EventTarget(), {
    objectStoreNames: { contains: (name) => data.has(name) },
    close: () => {
      database.closed = true
    },
    createObjectStore: (name, { keyPath }) => data.set(name, { keyPath, records: new Map() }),
    transaction: (names) => {
      const transaction = new EventTarget()
      const scope = new Set([names].flat())
      queueMicrotask(() =>
        queueMicrotask(() =>
          queueMicrotask(() => transaction.dispatchEvent(new Event("complete"))),
        ),
      )
      return Object.assign(transaction, {
        objectStore: (name) => {
          assert.ok(scope.has(name))
          const { keyPath, records } = data.get(name)
          return {
            get: (key) => fakeRequest(() => records.get(key)),
            getAll: () => fakeRequest(() => [...records.values()]),
            put: (record) => records.set(record[keyPath], record),
            delete: (key) => records.delete(key),
            clear: () => records.clear(),
          }
        },
      })
    },
  })
  return {
    data,
    database,
    open: (name, version) => {
      opened.push([name, version])
      const request = fakeRequest(() => database)
      queueMicrotask(() => request.dispatchEvent(new Event("upgradeneeded")))
      return request
    },
    opened,
  }
}

const contract = (name, createStore) => {
  test(`${name}: stores, reads, replaces and removes records per store`, async () => {
    const store = await createStore()
    await store.write("entries", {
      put: [
        { id: 1, title: "A" },
        { id: 2, title: "B" },
      ],
    })
    await store.write("entries", { put: [{ id: 1, title: "A2" }], remove: [2] })
    assert.deepEqual(await store.getAll("entries"), [{ id: 1, title: "A2" }])
    assert.deepEqual(await store.get("entries", 1), { id: 1, title: "A2" })
    assert.equal(await store.get("entries", 2), undefined)
    assert.deepEqual(await store.getAll("images"), [])
  })

  test(`${name}: clear empties every store`, async () => {
    const store = await createStore()
    await store.write("meta", { put: [{ key: "account", value: 1 }] })
    await store.write("actions", { put: [{ entryId: 5 }] })
    await store.clear()
    assert.deepEqual(await store.getAll("meta"), [])
    assert.deepEqual(await store.getAll("actions"), [])
  })

  test(`${name}: advances the copy revision with stored changes and clears`, async () => {
    const store = await createStore()
    assert.equal(await store.getRevision(), 0)
    assert.equal(await store.write("entries", { put: [{ id: 4 }] }), 1)
    assert.equal(await store.write("actions", { put: [{ entryId: 4 }] }), 2)
    await store.write("images", { put: [{ url: "image.jpg" }] })
    await store.write("entries", {})
    assert.equal(await store.getRevision(), 2)
    assert.equal(await store.clear(), 3)
    assert.equal(await store.getRevision(), 3)
  })
}

contract("memory store", () => createMemoryStore())
contract("IndexedDB store", () => openIndexedDbStore(createFakeIndexedDb()))

test("the memory store hands out copies, not the stored objects", async () => {
  const store = createMemoryStore()
  const record = { id: 1, nested: { value: 1 } }
  await store.write("entries", { put: [record] })
  record.nested.value = 2
  const read = await store.get("entries", 1)
  read.nested.value = 3
  const again = await store.get("entries", 1)
  assert.equal(again.nested.value, 1)
})

test("opening creates every store once and reports a closed database after a version change", async () => {
  const fake = createFakeIndexedDb()
  const store = await openIndexedDbStore(fake)
  assert.deepEqual(fake.opened, [[OFFLINE_DATABASE_NAME, 1]])
  assert.deepEqual([...fake.data.keys()], Object.keys(OFFLINE_STORES))
  assert.equal(store.isClosed(), false)
  fake.database.dispatchEvent(new Event("versionchange"))
  assert.equal(store.isClosed(), true)
  assert.equal(fake.database.closed, true)
})

test("opening fails clearly where IndexedDB is unavailable", async () => {
  await assert.rejects(() => openIndexedDbStore(null), /IndexedDB is unavailable/)
})
