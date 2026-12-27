import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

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

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {},
  },
})

const { resetData } = await import(pathToFileURL(path.join(sourceRoot, "store/dataState.js")).href)
const { requestSameStory, sameStoryAnswersOf, sameStoryState } = await import(
  pathToFileURL(path.join(sourceRoot, "store/sameStoryState.js")).href
)

const AUTH = { token: "tok", server: "https://miniflux.example.invalid" }

const deferred = () => {
  let resolveDeferred
  let rejectDeferred
  const promise = new Promise((resolve, reject) => {
    resolveDeferred = resolve
    rejectDeferred = reject
  })
  return { promise, resolve: resolveDeferred, reject: rejectDeferred }
}

const makeOther = (id = 201, title = "Other source headline") => ({
  id,
  feed_id: 2,
  published_at: "2026-12-26T12:00:00.000Z",
  title,
  score: 6,
  cosine: 0.9,
  near: 0,
})

const makeResponse = (stories = {}, pending = [], { available = true, complete = true } = {}) =>
  available
    ? {
        available: true,
        complete,
        pending,
        stories: new Map(Object.entries(stories).map(([id, value]) => [Number(id), value])),
      }
    : { available: false, reasonCode: "INDEX_OFF" }

beforeEach(() => {
  resetData()
})

test("fresh answers wait 10 min; pending, available:false and failures retry after 60 s", async () => {
  let clock = 1_000_000
  const asked = []
  let nextResult = makeResponse({ 1: { title: "S1", near: 0, others: [makeOther(201)] } }, [2])
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => true,
    now: () => clock,
    getSameStory: async (ids) => {
      asked.push(ids)
      return nextResult
    },
  }

  await requestSameStory([1, 2, 3], opts)
  assert.deepEqual(asked, [[1, 2, 3]])
  assert.equal(sameStoryState.get().get(1).others.length, 1)

  // At +59 s: nothing is asked again (1 & 3 fresh 10 min; 2 pending for 60 s).
  clock += 59_000
  await requestSameStory([1, 2, 3], opts)
  assert.equal(asked.length, 1)

  // At +60 s: only pending id 2 is asked again; 1 & 3 stay fresh for 10 min.
  clock += 1000
  nextResult = makeResponse({}, [], { available: false })
  await requestSameStory([1, 2, 3], opts)
  assert.deepEqual(asked[1], [2])

  // available: false -> id 2 may be asked again after 60 s.
  clock += 59_000
  await requestSameStory([1, 2, 3], opts)
  assert.equal(asked.length, 2)

  // Failure -> 60 s retry window.
  clock += 1000
  let shouldFail = true
  const opts2 = {
    ...opts,
    getSameStory: async (ids) => {
      asked.push(ids)
      if (shouldFail) {
        throw new Error("timeout")
      }
      return makeResponse({ 10: { title: "S10", near: 0, others: [makeOther(301)] } })
    },
  }
  await requestSameStory([10], opts2)
  assert.deepEqual(asked.at(-1), [10])
  const countBefore = asked.length
  clock += 59_000
  await requestSameStory([10], opts2)
  assert.equal(asked.length, countBefore)
  clock += 1000
  shouldFail = false
  await requestSameStory([10], opts2)
  assert.equal(asked.length, countBefore + 1)

  // After 10 minutes (600 s), non-pending ids (1 & 3) become stale and are asked again.
  clock += 600_000
  nextResult = makeResponse({ 1: { title: "S1", near: 0, others: [makeOther(201)] } })
  await requestSameStory([1, 3], opts)
  assert.deepEqual(asked.at(-1), [1, 3])
})

test("a story nobody could answer for is asked again later, unless there is no index to answer", async () => {
  let clock = 5_000_000
  const asked = []
  let answer = null
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => true,
    now: () => clock,
    getSameStory: async (ids) => {
      asked.push(ids)
      if (!answer) {
        throw new Error("timeout")
      }
      return answer
    },
  }
  const unaskedOf = async (ids, changes) => {
    clock += 60_000
    const { unasked } = await sameStoryAnswersOf(ids, { ...opts, ...changes })
    return unasked
  }

  answer = makeResponse({ 1: { title: "S1", near: 0, others: [] } }, [2])
  assert.deepEqual(await unaskedOf([1, 2]), [2])
  answer = null
  assert.deepEqual(await unaskedOf([1, 2]), [1, 2])
  answer = { available: false, reasonCode: "INDEX_STARTING" }
  assert.deepEqual(await unaskedOf([1, 2]), [1, 2])
  assert.deepEqual(await unaskedOf([1, 2], { isOnline: () => false }), [1, 2])

  for (const reasonCode of ["INDEX_OFF", "OTHER_ACCOUNT"]) {
    answer = { available: false, reasonCode }
    assert.deepEqual(await unaskedOf([1, 2]), [])
  }
  const before = asked.length
  assert.deepEqual(await unaskedOf([1, 2], { endpoint: () => null }), [])
  assert.equal(asked.length, before)
})

