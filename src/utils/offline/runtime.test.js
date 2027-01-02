import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }
    if (target && !path.extname(target) && existsSync(`${target}.js`)) {
      return nextResolve(pathToFileURL(`${target}.js`).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { createMemoryStore } = await import(new URL("database.js", import.meta.url))
const { parseEntryQuery, runEntryQuery } = await import(new URL("entry-query.js", import.meta.url))
const { default: createOfflineRuntime } = await import(new URL("runtime.js", import.meta.url))

const { classifyRefusal } = await import(new URL("replay.js", import.meta.url))

const minute = (value) => new Date(Date.UTC(2026, 0, 1, 12, value)).toISOString()
const feed = { id: 1, title: "Alpha Tech", category: { id: 10, title: "Tech" } }

const makeEntry = (id, overrides = {}) => ({
  id,
  feed_id: 1,
  feed,
  status: "unread",
  starred: false,
  title: `Story ${id}`,
  url: `https://example.com/story-${id}`,
  content: `<p>Body ${id}</p><img src="https://example.com/img-${id}.jpg">`,
  published_at: minute(id),
  changed_at: minute(id),
  ...overrides,
})

const networkError = () => Object.assign(new Error("Request failed"), { networkUnavailable: true })
const requestError = (status) => Object.assign(new Error("Request failed"), { status })

// A small Miniflux stand-in: entry lists are answered with the same query code the offline copy
// uses, and updates bump `changed_at` like the server does.
const createServer = (entries) => {
  const server = {
    entries: new Map(entries.map((entry) => [entry.id, entry])),
    clock: 100,
    puts: [],
    gets: [],
    fail: null,
    get: async (requestPath) => {
      server.gets.push(requestPath)
      if (server.fail) {
        throw server.fail(requestPath)
      }
      if (requestPath === "/v1/feeds") {
        return [feed]
      }
      if (requestPath === "/v1/categories") {
        return [feed.category]
      }
      if (requestPath === "/v1/feeds/counters") {
        const unread = [...server.entries.values()].filter(({ status }) => status === "unread")
        return { reads: {}, unreads: { 1: unread.length } }
      }
      if (requestPath === "/v1/me" || requestPath === "/v1/integrations/status") {
        return {}
      }
      return runEntryQuery([...server.entries.values()], parseEntryQuery(requestPath))
    },
    put: async (requestPath, body) => {
      if (server.fail) {
        throw server.fail(requestPath)
      }
      server.puts.push(body)
      const { entry_ids: entryIds, ...updates } = body
      for (const id of entryIds) {
        const entry = server.entries.get(id)
        if (entry) {
          server.clock += 1
          server.entries.set(id, { ...entry, ...updates, changed_at: minute(server.clock) })
        }
      }
    },
  }
  return server
}

const createImageCache = ({ bytes = 1000 } = {}) => {
  const cache = {
    stored: new Set(),
    clears: 0,
    download: async ({ url, aliases }) => {
      cache.stored.add(url)
      return { url, aliases, bytes }
    },
    remove: async (records) => {
      for (const { url } of records) {
        cache.stored.delete(url)
      }
    },
    clear: async () => {
      cache.clears += 1
      cache.stored.clear()
    },
  }
  return cache
}

const setup = ({
  entries = [1, 2, 3].map((id) => makeEntry(id)),
  getWaitingChanges,
  imageCache = createImageCache(),
  limit = 200,
  quota,
  recentSnapshot,
  server = createServer(entries),
  store = createMemoryStore(),
  changeChannel,
  takeArrivals,
} = {}) => {
  const published = { available: false, pending: new Map(), syncing: false }
  const session = { key: "https://example.com|token-a", server: "https://example.com" }
  const settings = { offlineArticleLimit: limit, showHiddenFeeds: false }
  const runtime = createOfflineRuntime({
    openStore: async () => store,
    changeChannel,
    imageCache,
    api: {
      get: (requestPath, options) => server.get(requestPath, options),
      put: (requestPath, body, options) => server.put(requestPath, body, options),
    },
    getSessionKey: () => session.key,
    getServer: () => session.server,
    getWaitingChanges,
    digest: async (value) => `digest:${value}`,
    getSettings: () => settings,
    getServerVersion: () => "2.2.10",
    storage: {
      estimate: async () => (quota ? { usage: 0, quota } : null),
      persisted: async () => false,
      persist: async () => true,
      shouldPersist: () => false,
    },
    publish: {
      setAvailable: (value) => {
        published.available = value
      },
      setPending: (value) => {
        published.pending = value
      },
      setSyncing: (value) => {
        published.syncing = value
      },
    },
    recentSnapshot,
    takeArrivals,
    now: () => 1000,
  })
  return { runtime, server, imageCache, published, session, settings, store }
}

const copyChannels = () => {
  const first = new EventTarget()
  const second = new EventTarget()
  return [
    Object.assign(first, { postMessage: () => second.dispatchEvent(new Event("message")) }),
    Object.assign(second, { postMessage: () => first.dispatchEvent(new Event("message")) }),
  ]
}

test("two open copies share offline reads and pending counts after a committed write", async () => {
  const [firstChannel, secondChannel] = copyChannels()
  const first = setup({ changeChannel: firstChannel })
  const { runtime, published, store, server } = first
  await runtime.sync()
  const before = await runtime.readEntry(1)
  assert.equal(before.status, "unread")
  const second = setup({ store, server, changeChannel: secondChannel })
  await second.runtime.enqueueEntryUpdates([1], { status: "read" })

  const after = await runtime.readEntry(1)
  assert.equal(after.status, "read")
  const counts = await runtime.readSnapshot("/v1/feeds/counters")
  assert.equal(counts.unreads[1], 2)
  assert.equal(published.pending.get(1).status, "read")
  assert.equal(server.entries.get(1).status, "unread")
})

test("a returning copy refreshes after missed messages, including a cleared copy", async () => {
  const first = setup()
  await first.runtime.sync()
  const before = await first.runtime.readEntry(1)
  assert.equal(before.status, "unread")
  const second = setup({ store: first.store, server: first.server })
  await second.runtime.enqueueEntryUpdates([1], { status: "read" })

  await first.runtime.checkCopyRevision()
  const after = await first.runtime.readEntry(1)
  assert.equal(after.status, "read")
  await second.runtime.clear()
  await first.runtime.checkCopyRevision()
  assert.equal(await first.runtime.readEntry(1), undefined)
  assert.equal(first.published.pending.size, 0)
})

test("a sync keeps the app's recent snapshot answers instead of requesting them again", async () => {
  const recent = new Map([
    ["/v1/feeds", [feed]],
    ["/v1/categories", [feed.category]],
    ["/v1/feeds/counters", { reads: {}, unreads: { 1: 3 } }],
  ])
  const { runtime, server } = setup({ recentSnapshot: (path) => recent.get(path) })

  assert.deepEqual(await runtime.sync(), { status: "synced", entryCount: 3 })
  for (const path of recent.keys()) {
    assert.equal(server.gets.includes(path), false, path)
  }
  // Paths the app did not load moments ago are still requested.
  assert.equal(server.gets.includes("/v1/me"), true)
  assert.deepEqual(await runtime.readSnapshot("/v1/feeds/counters"), {
    reads: {},
    unreads: { 1: 3 },
  })
})

const unreadPath = "/v1/entries?status=unread&order=published_at&direction=desc&limit=50"

test("stories that arrived while the app was closed join the copy once, counted as unread", async () => {
  const waiting = [
    { receivedAt: 2000, response: { total: 5, entries: [5, 4, 3].map((id) => makeEntry(id)) } },
  ]
  const { runtime } = setup({ takeArrivals: async () => waiting.shift() ?? null })
  await runtime.sync()

  const { entries } = await runtime.readEntryList(unreadPath)
  assert.deepEqual(
    entries.map(({ id }) => id),
    [5, 4, 3, 2, 1],
  )
  const { content } = await runtime.readEntry(5)
  assert.equal(content.includes("Body 5"), true)
  const { unreads } = await runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(unreads, { 1: 5 })
})

test("an answer older than the last sync, or one that cannot be read, changes nothing", async () => {
  const waiting = [
    { receivedAt: 900, response: { total: 1, entries: [makeEntry(9)] } },
    { receivedAt: 2000, response: { nothing: true } },
    new Error("broken"),
  ]
  const { runtime } = setup({
    takeArrivals: async () => {
      const next = waiting.shift() ?? null
      if (next instanceof Error) {
        throw next
      }
      return next
    },
  })
  await runtime.sync()

  for (let read = 0; read < 3; read += 1) {
    const { entries } = await runtime.readEntryList(unreadPath)
    assert.equal(entries.length, 3)
  }
  assert.equal(waiting.length, 0)
})

test("arrivals that could not be stored are tried again on the next read", async () => {
  const waiting = [{ receivedAt: 2000, response: { total: 1, entries: [makeEntry(9)] } }]
  const { runtime, store } = setup({ takeArrivals: async () => waiting.shift() ?? null })
  await runtime.sync()

  const { write } = store
  store.write = async () => {
    throw new Error("QuotaExceededError")
  }
  const before = await runtime.readEntryList(unreadPath)
  assert.equal(before.entries.length, 3)

  store.write = write
  const after = await runtime.readEntryList(unreadPath)
  assert.deepEqual(
    after.entries.map(({ id }) => id),
    [9, 3, 2, 1],
  )
})

test("arrivals of a signed-out copy are not kept", async () => {
  const { runtime, store } = setup({
    takeArrivals: async () => ({
      receivedAt: 2000,
      response: { total: 1, entries: [makeEntry(9)] },
    }),
  })
  assert.equal(await runtime.readEntryList(unreadPath), undefined)
  assert.deepEqual(await store.getAll("entries"), [])
})

test("after a replay that sent changes, a sync requests every snapshot again", async () => {
  const recent = new Map([["/v1/feeds/counters", { reads: {}, unreads: { 1: 3 } }]])
  const { runtime, server } = setup({ recentSnapshot: (path) => recent.get(path) })
  await runtime.sync()
  // A change made while offline is queued and sent by the next sync.
  assert.equal(await runtime.enqueueEntryUpdates([1], { status: "read" }), true)
  server.gets.length = 0

  await runtime.sync()

  assert.equal(server.puts.length > 0, true)
  assert.equal(server.gets.includes("/v1/feeds/counters"), true)
  assert.deepEqual(await runtime.readSnapshot("/v1/feeds/counters"), {
    reads: {},
    unreads: { 1: 2 },
  })
})

test("nothing is served before the first sync", async () => {
  const { runtime } = setup()

  assert.equal(await runtime.isAvailable(), false)
  assert.equal(await runtime.readEntryList("/v1/entries?status=unread"), undefined)
  assert.equal(await runtime.readEntry(1), undefined)
  assert.equal(await runtime.readSnapshot("/v1/feeds"), undefined)
  assert.equal(await runtime.enqueueEntryUpdates([1], { status: "read" }), false)
})

test("a sync keeps the newest unread and the starred entries with sources and images", async () => {
  const entries = [
    makeEntry(1),
    makeEntry(2),
    makeEntry(3),
    makeEntry(4, { status: "read" }),
    makeEntry(5, { status: "read", starred: true }),
  ]
  const { runtime, imageCache, published } = setup({ entries, limit: 2 })

  const result = await runtime.sync()

  assert.deepEqual(result, { status: "synced", entryCount: 3 })
  assert.equal(published.available, true)
  assert.equal(published.syncing, false)
  const list = await runtime.readEntryList("/v1/entries?order=published_at&direction=desc")
  assert.equal(list.offline, true)
  assert.deepEqual(
    list.entries.map(({ id }) => id),
    [5, 3, 2],
  )
  const entry = await runtime.readEntry(3)
  assert.equal(entry.title, "Story 3")
  assert.deepEqual(await runtime.readSnapshot("/v1/feeds"), [feed])
  assert.deepEqual(
    [...imageCache.stored].toSorted(),
    [2, 3, 5].map((id) => `https://example.com/img-${id}.jpg`),
  )
  await assert.rejects(runtime.readEntry(1), { category: "offline", operation: "reader" })
})

test("entries and images that leave the server lists leave the copy", async () => {
  const { runtime, server, imageCache } = setup()
  await runtime.sync()

  server.entries.set(1, { ...server.entries.get(1), status: "read" })
  await runtime.sync()

  await assert.rejects(runtime.readEntry(1), { category: "offline" })
  assert.equal(imageCache.stored.has("https://example.com/img-1.jpg"), false)
  const summary = await runtime.getSummary()
  assert.equal(summary.entryCount, 2)
})

test("images stop at the storage budget", async () => {
  // Half of a 5000-byte free quota leaves room for two 1000-byte images.
  const { runtime, imageCache } = setup({ quota: 5000 })
  await runtime.sync()

  assert.equal(imageCache.stored.size, 2)
  const summary = await runtime.getSummary()
  assert.equal(summary.imageBytes, 2000)
  assert.equal(summary.entryCount, 3)
})

test("changes made offline show at once, adjust counters and are sent on replay", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()

  assert.equal(await runtime.enqueueEntryUpdates([1, 2], { status: "read" }), true)
  assert.equal(await runtime.enqueueEntryUpdates([3], { starred: true }), true)

  const readEntry = await runtime.readEntry(1)
  assert.equal(readEntry.status, "read")
  const unreadList = await runtime.readEntryList("/v1/entries?status=unread")
  assert.deepEqual(
    unreadList.entries.map(({ id }) => id),
    [3],
  )
  const counters = await runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 1 })
  assert.equal(published.pending.size, 3)

  const result = await runtime.replay()

  assert.deepEqual(result, { sent: 3, conflicts: 0, refused: 0, answered: true })
  assert.deepEqual(server.puts, [
    { entry_ids: [1, 2], status: "read" },
    { entry_ids: [3], starred: true },
  ])
  assert.equal(published.pending.size, 0)
  assert.equal(server.entries.get(1).status, "read")
})