test("later failure never clears earlier answer, and equal answer preserves reference", async () => {
  let clock = 1_000_000
  let mode = "ok"
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => true,
    now: () => clock,
    getSameStory: async () => {
      if (mode === "fail") {
        throw new Error("boom")
      }
      if (mode === "off") {
        return makeResponse({}, [], { available: false })
      }
      return makeResponse({
        1: { title: "S1", near: 0, others: [makeOther(201)] },
      })
    },
  }

  await requestSameStory([1], opts)
  const firstMap = sameStoryState.get()
  const firstRecord = firstMap.get(1)
  assert.equal(firstRecord.others.length, 1)

  // After 10 min, failure keeps firstMap and firstRecord intact.
  clock += 600_000
  mode = "fail"
  await requestSameStory([1], opts)
  assert.equal(sameStoryState.get(), firstMap)
  assert.equal(sameStoryState.get().get(1), firstRecord)

  // After 60 s, available:false keeps firstMap intact.
  clock += 60_000
  mode = "off"
  await requestSameStory([1], opts)
  assert.equal(sameStoryState.get(), firstMap)

  // After 60 s, identical new answer keeps exact same Map and record references!
  clock += 60_000
  mode = "ok"
  await requestSameStory([1], opts)
  assert.equal(sameStoryState.get(), firstMap)
  assert.equal(sameStoryState.get().get(1), firstRecord)
})

test("offline does not ask, and one request in flight queues later ids", async () => {
  let online = false
  const gates = []
  const batches = []
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => online,
    getSameStory: async (ids) => {
      batches.push(ids)
      const gate = deferred()
      gates.push(gate)
      return gate.promise
    },
  }

  await requestSameStory([1, 2], opts)
  assert.equal(batches.length, 0)

  online = true
  const p1 = requestSameStory([1, 2], opts)
  const p2 = requestSameStory([3, 4], opts)
  assert.equal(batches.length, 1)
  assert.deepEqual(batches[0], [1, 2])

  gates[0].resolve(makeResponse({ 1: { title: "S1", near: 0, others: [makeOther(201)] } }))
  await p1
  await p2
  assert.equal(batches.length, 2)
  assert.deepEqual(batches[1], [3, 4])
  gates[1].resolve(makeResponse({ 3: { title: "S3", near: 0, others: [makeOther(202)] } }))
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(sameStoryState.get().get(1).others[0].id, 201)
  assert.equal(sameStoryState.get().get(3).others[0].id, 202)
})

test("session revision change discards in-flight answer and empties store", async () => {
  const gate = deferred()
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => true,
    getSameStory: () => gate.promise,
  }

  const pending = requestSameStory([1], opts)
  resetData()
  assert.equal(sameStoryState.get().size, 0)

  gate.resolve(makeResponse({ 1: { title: "S1", near: 0, others: [makeOther(201)] } }))
  await pending
  assert.equal(sameStoryState.get().size, 0)
})

test("caps cached ids at 2000, evicting oldest", async () => {
  let clock = 1_000_000
  const opts = {
    endpoint: () => "/api/story-candidates/v1/same-story",
    auth: () => AUTH,
    isOnline: () => true,
    now: () => clock,
    getSameStory: async (ids) =>
      makeResponse(
        Object.fromEntries(
          ids.map((id) => [id, { title: `S${id}`, near: 0, others: [makeOther(10_000 + id)] }]),
        ),
      ),
  }

  for (let start = 1; start <= 2000; start += 500) {
    const batch = Array.from({ length: 500 }, (_, i) => start + i)
    await requestSameStory(batch, opts)
    clock += 1
  }
  assert.equal(sameStoryState.get().size, 2000)
  assert.equal(sameStoryState.get().has(1), true)

  await requestSameStory([2001, 2002], opts)
  assert.equal(sameStoryState.get().size, 2000)
  assert.equal(sameStoryState.get().has(1), false)
  assert.equal(sameStoryState.get().has(2), false)
  assert.equal(sameStoryState.get().has(3), true)
  assert.equal(sameStoryState.get().has(2002), true)

  // A list longer than the limit keeps every story it shows, and asks for none of them again.
  const long = Array.from({ length: 2100 }, (_, index) => 3001 + index)
  await requestSameStory(long, opts)
  await new Promise((resolve) => setTimeout(resolve, 20)) // the later batches follow by themselves
  assert.ok(long.every((id) => sameStoryState.get().has(id)))
  assert.equal(await requestSameStory(long, opts), null)
})