test("replaying again sends nothing: changes the server already has are settled", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  // Another device marked it read too, after the change made here.
  server.entries.set(1, { ...server.entries.get(1), status: "read", changed_at: minute(90) })

  assert.deepEqual(await runtime.replay(), { sent: 0, conflicts: 0, refused: 0, answered: true })
  assert.deepEqual(server.puts, [])
  assert.equal(published.pending.size, 0)
})

test("a newer change on the server wins over the change made offline", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([2], { status: "read", starred: true })
  // Meanwhile another device starred it and kept it unread.
  server.entries.set(2, { ...server.entries.get(2), starred: true, changed_at: minute(90) })

  const result = await runtime.replay()

  assert.deepEqual(result, { sent: 0, conflicts: 1, refused: 0, answered: true })
  assert.deepEqual(server.puts, [])
  assert.equal(published.pending.size, 0)
  const stored = await runtime.readEntry(2)
  assert.equal(stored.status, "unread")
  assert.equal(stored.starred, true)
})

test("replay stops without a connection and keeps the changes for later", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })

  server.fail = networkError
  assert.deepEqual(await runtime.replay(), {
    sent: 0,
    conflicts: 0,
    refused: 0,
    stopped: true,
    answered: false,
  })
  assert.deepEqual(await runtime.sync(), { status: "skipped" })
  assert.equal(published.pending.size, 1)

  server.fail = null
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.equal(published.pending.size, 0)
})

test("a change the server refuses is dropped instead of retried forever", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  server.put = async () => {
    throw Object.assign(new Error("Request failed"), { status: 400 })
  }

  assert.deepEqual(await runtime.replay(), { sent: 0, conflicts: 0, refused: 1, answered: true })
  assert.equal(published.pending.size, 0)
})

test("a refused batch sends each story and reverts only the one refused", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1, 2, 3], { status: "read" })
  const { put } = server
  const attempts = []
  server.put = async (requestPath, body) => {
    attempts.push(body.entry_ids)
    if (body.entry_ids.includes(2)) {
      throw requestError(400)
    }
    return put(requestPath, body)
  }

  const result = await runtime.replay()
  assert.deepEqual(attempts, [[1, 2, 3], [1], [2], [3]])
  assert.deepEqual(result, { sent: 2, conflicts: 0, refused: 1, answered: true })
  assert.equal(published.pending.size, 0)
  assert.deepEqual(await readCopy(runtime, 2), { starred: false, status: "unread", unread: 1 })
  assert.equal(server.entries.get(1).status, "read")
  assert.equal(server.entries.get(3).status, "read")
})

for (const status of [401, 403, 404, 429]) {
  test(`after a ${status}, a newer choice made elsewhere still wins`, async () => {
    const { runtime, server } = setup()
    await runtime.sync()
    await runtime.enqueueEntryUpdates([1, 2], { status: "read" })
    const { put } = server
    server.put = async () => {
      throw requestError(status)
    }
    await runtime.replay()

    // Nothing was taken, so this later time is another device's.
    server.entries.set(1, { ...server.entries.get(1), changed_at: minute(300) })
    server.put = put
    assert.deepEqual(await runtime.replay(), {
      sent: 1,
      conflicts: 1,
      refused: 0,
      answered: true,
    })
    assert.equal(server.entries.get(1).status, "unread")
    assert.equal(server.entries.get(2).status, "read")
  })
}

for (const status of [408, 503]) {
  test(`after a ${status}, the change may have been taken and is sent again`, async () => {
    const { runtime, server } = setup()
    await runtime.sync()
    await runtime.enqueueEntryUpdates([1], { status: "read" })
    await runtime.enqueueEntryUpdates([1], { starred: true })
    const { put } = server
    server.put = async (requestPath, body) => {
      await put(requestPath, body)
      throw requestError(status)
    }
    await runtime.replay()

    server.put = put
    assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
    assert.equal(server.entries.get(1).starred, true)
  })
}

for (const status of [403, 404, 408]) {
  test(`a ${status} from replay leaves the entire batch waiting`, async () => {
    const { runtime, server, published } = setup()
    await runtime.sync()
    await runtime.enqueueEntryUpdates([1, 2, 3], { status: "read" })
    server.put = async () => {
      throw requestError(status)
    }

    const result = await runtime.replay()
    assert.equal(result.stopped, true)
    assert.equal(result.sent, 0)
    assert.equal(result.refused, 0)
    assert.equal(result.answered, false)
    assert.equal(published.pending.size, 3)
  })
}

test("a transient error midway through a split keeps the rest for the next run", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1, 2, 3], { status: "read" })
  const { put } = server
  const attempts = []
  server.put = async (requestPath, body) => {
    attempts.push(body.entry_ids)
    if (body.entry_ids.length > 1 || body.entry_ids[0] === 2) {
      const status = body.entry_ids.length > 1 ? 400 : 503
      throw requestError(status)
    }
    return put(requestPath, body)
  }

  const result = await runtime.replay()
  assert.deepEqual(attempts, [[1, 2, 3], [1], [2]])
  assert.deepEqual(result, { sent: 1, conflicts: 0, refused: 0, stopped: true, answered: false })
  assert.deepEqual([...published.pending.keys()], [2, 3])

  // Story 3 was in the refused batch but was never sent on its own. The other device wins.
  server.entries.set(3, { ...server.entries.get(3), changed_at: minute(300) })
  server.put = put
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 1, refused: 0, answered: true })
  assert.equal(server.entries.get(2).status, "read")
  assert.equal(server.entries.get(3).status, "unread")
})

const setupLongChangedList = async () => {
  const entries = [makeEntry(1), makeEntry(502)]
  const app = setup({ entries })
  await app.runtime.sync()
  await app.runtime.enqueueEntryUpdates([1, 502], { status: "read" })
  // The oldest of the 501 changes, and the last one by ID.
  app.server.entries.set(502, makeEntry(502, { changed_at: minute(510) }))
  for (let id = 2; id <= 501; id += 1) {
    app.server.entries.set(id, makeEntry(id, { changed_at: minute(600) }))
  }
  app.server.gets.length = 0
  return app
}

test("a newer server choice on the second page wins", async () => {
  const { runtime, server } = await setupLongChangedList()

  await runtime.replay()

  assert.equal(server.entries.get(502).status, "unread")
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
  assert.equal(server.gets.length, 2)
})

test("a story that changes between two pages is still seen", async () => {
  const { runtime, server } = await setupLongChangedList()
  const { get } = server
  server.get = async (...args) => {
    const page = await get(...args)
    // Another device touches it again as the first page leaves: it would move to the top of a list
    // ordered by time.
    server.entries.set(502, makeEntry(502, { changed_at: minute(700) }))
    return page
  }

  await runtime.replay()

  assert.equal(server.entries.get(502).status, "unread")
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
})

test("new stories outside the waiting IDs cost no page", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([2], { status: "read" })
  server.entries.set(2, makeEntry(2, { changed_at: minute(4) }))
  for (let id = 4; id <= 504; id += 1) {
    server.entries.set(id, makeEntry(id))
  }
  const { get } = server
  const pageSizes = []
  server.get = async (...args) => {
    const page = await get(...args)
    pageSizes.push(page.entries.length)
    return page
  }

  await runtime.replay()

  assert.deepEqual(pageSizes, [1])
  assert.deepEqual(server.puts, [])
})

test("400 falls back only on the first scan page", async () => {
  const { runtime, server, published } = await setupLongChangedList()
  const { get } = server
  server.get = async (requestPath, options) => {
    if (new URLSearchParams(requestPath.split("?", 2)[1]).get("after_entry_id") !== "0") {
      throw requestError(400)
    }
    return get(requestPath, options)
  }

  const result = await runtime.replay()
  assert.equal(result.stopped, true)
  assert.equal(published.pending.size, 2)
  assert.deepEqual(server.puts, [])

  server.get = async () => {
    throw requestError(400)
  }
  await runtime.replay()
  assert.deepEqual(server.puts, [{ entry_ids: [1, 502], status: "read" }])
})

test("only a refused request body can be split or discarded", () => {
  for (const status of [400, 413, 422]) {
    assert.equal(classifyRefusal(status), "refused")
  }
  for (const status of [undefined, 401, 403, 404, 405, 408, 409, 425, 429, 500, 503]) {
    assert.equal(classifyRefusal(status), "stays")
  }
})

test("read and saved conflicts on the same story correct both fields in one write", async () => {
  const { runtime, server, published, store } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read", starred: true })
  server.entries.set(1, makeEntry(1, { changed_at: minute(90) }))
  const { write } = store
  const writes = []
  store.write = (name, changes) => {
    if (name === "entries") {
      writes.push(changes.put.map(({ id }) => id))
    }
    return write(name, changes)
  }

  await runtime.replay()

  assert.deepEqual(await readCopy(runtime), { starred: false, status: "unread", unread: 3 })
  assert.deepEqual(writes, [[1]])
  assert.deepEqual(server.puts, [])
  assert.equal(published.pending.size, 0)
})

test("a new visit sends what an earlier one left waiting, before reading anything", async () => {
  const earlier = setup()
  const { imageCache, server, store } = earlier
  await earlier.runtime.sync()
  await earlier.runtime.enqueueEntryUpdates([1], { status: "read", starred: true })

  const next = setup({ imageCache, server, store })
  server.gets.length = 0
  assert.deepEqual(await next.runtime.replay(), {
    sent: 2,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.deepEqual(server.puts, [
    { entry_ids: [1], status: "read" },
    { entry_ids: [1], starred: true },
  ])
  assert.equal(server.gets.length, 1)

  // Nothing waits now: the server is not asked, so nothing is said about it.
  server.gets.length = 0
  assert.deepEqual(await next.runtime.replay(), {
    sent: 0,
    conflicts: 0,
    refused: 0,
    answered: false,
  })
  assert.deepEqual(server.gets, [])
})

test("a tab open since before sends what another tab left waiting", async () => {
  const first = setup()
  const { imageCache, server, store } = first
  await first.runtime.sync()
  const second = setup({ imageCache, server, store })
  await second.runtime.enqueueEntryUpdates([2], { starred: true })

  assert.deepEqual(await first.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.deepEqual(await store.getAll("actions"), [])
})

test("a rate limit or server error keeps the change for later", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  server.put = async () => {
    throw Object.assign(new Error("Request failed"), { status: 503 })
  }

  const replayed = await runtime.replay()
  assert.equal(replayed.stopped, true)
  assert.equal(published.pending.size, 1)
})

test("an entry deleted on the server leaves the copy once its change is replayed", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { starred: true })
  server.entries.delete(1)

  assert.deepEqual(await runtime.sync(), { status: "synced", entryCount: 2 })
  assert.equal(published.pending.size, 0)
  await assert.rejects(runtime.readEntry(1), { category: "offline" })
})

test("an online change discards the saved change of the same field", async () => {
  const { runtime, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read", starred: true })

  await runtime.discardChanges([1], { status: "unread" })

  assert.deepEqual(published.pending.get(1), { starred: true })
})

test("another account or server on this browser wipes the copy", async () => {
  const { runtime, session, imageCache, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })

  session.key = "https://example.org|token-b"

  assert.equal(await runtime.isAvailable(), false)
  assert.equal(published.available, false)
  assert.equal(published.pending.size, 0)
  assert.equal(imageCache.clears, 1)

  session.key = "https://example.com|token-a"
  assert.equal(await runtime.isAvailable(), false)
})

test("signing out leaves nothing to read", async () => {
  const { runtime, session } = setup()
  await runtime.sync()

  session.key = ""

  assert.equal(await runtime.readEntryList("/v1/entries"), undefined)
  assert.equal(await runtime.getServerVersionForResume(), null)
})

const refuseKey = ({ runtime, session }) => {
  const refused = { sessionKey: session.key, server: session.server }
  session.key = ""
  session.server = ""
  return runtime.keepWaiting(refused)
}

// A story read without the server, and then the key is refused: the app ends the session.
const signedOutByServer = async (options) => {
  const app = setup(options)
  await app.runtime.sync()
  await app.runtime.enqueueEntryUpdates([1], { status: "read" })
  return { ...app, isKept: await refuseKey(app) }
}

const count = async (store, name) => {
  const records = await store.getAll(name)
  return records.length
}

const signIn = (session, { server = "https://example.com", token = "token-b" } = {}) => {
  session.server = server
  session.key = `${server}|${token}`
}

test("a refused key takes the copy and keeps what waits, which the same server gets", async () => {
  const { runtime, server, session, store, imageCache, published, isKept } =
    await signedOutByServer()

  assert.equal(isKept, true)
  assert.deepEqual(await store.getAll("entries"), [])
  assert.deepEqual(await store.getAll("images"), [])
  assert.equal(imageCache.stored.size, 0)
  assert.equal(await count(store, "actions"), 1)
  assert.equal(published.available, false)
  assert.equal(published.pending.size, 0)
  // Signed out, a read finds nothing and erases nothing.
  assert.equal(await runtime.readEntryList("/v1/entries"), undefined)
  assert.equal(await count(store, "actions"), 1)

  signIn(session)
  assert.deepEqual(await runtime.sync(), { status: "synced", entryCount: 2 })
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
  assert.equal(server.entries.get(1).status, "read")
  assert.equal(await count(store, "actions"), 0)
})

test("what was kept is also what the next opening sends before its first lists", async () => {
  const { runtime, server, session } = await signedOutByServer()

  signIn(session)
  assert.deepEqual(await runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.equal(server.entries.get(1).status, "read")
})

test("a kept change does not lose to what the app itself had sent of that story", async () => {
  const app = setup()
  const { runtime, server, session } = app
  await runtime.sync()
  // Read with the server there, and then saved without it.
  await server.put("/v1/entries", { entry_ids: [1], status: "read" })
  await runtime.keepTakenChange([1], { status: "read" })
  await runtime.enqueueEntryUpdates([1], { starred: true })
  // Another story was changed on another device meanwhile: there the server still wins.
  await runtime.enqueueEntryUpdates([2], { starred: true })
  server.entries.set(2, { ...server.entries.get(2), changed_at: minute(300) })
  assert.equal(await refuseKey(app), true)

  signIn(session)
  const { sent, conflicts } = await runtime.replay()
  assert.deepEqual({ sent, conflicts }, { sent: 1, conflicts: 1 })
  assert.equal(server.entries.get(1).starred, true)
  assert.equal(server.entries.get(2).starred, false)
})

test("what waits stays when the app is closed while the refused copy is being erased", async () => {
  const app = setup()
  const { runtime, server, session, store } = app
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  const { clear } = store
  store.clear = async () => {
    throw new Error("closed")
  }
  await assert.rejects(refuseKey(app), /closed/)
  store.clear = clear

  signIn(session)
  await runtime.sync()
  assert.equal(server.entries.get(1).status, "read")
  assert.equal(await count(store, "actions"), 0)
})

test("a sign-in on another server erases what was kept for the first", async () => {
  const { runtime, server, session, store } = await signedOutByServer()

  signIn(session, { server: "https://example.org" })
  await runtime.sync()
  assert.deepEqual(server.puts, [])
  assert.equal(await count(store, "actions"), 0)

  signIn(session)
  await runtime.sync()
  assert.deepEqual(server.puts, [])
})

test("clearing, as signing out does, erases what was kept", async () => {
  const { runtime, server, session, store } = await signedOutByServer()

  await runtime.clear()
  signIn(session)
  await runtime.sync()

  assert.deepEqual(server.puts, [])
  assert.equal(await count(store, "actions"), 0)
})

test("with offline reading off, what was kept is sent before the copy goes", async () => {
  const { runtime, server, session, settings, store } = await signedOutByServer()

  signIn(session)
  settings.offlineArticleLimit = 0
  assert.deepEqual(await runtime.retire(), { retired: true, answered: true })
  assert.equal(server.entries.get(1).status, "read")
  assert.equal(await count(store, "meta"), 0)
})

test("nothing is kept from a copy that belongs to another sign-in", async () => {
  const { runtime, session, store } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })

  assert.equal(
    await runtime.keepWaiting({ sessionKey: "someone-else", server: session.server }),
    false,
  )
  assert.equal(await count(store, "actions"), 0)
})

test("clearing removes entries, queued changes and images", async () => {
  const { runtime, imageCache, published } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })

  await runtime.clear()

  assert.equal(await runtime.isAvailable(), false)
  assert.equal(published.pending.size, 0)
  assert.equal(imageCache.stored.size, 0)
})

test("the copy leaves out the sign-in details and private addresses of each feed", async () => {
  const secrets = {
    apprise_service_urls: "secret-apprise",
    cookie: "secret-cookie",
    ntfy_topic: "secret-topic",
    password: "secret-password",
    proxy_url: "secret-proxy",
    username: "secret-username",
    webhook_url: "secret-webhook",
  }
  const { runtime, server, store } = setup({
    entries: [makeEntry(1, { feed: { ...feed, ...secrets } })],
    recentSnapshot: (path) => (path === "/v1/feeds" ? answer : undefined),
    takeArrivals: async () => ({
      receivedAt: 2000,
      response: { total: 1, entries: [makeEntry(2, { feed: { ...feed, ...secrets } })] },
    }),
  })
  const answer = [{ ...feed, ...secrets }]
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })

  const list = await runtime.readEntryList("/v1/entries")
  assert.deepEqual(
    list.entries.map((entry) => entry.feed),
    [feed, feed],
  )
  assert.deepEqual(await runtime.readSnapshot("/v1/feeds"), [feed])
  const kept = await Promise.all(["meta", "entries", "actions"].map((name) => store.getAll(name)))
  assert.doesNotMatch(JSON.stringify(kept), /secret-/)
  // What the app is showing keeps the server's answer.
  assert.equal(answer[0].password, "secret-password")
  assert.equal(server.entries.get(1).feed.cookie, "secret-cookie")
})

test("turning offline reading off sends the waiting changes before the copy goes", async () => {
  const { runtime, server, imageCache, published, settings, store } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  settings.offlineArticleLimit = 0

  server.fail = networkError
  assert.deepEqual(await runtime.retire(), { retired: false, answered: false })
  assert.equal(published.pending.size, 1)
  assert.equal(published.available, true)

  server.fail = null
  assert.deepEqual(await runtime.retire(), { retired: true, answered: true })
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
  assert.equal(published.pending.size, 0)
  assert.equal(published.available, false)
  assert.equal(imageCache.stored.size, 0)
  assert.deepEqual(await store.getAll("entries"), [])

  server.gets.length = 0
  assert.deepEqual(await runtime.retire(), { retired: false, answered: false })
  assert.deepEqual(server.gets, [])
})

test("turning offline reading off without waiting changes needs no connection", async () => {
  const { runtime, server, published } = setup()
  await runtime.sync()

  server.fail = networkError
  assert.deepEqual(await runtime.retire(), { retired: true, answered: false })
  assert.equal(published.available, false)
})

test("turning offline reading off sends what another tab left waiting", async () => {
  const first = setup()
  const { imageCache, server, store } = first
  await first.runtime.sync()
  // Open before the change below, so it has read the storage once and saw nothing waiting.
  assert.equal(await first.runtime.isAvailable(), true)
  const second = setup({ imageCache, server, store })
  await second.runtime.enqueueEntryUpdates([2], { starred: true })

  server.fail = networkError
  assert.deepEqual(await first.runtime.retire(), { retired: false, answered: false })
  assert.equal(first.published.pending.size, 1)

  server.fail = null
  assert.deepEqual(await first.runtime.retire(), { retired: true, answered: true })
  assert.deepEqual(server.puts, [{ entry_ids: [2], starred: true }])
  assert.deepEqual(await store.getAll("actions"), [])
})

test("a tab that saw no copy yet does not erase what another tab left waiting", async () => {
  const early = setup()
  const { imageCache, server, store } = early
  assert.equal(await early.runtime.isAvailable(), false)
  const other = setup({ imageCache, server, store })
  await other.runtime.sync()
  await other.runtime.enqueueEntryUpdates([2], { starred: true })

  server.fail = networkError
  assert.deepEqual(await early.runtime.retire(), { retired: false, answered: false })
  const kept = await store.getAll("actions")
  assert.equal(kept.length, 1)

  server.fail = null
  assert.deepEqual(await early.runtime.retire(), { retired: true, answered: true })
  assert.deepEqual(server.puts, [{ entry_ids: [2], starred: true }])
})

test("a change another tab makes while the waiting ones are sent keeps the copy", async () => {
  const { imageCache, runtime, server, store } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  const other = setup({ imageCache, server, store })
  const { put } = server
  server.put = async (...request) => {
    await put(...request)
    server.put = put
    await other.runtime.enqueueEntryUpdates([3], { starred: true })
  }

  assert.deepEqual(await runtime.retire(), { retired: false, answered: true })
  const kept = await store.getAll("actions")
  assert.deepEqual(
    kept.map(({ entryId }) => entryId),
    [3],
  )
  assert.deepEqual(await runtime.retire(), { retired: true, answered: true })
  assert.deepEqual(server.puts, [
    { entry_ids: [1], status: "read" },
    { entry_ids: [3], starred: true },
  ])
})

test("a change is refused once another tab has removed the copy", async () => {
  const { imageCache, runtime, server, store } = setup()
  await runtime.sync()
  const other = setup({ imageCache, server, store })
  assert.deepEqual(await other.runtime.retire(), { retired: true, answered: false })

  assert.equal(await runtime.enqueueEntryUpdates([1], { status: "read" }), false)
  assert.deepEqual(await store.getAll("actions"), [])
})

test("with offline reading off, what an interrupted sync or removal left goes too", async () => {
  const { runtime, server, imageCache, store } = setup({ limit: 0 })
  await store.write("entries", { put: [{ id: 1, entry: makeEntry(1) }] })
  await store.write("images", {
    put: [{ url: "https://img.example/1.jpg", aliases: [], bytes: 1 }],
  })
  imageCache.stored.add("https://img.example/1.jpg")

  assert.deepEqual(await runtime.retire(), { retired: false, answered: false })
  assert.deepEqual(await store.getAll("entries"), [])
  assert.deepEqual(await store.getAll("images"), [])
  assert.equal(imageCache.stored.size, 0)
  assert.deepEqual(server.gets, [])
})

test("the setting at zero keeps no copy", async () => {
  const { runtime, server } = setup({ limit: 0 })

  assert.deepEqual(await runtime.sync(), { status: "skipped" })
  assert.deepEqual(server.gets, [])
})

test("the saved server version lets the app resume offline", async () => {
  const { runtime } = setup()
  assert.equal(await runtime.getServerVersionForResume(), null)
  await runtime.sync()
  assert.equal(await runtime.getServerVersionForResume(), "2.2.10")
})

// Holds the server's article lists back. `asked` resolves once a sync waits for them, `release`
// lets them answer; by default they end early when the sync drops them, as a browser request does.
const holdLists = (server, { heedsSignal = true } = {}) => {
  const { get } = server
  const asked = Promise.withResolvers()
  const held = Promise.withResolvers()
  server.get = async (requestPath, { signal } = {}) => {
    if (!requestPath.startsWith("/v1/entries?")) {
      return get(requestPath)
    }
    const answer = await get(requestPath)
    asked.resolve()
    const dropped = Promise.withResolvers()
    if (heedsSignal) {
      signal?.addEventListener("abort", () => dropped.reject(networkError()))
    }
    await Promise.race([held.promise, dropped.promise])
    return answer
  }
  return {
    asked: asked.promise,
    release: () => {
      server.get = get
      held.resolve()
    },
  }
}

// Fails instead of waiting for ever when the runtime is held by a request without an answer.
const soon = (promise) => {
  const limit = Promise.withResolvers()
  const timer = setTimeout(() => limit.reject(new Error("still waiting")), 500)
  return Promise.race([promise, limit.promise]).finally(() => clearTimeout(timer))
}

test("a sync whose lists never answer holds neither a change nor an article of the copy", async () => {
  const { published, runtime, server, store } = setup()
  await runtime.sync()
  const lists = holdLists(server)
  const syncing = runtime.sync()
  await lists.asked

  const article = await soon(runtime.readEntry(2))
  assert.equal(article.title, "Story 2")
  assert.equal(await soon(runtime.enqueueEntryUpdates([1], { status: "read" })), true)
  const kept = await store.getAll("actions")
  assert.deepEqual(
    kept.map(({ entryId }) => entryId),
    [1],
  )
  assert.equal(published.pending.size, 1)

  // The sync ends there, without waiting: the next one sends the change before it asks again.
  assert.deepEqual(await soon(syncing), { status: "skipped" })
  assert.equal(published.syncing, false)
  lists.release()
  assert.deepEqual(await runtime.sync(), { status: "synced", entryCount: 2 })
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
  assert.equal(published.pending.size, 0)
})

test("lists requested before a change was queued never replace it", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  const lists = holdLists(server, { heedsSignal: false })
  const syncing = runtime.sync()
  await lists.asked

  assert.equal(await soon(runtime.enqueueEntryUpdates([1], { status: "read" })), true)
  lists.release()
  // Sent before the old lists are looked at: nothing waits any more, and they are still old.
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.deepEqual(await syncing, { status: "skipped" })
  const { status } = await runtime.readEntry(1)
  assert.equal(status, "read")
})

test("removing the copy ends a sync whose lists never answer, and nothing comes back", async () => {
  const { published, runtime, server, store } = setup()
  await runtime.sync()
  const lists = holdLists(server)
  const syncing = runtime.sync()
  await lists.asked

  await soon(runtime.clear())
  assert.deepEqual(await soon(syncing), { status: "skipped" })
  assert.deepEqual(await store.getAll("entries"), [])
  assert.deepEqual(await store.getAll("meta"), [])
  assert.equal(published.available, false)
})

test("concurrent sync requests share one run", async () => {
  const { runtime, server } = setup()
  const [first, second] = await Promise.all([runtime.sync(), runtime.sync()])

  assert.equal(first, second)
  assert.equal(server.gets.filter((requestPath) => requestPath === "/v1/feeds").length, 1)
})

// What the reader does with the server there: it takes the change and moves the entry's time.
const changeOnline = async ({ runtime, server }, entryIds, updates) => {
  await server.put("/v1/entries", { entry_ids: entryIds, ...updates })
  server.puts.length = 0
  await runtime.keepTakenChange(entryIds, updates)
}

test("a story read with the server there, then saved without it, is saved", async () => {
  const app = setup()
  await app.runtime.sync()
  await changeOnline(app, [1], { status: "read" })
  await app.runtime.enqueueEntryUpdates([1], { starred: true })

  assert.deepEqual(await app.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.deepEqual(app.server.puts, [{ entry_ids: [1], starred: true }])

  // Once more, after what was sent from the device.
  await app.runtime.enqueueEntryUpdates([1], { status: "unread" })
  assert.deepEqual(await app.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.equal(app.server.entries.get(1).status, "unread")
})

test("changes left half way by the connection are all sent afterwards", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  await runtime.enqueueEntryUpdates([1], { starred: true })
  const { put } = server
  server.put = async (requestPath, body) => {
    if (body.starred) {
      throw networkError()
    }
    return put(requestPath, body)
  }
  const stopped = await runtime.replay()
  assert.equal(stopped.stopped, true)
  assert.equal(server.entries.get(1).status, "read")

  server.put = put
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.equal(server.entries.get(1).starred, true)
})

test("a change the server took without answering does not cost the next one", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await server.put("/v1/entries", { entry_ids: [1], status: "read" })
  await runtime.enqueueEntryUpdates([1], { status: "read" }, { mayBeTaken: true })
  await runtime.enqueueEntryUpdates([1], { starred: true })

  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.equal(server.entries.get(1).starred, true)
})

// The server leaves the next request of this kind without an answer until it is ended.
const holdNext = (server, method, { isTaken = false } = {}) => {
  const answer = server[method]
  const { promise: asked, resolve: markAsked } = Promise.withResolvers()
  server[method] = async (requestPath, ...rest) => {
    server[method] = answer
    if (isTaken) {
      await answer(requestPath, ...rest)
    }
    const { signal } = rest.at(-1)
    markAsked()
    await new Promise((resolve) => signal.addEventListener("abort", resolve))
    throw networkError()
  }
  return asked
}

for (const method of ["get", "put"]) {
  test(`a change is on the device while an earlier one waits for an answer (${method})`, async () => {
    const { published, runtime, server, store } = setup()
    await runtime.sync()
    await runtime.enqueueEntryUpdates([1], { status: "read" })
    const asked = holdNext(server, method)
    const replaying = runtime.replay()
    await asked

    assert.equal(await soon(runtime.enqueueEntryUpdates([2], { status: "read" })), true)
    const kept = await store.getAll("actions")
    assert.deepEqual(
      kept.map(({ entryId }) => entryId),
      [1, 2],
    )
    assert.deepEqual(await replaying, {
      sent: 0,
      conflicts: 0,
      refused: 0,
      stopped: true,
      answered: false,
    })
    assert.equal(published.pending.size, 2)

    assert.deepEqual(await runtime.replay(), { sent: 2, conflicts: 0, refused: 0, answered: true })
    assert.equal(published.pending.size, 0)
  })
}

test("a change goes before a replay that has not asked the server yet", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  server.gets.length = 0
  const replaying = runtime.replay()
  const saving = runtime.enqueueEntryUpdates([2], { status: "read" })
  assert.deepEqual(await replaying, {
    sent: 0,
    conflicts: 0,
    refused: 0,
    stopped: true,
    answered: false,
  })
  assert.equal(await saving, true)
  assert.deepEqual(server.gets, [])
  assert.deepEqual(await runtime.replay(), { sent: 2, conflicts: 0, refused: 0, answered: true })
})

test("a change taken without an answer is undone when the reader goes back", async () => {
  const { published, runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  const asked = holdNext(server, "put", { isTaken: true })
  const replaying = runtime.replay()
  await asked
  assert.equal(server.entries.get(1).status, "read")

  await runtime.enqueueEntryUpdates([1], { status: "unread" })
  await replaying
  assert.equal(published.pending.size, 1)
  const { unreads } = await runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(unreads, { 1: 3 })
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.equal(server.entries.get(1).status, "unread")
})

// What the copy says of a story, and how many it counts as unread.
const readCopy = async (runtime, id = 1) => {
  const { starred, status } = await runtime.readEntry(id)
  const { unreads } = await runtime.readSnapshot("/v1/feeds/counters")
  return { starred, status, unread: unreads[1] }
}

test("a change that waited while it was sent is counted once when the server takes it", async () => {
  const { published, runtime } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" }, { mayBeTaken: true })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })
  await runtime.keepTakenChange([1], { status: "read" })
  assert.equal(published.pending.size, 0)
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })

  // An older value that still waited goes with it.
  await runtime.enqueueEntryUpdates([2], { status: "read" })
  await runtime.keepTakenChange([2], { status: "unread" })
  assert.equal(published.pending.size, 0)
  assert.deepEqual(await readCopy(runtime, 2), { starred: false, status: "unread", unread: 2 })
})

test("a change the server refused leaves the copy as it was", async () => {
  const { published, runtime } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" }, { mayBeTaken: true })
  await runtime.discardChanges([1], { status: "read" })
  await runtime.enqueueEntryUpdates([1], { starred: true }, { mayBeTaken: true })
  await runtime.discardChanges([1], { starred: true })
  assert.equal(published.pending.size, 0)
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "unread", unread: 3 })

  await runtime.keepTakenChange([1], { status: "read" })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })
})

test("a story read, unread and read again on a weak signal is counted once", async () => {
  const { runtime } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  // Sent, and left without an answer; then the last one is answered.
  await runtime.enqueueEntryUpdates([1], { status: "unread" }, { mayBeTaken: true })
  await runtime.enqueueEntryUpdates([1], { status: "unread" }, { mayBeTaken: true })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "unread", unread: 3 })
  await runtime.keepTakenChange([1], { status: "read" })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })
})

test("changes sent from the device stay counted without a sync after them", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1, 2], { status: "read" })
  await server.put("/v1/entries", { entry_ids: [2], status: "read" })
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 1 })
  await runtime.keepTakenChange([1], { status: "unread" })
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "unread", unread: 2 })
})

// A widget or a notification of the phone keeps its own choices until the phone can send them. A
// newer one of the reader takes the place of an older one there.
const createPhone = (server) => {
  const waiting = new Map()
  return {
    choose: (id, updates) => waiting.set(id, updates),
    overrule: (id, updates) => waiting.has(id) && waiting.set(id, updates),
    send: async () => {
      for (const [id, updates] of waiting) {
        await server.put("/v1/entries", { entry_ids: [id], ...updates })
      }
      waiting.clear()
    },
  }
}

const syncWithWaitingRead = async () => {
  const waiting = []
  const { runtime, server } = setup({
    getWaitingChanges: async () => {
      assert.equal(server.gets.length, 0)
      return waiting
    },
  })
  await runtime.sync()
  const phone = createPhone(server)
  phone.choose(1, { status: "read" })
  await runtime.keepOutsideChange([1], { status: "read" })
  server.gets.length = 0
  waiting.push({ id: 1, read: true })
  await runtime.sync()
  return { runtime, server, phone }
}

test("a sync keeps the read that still waits on the phone", async () => {
  const { runtime } = await syncWithWaitingRead()
  const entry = await runtime.readEntry(1)
  assert.equal(entry.status, "read")
  assert.equal(entry.changed_here, true)
  const counters = await runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 2 })
})

test("a sync keeps false choices and leaves fields the phone did not change alone", async () => {
  const { runtime } = setup({
    entries: [makeEntry(1, { status: "read", starred: true }), makeEntry(2, { starred: true })],
    getWaitingChanges: async () => [
      { id: 1, read: false },
      { id: 2, starred: false },
    ],
  })
  await runtime.sync()
  const first = await runtime.readEntry(1)
  assert.equal(first.status, "unread")
  assert.equal(first.starred, true)
  const second = await runtime.readEntry(2)
  assert.equal(second.starred, false)
  const counters = await runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 2 })
})

test("a story in both lists is counted once when a waiting change marks it read", async () => {
  const { runtime } = setup({
    entries: [makeEntry(1, { starred: true }), makeEntry(2)],
    getWaitingChanges: async () => [{ id: 1, read: true }],
  })
  await runtime.sync()
  assert.deepEqual(await readCopy(runtime), { starred: true, status: "read", unread: 1 })
})

test("a star after a sync survives the phone sending its waiting read", async () => {
  const { runtime, server, phone } = await syncWithWaitingRead()
  await runtime.enqueueEntryUpdates([1], { starred: true })
  const before = server.entries.get(1).changed_at
  await phone.send()
  assert.notEqual(server.entries.get(1).changed_at, before)
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.deepEqual(server.puts.at(-1), { entry_ids: [1], starred: true })
})

for (const first of ["phone", "reader"]) {
  const sendAll = async (phone, runtime) => {
    const senders = [phone.send, runtime.replay]
    for (const send of first === "phone" ? senders : senders.toReversed()) {
      await send()
    }
  }

  test(`read in a widget, then unread in the app, it is unread (${first} first)`, async () => {
    const { published, runtime, server } = setup()
    await runtime.sync()
    const phone = createPhone(server)
    phone.choose(1, { status: "read" })
    await runtime.keepOutsideChange([1], { status: "read" })
    // The phone sends it: nothing waits here, and the copy shows it.
    assert.equal(published.pending.size, 0)
    assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })

    phone.overrule(1, { status: "unread" })
    await runtime.enqueueEntryUpdates([1], { status: "unread" })
    await sendAll(phone, runtime)
    assert.equal(server.entries.get(1).status, "unread")
    assert.deepEqual(await readCopy(runtime), { starred: false, status: "unread", unread: 3 })
  })

  test(`unsaved in the app, then saved in a widget, it is saved (${first} first)`, async () => {
    const { published, runtime, server } = setup({ entries: [makeEntry(1, { starred: true })] })
    await runtime.sync()
    const phone = createPhone(server)
    await runtime.enqueueEntryUpdates([1], { status: "read" })
    await runtime.enqueueEntryUpdates([1], { starred: false })
    phone.choose(1, { starred: true })
    await runtime.keepOutsideChange([1], { starred: true })
    // Only the saved state is replaced.
    assert.deepEqual([...published.pending], [[1, { status: "read" }]])

    await sendAll(phone, runtime)
    assert.equal(server.entries.get(1).starred, true)
    assert.equal(server.entries.get(1).status, "read")
    assert.deepEqual(await readCopy(runtime), { starred: true, status: "read", unread: 0 })
  })
}

test("a change that the phone sent by itself can still be undone in the app", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  const phone = createPhone(server)
  phone.choose(1, { status: "read" })
  await runtime.keepOutsideChange([1], { status: "read" })
  phone.overrule(1, { status: "unread" })
  await runtime.enqueueEntryUpdates([1], { status: "unread" })
  await runtime.enqueueEntryUpdates([1], { status: "unread" }, { mayBeTaken: true })
  await phone.send()

  await runtime.enqueueEntryUpdates([1], { status: "read" })
  await runtime.replay()
  assert.equal(server.entries.get(1).status, "read")
  assert.deepEqual(await readCopy(runtime), { starred: false, status: "read", unread: 2 })
})

test("a choice made in a widget follows an older one that is on its way to the server", async () => {
  const { published, runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1, 2], { status: "read" })
  const asked = holdNext(server, "put", { isTaken: true })
  const replaying = runtime.replay()
  await asked

  // It does not wait for that answer, and what may have been taken is sent again as it is now.
  await soon(runtime.keepOutsideChange([1, 3], { status: "unread" }))
  assert.deepEqual(await replaying, {
    sent: 0,
    conflicts: 0,
    refused: 0,
    stopped: true,
    answered: false,
  })
  assert.deepEqual(
    [...published.pending],
    [
      [1, { status: "unread" }],
      [2, { status: "read" }],
    ],
  )
  // The server has the second one already.
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 0, refused: 0, answered: true })
  assert.equal(server.entries.get(1).status, "unread")
  assert.equal(server.entries.get(2).status, "read")
})

test("an answer in one tab leaves a later change of another tab waiting", async () => {
  const first = setup()
  await first.runtime.sync()
  const second = setup({ server: first.server, store: first.store })
  await first.runtime.enqueueEntryUpdates([1, 2], { status: "read" }, { mayBeTaken: true })
  await second.runtime.enqueueEntryUpdates([1], { status: "unread" })
  await first.server.put("/v1/entries", { entry_ids: [1, 2], status: "read" })
  await first.runtime.keepTakenChange([1, 2], { status: "read" })
  assert.deepEqual([...first.published.pending], [[1, { status: "unread" }]])

  assert.deepEqual(await second.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.equal(first.server.entries.get(1).status, "unread")
  assert.equal(first.server.entries.get(2).status, "read")

  // What this tab did not know of was there before its change, which replaces it.
  await second.runtime.enqueueEntryUpdates([3], { status: "read" })
  await first.server.put("/v1/entries", { entry_ids: [3], status: "unread" })
  await first.runtime.keepTakenChange([3], { status: "unread" })
  assert.deepEqual(await second.runtime.replay(), {
    sent: 0,
    conflicts: 0,
    refused: 0,
    answered: false,
  })
  assert.equal(first.server.entries.get(3).status, "unread")
})

// The same with the tabs telling each other of each write: knowing of the later change before the
// answer comes does not make it this tab's own.
test("an answer leaves a later change waiting that the other tab told of", async () => {
  const [firstChannel, secondChannel] = copyChannels()
  const first = setup({ changeChannel: firstChannel })
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store, changeChannel: secondChannel })
  await first.runtime.enqueueEntryUpdates([1], { status: "read" }, { mayBeTaken: true })
  await second.runtime.enqueueEntryUpdates([1], { status: "unread" })
  const shown = await first.runtime.readEntry(1)
  assert.equal(shown.status, "unread")

  await server.put("/v1/entries", { entry_ids: [1], status: "read" })
  await first.runtime.keepTakenChange([1], { status: "read" })
  assert.deepEqual([...first.published.pending], [[1, { status: "unread" }]])
  await second.runtime.replay()
  assert.equal(server.entries.get(1).status, "unread")
})

test("a change another tab makes while the same one is sent waits for its turn", async () => {
  const first = setup()
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store })
  await first.runtime.enqueueEntryUpdates([1], { status: "read" })
  const { put } = server
  server.put = async (...request) => {
    server.put = put
    await put(...request)
    await second.runtime.enqueueEntryUpdates([1], { status: "unread" })
  }
  await first.runtime.replay()
  assert.deepEqual([...first.published.pending], [[1, { status: "unread" }]])
  assert.equal(server.entries.get(1).status, "read")

  await first.runtime.replay()
  assert.equal(server.entries.get(1).status, "unread")
  const counters = await first.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 3 })
})

test("lists asked for before another tab's change do not replace it in the copy", async () => {
  const first = setup()
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store })
  const { get } = server
  server.get = async (...request) => {
    const answer = await get(...request)
    server.get = get
    await second.runtime.enqueueEntryUpdates([1], { status: "read" })
    return answer
  }
  assert.deepEqual(await first.runtime.sync(), { status: "skipped" })
  const entry = await second.runtime.readEntry(1)
  assert.equal(entry.status, "read")
  await first.runtime.sync()
  assert.equal(server.entries.get(1).status, "read")
})

// Runs `act` while the server answers the next request that `matches`.
const during = (server, method, matches, act) => {
  const original = server[method]
  server[method] = async (...request) => {
    if (!matches(...request)) {
      return original(...request)
    }
    server[method] = original
    const answer = await original(...request)
    await act()
    return answer
  }
}
const asksWhatChanged = (requestPath) => requestPath.includes("changed_after")

test("what another tab takes back before it is sent is not sent", async () => {
  const first = setup()
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store })
  await first.runtime.enqueueEntryUpdates([1, 2], { status: "read" })
  during(server, "get", asksWhatChanged, () =>
    second.runtime.enqueueEntryUpdates([1], { status: "unread" }),
  )
  const result = await first.runtime.replay()
  assert.equal(result.sent, 1)
  assert.deepEqual(server.puts, [{ entry_ids: [2], status: "read" }])
  assert.equal(first.published.pending.size, 0)

  // The same once the copy is gone: another tab signed out.
  await first.runtime.enqueueEntryUpdates([3], { status: "read" })
  during(server, "get", asksWhatChanged, () => second.runtime.clear())
  await first.runtime.replay()
  assert.equal(server.puts.length, 1)
})

test("a newer choice made elsewhere does not undo what another tab has just changed", async () => {
  const first = setup()
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store })
  await first.runtime.enqueueEntryUpdates([1], { status: "read" })
  server.entries.set(1, { ...server.entries.get(1), changed_at: minute(300) })
  during(server, "get", asksWhatChanged, () =>
    second.runtime.enqueueEntryUpdates([1], { starred: true }),
  )
  const result = await first.runtime.replay()
  assert.equal(result.conflicts, 0)
  const entry = await second.runtime.readEntry(1)
  assert.deepEqual([entry.status, entry.starred], ["read", true])
})

test("a sync under way does not bring back a copy that another tab removed", async () => {
  const first = setup()
  await first.runtime.sync()
  const { server, store } = first
  const second = setup({ server, store })
  during(
    server,
    "get",
    (requestPath) => requestPath.startsWith("/v1/entries?"),
    () => second.runtime.clear(),
  )
  assert.deepEqual(await first.runtime.sync(), { status: "skipped" })
  assert.deepEqual(await store.getAll("entries"), [])
  assert.equal(await store.get("meta", "account"), undefined)
})

test("after a sync, what another device changes since wins again", async () => {
  const app = setup()
  await app.runtime.sync()
  await changeOnline(app, [1], { starred: true })
  await app.runtime.sync()
  await app.runtime.enqueueEntryUpdates([1], { status: "read" })
  // The other device had read it and kept it unread.
  app.server.entries.set(1, { ...app.server.entries.get(1), changed_at: minute(300) })

  assert.deepEqual(await app.runtime.replay(), {
    sent: 0,
    conflicts: 1,
    refused: 0,
    answered: true,
  })
})

test("the copy shows what was done with the server there, counters included", async () => {
  const app = setup()
  await app.runtime.sync()
  await changeOnline(app, [1, 2, 99], { status: "read" })
  // Said twice, counted once.
  await changeOnline(app, [1], { status: "read" })

  const { entries } = await app.runtime.readEntryList("/v1/entries?status=unread")
  assert.deepEqual(
    entries.map(({ id }) => id),
    [3],
  )
  const counters = await app.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 1 })
  await changeOnline(app, [2], { status: "unread" })
  const later = await app.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(later.unreads, { 1: 2 })
})

test("lists asked for before a change was taken do not undo it in the copy", async () => {
  const app = setup()
  const { get } = app.server
  const { promise: held, resolve: release } = Promise.withResolvers()
  app.server.get = async (requestPath, options) => {
    const answer = await get(requestPath, options)
    await held
    return answer
  }
  const syncing = app.runtime.sync()
  await new Promise((resolve) => setTimeout(resolve, 5))
  await changeOnline(app, [1], { status: "read" })
  release()
  const synced = await syncing
  assert.equal(synced.status, "synced")
  const kept = await app.runtime.readEntry(1)
  assert.equal(kept.status, "read")
  const counters = await app.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 2 })

  app.server.get = get
  await app.runtime.enqueueEntryUpdates([1], { starred: true })
  assert.deepEqual(await app.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
})

test("a change that was never sent does not count as the app's own", async () => {
  const { runtime, server } = setup()
  await runtime.sync()
  await runtime.enqueueEntryUpdates([1], { status: "read" })
  await runtime.enqueueEntryUpdates([2], { starred: true })
  const { put } = server
  // The first request is refused for now, so the second is never made.
  server.put = async () => {
    throw Object.assign(new Error("Request failed"), { status: 429 })
  }
  const stopped = await runtime.replay()
  assert.equal(stopped.stopped, true)

  // Another device read the second story, and did not save it.
  server.put = put
  server.entries.set(2, { ...server.entries.get(2), status: "read", changed_at: minute(300) })
  assert.deepEqual(await runtime.replay(), { sent: 1, conflicts: 1, refused: 0, answered: true })
  assert.deepEqual(server.puts, [{ entry_ids: [1], status: "read" }])
})

test("a story read here before it joins the copy joins it as read, a failed sync later too", async () => {
  let kept = null
  const arrived = makeEntry(9)
  const app = setup({ takeArrivals: async () => kept })
  await app.runtime.sync()
  app.server.entries.set(9, arrived)
  await changeOnline(app, [9], { status: "read" })
  const { get } = app.server
  app.server.get = async () => {
    throw networkError()
  }
  await assert.rejects(app.runtime.sync())
  app.server.get = get
  kept = { receivedAt: 2000, response: { total: 1, entries: [arrived] } }

  const entry = await app.runtime.readEntry(9)
  assert.equal(entry.status, "read")
  const counters = await app.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 3 })
  kept = null
  await app.runtime.enqueueEntryUpdates([9], { starred: true })
  assert.deepEqual(await app.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
})

test("what another tab does while changes are being sent stays in the copy", async () => {
  const store = createMemoryStore()
  const first = setup({ store })
  await first.runtime.sync()
  await first.runtime.enqueueEntryUpdates([1], { status: "read" })
  await first.runtime.enqueueEntryUpdates([1], { starred: true })
  const second = setup({ server: first.server, store })
  const { put } = first.server
  first.server.put = async (requestPath, body) => {
    await put(requestPath, body)
    if (body.status === "read") {
      await put(requestPath, { entry_ids: [1], status: "unread" })
      await second.runtime.keepTakenChange([1], { status: "unread" })
    }
  }
  await first.runtime.replay()
  const entry = await first.runtime.readEntry(1)
  assert.equal(entry.status, "unread")
  assert.equal(first.server.entries.get(1).status, "unread")
})

test("what one tab does with the server there counts for the other tab", async () => {
  const store = createMemoryStore()
  const first = setup({ store })
  await first.runtime.sync()
  await first.runtime.readEntry(1)
  const second = setup({ server: first.server, store })
  await changeOnline(second, [1], { status: "read" })

  await first.runtime.enqueueEntryUpdates([1], { starred: true })
  assert.deepEqual(await first.runtime.replay(), {
    sent: 1,
    conflicts: 0,
    refused: 0,
    answered: true,
  })
  assert.equal(first.server.entries.get(1).starred, true)
})

test("counters answered before a story was read here are asked for again", async () => {
  const app = setup({
    recentSnapshot: (path) =>
      path === "/v1/feeds/counters" ? { reads: {}, unreads: { 1: 3 } } : undefined,
  })
  await app.runtime.sync()
  assert.equal(app.server.gets.includes("/v1/feeds/counters"), false)
  await changeOnline(app, [1], { status: "read" })
  await app.runtime.sync()
  // A third sync does not go back to that answer either.
  await app.runtime.sync()
  const counters = await app.runtime.readSnapshot("/v1/feeds/counters")
  assert.deepEqual(counters.unreads, { 1: 2 })
})
