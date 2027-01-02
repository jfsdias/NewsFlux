/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// The stores and APIs the queue module reads are mocked, so the test drives them directly.
const moduleMocks = {
  "@arco-design/web-react":
    "export const Message = { success: (m) => globalThis.__messages.push(m), info: (m) => globalThis.__messages.push(m) }",
  "@/apis":
    "export const getOriginalContent = (...args) => globalThis.__getOriginalContent(...args)",
  "@/hooks/useLanguage":
    "export const polyglotState = { get: () => ({ polyglot: { t: (key, opts) => globalThis.__t(key, opts) } }) }",
  "@/store/contentState":
    "export const displayedEntriesState = { get: () => globalThis.__displayed }",
  "@/store/dataState":
    "export const catalogFeedsByIdState = { get: () => globalThis.__feeds }; export const getDataSessionRevision = () => globalThis.__sessionRevision",
  "@/store/nativeAppState": "export const nativeSpeechState = globalThis.__speechAtom",
  "@/utils/speech-items":
    "export const htmlToText = (html) => globalThis.__htmlToText(html); export const toSpeechItem = (entry) => globalThis.__toSpeechItem(entry)",
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduleMocks[specifier]) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(moduleMocks[specifier])}`,
      }
    }
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, `${specifier.slice(2)}.js`)
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const atom = (initial) => {
  let value = initial
  return {
    get: () => value,
    set: (next) => {
      value = next
    },
  }
}

const entry = (
  id,
  { content = `<p>Stored text of story ${id}.</p>`, feedId = 1, status = "unread" } = {},
) => ({
  id,
  title: `Story ${id}`,
  status,
  content,
  feed: { id: feedId, title: "Feed" },
})

const IDLE = {
  status: "idle",
  entryId: null,
  title: "",
  itemIndex: 0,
  itemCount: 0,
  chunk: 0,
  block: 0,
  blockCount: 0,
  rate: 1,
}

/** A fake phone that keeps the queue the way the contract says. */
const makePhone = () => {
  const listeners = new Map()
  const phone = {
    events: [],
    state: { ...IDLE },
    queue: [],
    emit() {
      for (const listener of listeners.get("speechState") ?? []) {
        listener({ ...phone.state })
      }
    },
    reset() {
      phone.events = []
      phone.state = { ...IDLE }
      phone.queue = []
    },
    addListener: async (event, listener) => {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return { remove: () => set.delete(listener) }
    },
    removeListener: async () => {},
    speechAdd: async ({ items }) => {
      let added = 0
      for (const item of items) {
        if (
          item.chunks.length > 0 &&
          !phone.queue.some((row) => row.entryId === item.entryId) &&
          phone.queue.length < 30
        ) {
          phone.queue.push(item)
          added += 1
        }
      }
      phone.events.push(`add:${items.map((item) => item.entryId).join(",")}`)
      if (phone.state.status === "idle" && phone.queue.length > 0) {
        Object.assign(phone.state, {
          status: "playing",
          entryId: phone.queue[0].entryId,
          title: phone.queue[0].title,
          itemCount: phone.queue.length,
        })
        phone.emit()
      }
      globalThis.__order.push(`addEnd:${items.map((item) => item.entryId).join(",")}`)
      return { added, queue: phone.queue.length }
    },
    speechRemove: async ({ entryId }) => {
      const position = phone.queue.findIndex((row) => row.entryId === entryId)
      if (position === -1) {
        return { removed: false }
      }
      phone.queue.splice(position, 1)
      phone.events.push(`remove:${entryId}`)
      if (position < phone.state.itemIndex) {
        phone.state.itemIndex -= 1
      } else if (position === phone.state.itemIndex) {
        phone.state.chunk = 0
      }
      if (phone.queue.length === 0) {
        Object.assign(phone.state, { ...IDLE })
      } else {
        phone.state.entryId =
          phone.queue[Math.min(phone.state.itemIndex, phone.queue.length - 1)].entryId
        phone.state.itemCount = phone.queue.length
      }
      phone.emit()
      return { removed: true }
    },
    speechQueue: async () => ({
      queue: phone.queue.map(({ entryId: id, title, source }) => ({ entryId: id, title, source })),
    }),
    speechState: async () => {
      phone.events.push("state")
      return { ...phone.state }
    },
    speechStop: async () => {
      phone.events.push("stop")
      phone.queue = []
      Object.assign(phone.state, { ...IDLE })
      phone.emit()
    },
  }
  return phone
}

// One phone for the whole file: the module is connected to it when it loads. The player's state
// event is followed by sync.js in the app; on the web the module asks speechState itself after
// every add and remove, so the tests set the atom where the app's listener would.
const phone = makePhone()

globalThis.__messages = []
globalThis.__t = (key, opts) => `${key}:${JSON.stringify(opts ?? {})}`
globalThis.__sessionRevision = 1
globalThis.__feeds = new Map()
globalThis.__displayed = []
globalThis.__speechAtom = atom({ ...IDLE })
globalThis.__htmlToText = (html) => String(html).replaceAll(/<[^>]*>/gu, " ")
globalThis.__fetches = []
globalThis.__order = []
globalThis.__getOriginalContent = async (id) => {
  globalThis.__fetches.push(id)
  globalThis.__order.push(`fetch:${id}`)
  await Promise.resolve()
  return {
    content: `<p>Fetched full text of story ${id}, with many more words than the teaser had.</p>`,
  }
}
globalThis.__items = []
globalThis.__toSpeechItem = (current) => {
  globalThis.__items.push({ id: current.id, content: current.content })
  globalThis.__order.push(`item:${current.id}`)
  return {
    entryId: Number(current.id),
    title: current.title,
    source: current.feed?.title ?? "",
    image: "",
    lang: "",
    chunks: [{ text: current.content, block: 0 }],
  }
}

const { connectBridge } = await import("./bridge.js")
connectBridge(phone)
const mod = await import("./listen-queue.js")
const { getEntryMutationSessionRevision } = await import("../utils/entry-mutation-state.js") // eslint-disable-line import/no-relative-parent-imports -- the session registry lives one folder up

beforeEach(() => {
  phone.reset()
  globalThis.__messages = []
  globalThis.__sessionRevision = 1
  globalThis.__feeds = new Map()
  globalThis.__displayed = []
  globalThis.__fetches = []
  globalThis.__items = []
  globalThis.__order = []
  globalThis.__getOriginalContent = async (id) => {
    globalThis.__fetches.push(id)
    globalThis.__order.push(`fetch:${id}`)
    await Promise.resolve()
    return {
      content: `<p>Fetched full text of story ${id}, with many more words than the teaser had.</p>`,
    }
  }
  globalThis.__speechAtom.set({ ...IDLE })
  getEntryMutationSessionRevision()
})

const tick = async (times = 10) => {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const until = async (predicate, tries = 200) => {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
  return predicate()
}

test("queues the stories in order, one preparation at a time, and starts reading when idle", async () => {
  const result = await mod.queueStories([entry(1), entry(2), entry(3)])
  assert.deepEqual(result, { added: 3, started: true })
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1", "add:2", "add:3"],
  )
  assert.deepEqual(
    globalThis.__items.map(({ id }) => id),
    [1, 2, 3],
  )
  // It began to read: the bar is the answer, no message.
  assert.deepEqual(globalThis.__messages, [])
  assert.equal(phone.state.status, "playing")
})

test("one preparation at a time: the next story is prepared only after the previous was added", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  await mod.queueStories([entry(1), entry(2), entry(3)])
  // Every fetch and every item build comes after the previous story was handed over: 30 queued
  // stories never cause 30 requests at once.
  assert.deepEqual(globalThis.__order, [
    "fetch:1",
    "item:1",
    "addEnd:1",
    "fetch:2",
    "item:2",
    "addEnd:2",
    "fetch:3",
    "item:3",
    "addEnd:3",
  ])
  assert.ok(globalThis.__items[0].content.includes("Fetched full text"))
})

test("when the player already reads, the answer is a passing message with the count", async () => {
  Object.assign(phone.state, { status: "playing", entryId: 9, itemCount: 1 })
  globalThis.__speechAtom.set({ ...phone.state })
  const result = await mod.queueStories([entry(1), entry(2)])
  assert.deepEqual(result, { added: 2, started: false })
  assert.deepEqual(globalThis.__messages, ['listen.added:{"smart_count":2}'])
})

test("the stored text is read when the fetch of the full text fails", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async () => {
    throw new Error("no answer")
  }
  await mod.queueStories([entry(7)])
  assert.equal(globalThis.__items[0].id, 7)
  assert.ok(globalThis.__items[0].content.includes("Stored text"))
})

test("the stored text is used as it is when the source does not always get the full text", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: false }]])
  await mod.queueStories([entry(1)])
  assert.deepEqual(globalThis.__fetches, [])
  assert.ok(globalThis.__items[0].content.includes("Stored text"))
})

test("at most 30 stories are queued, and the ones already in the queue are skipped", async () => {
  await mod.queueStories([entry(1), entry(2)])
  phone.events.length = 0
  const many = Array.from({ length: 35 }, (_, index) => entry(index + 10))
  const result = await mod.queueStories(many)
  // 1 and 2 were already in the queue; of the 35 offered, 28 more fit under the limit of 30.
  assert.equal(result.added, 28)
  assert.equal(phone.queue.length, 30)
})

test("the run ends when the player is stopped", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async (id) => {
    globalThis.__fetches.push(id)
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { content: `<p>Fetched ${id}</p>` }
  }
  Object.assign(phone.state, { status: "playing", entryId: 9, itemCount: 1 })
  globalThis.__speechAtom.set({ ...phone.state })
  const pending = mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  await phone.speechStop()
  globalThis.__speechAtom.set({ ...phone.state }) // the app's sync.js follows the event
  const result = await pending
  assert.equal(result.added, 1)
  // Nothing was handed over after the stop; a preparation already in flight may have finished.
  assert.ok(!globalThis.__fetches.includes(3))
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1"],
  )
})

test("the run ends when the system closes the player (idle event, no stop call)", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async (id) => {
    globalThis.__fetches.push(id)
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { content: `<p>Fetched ${id}</p>` }
  }
  Object.assign(phone.state, { status: "playing", entryId: 9, itemCount: 1 })
  globalThis.__speechAtom.set({ ...phone.state })
  const pending = mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  // A system control ends the player: the event says idle, no speechStop was called.
  Object.assign(phone.state, { ...IDLE })
  globalThis.__speechAtom.set({ ...phone.state }) // the app's sync.js follows the event
  const result = await pending
  assert.equal(result.added, 1)
  assert.ok(!globalThis.__fetches.includes(3))
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1"],
  )
})

test("the run ends on sign-out and when another account signs in", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async (id) => {
    globalThis.__fetches.push(id)
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { content: `<p>Fetched ${id}</p>` }
  }
  Object.assign(phone.state, { status: "playing", entryId: 9, itemCount: 1 })
  globalThis.__speechAtom.set({ ...phone.state })

  let pending = mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  globalThis.__sessionRevision += 1 // sign-out
  getEntryMutationSessionRevision()
  let result = await pending
  assert.equal(result.added, 1)
  assert.ok(!globalThis.__fetches.includes(3))
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1"],
  )

  globalThis.__fetches.length = 0
  phone.events.length = 0
  Object.assign(phone.state, { status: "playing", entryId: 9, itemCount: 1 })
  globalThis.__speechAtom.set({ ...phone.state })
  pending = mod.queueStories([entry(4), entry(5)])
  await until(() => phone.events.includes("add:4"))
  globalThis.__sessionRevision += 1 // another account
  getEntryMutationSessionRevision()
  result = await pending
  assert.equal(result.added, 1)
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:4"],
  )
})

test("listQueueEntries takes the unread stories on screen, or all of them where none is unread", () => {
  globalThis.__displayed = [entry(1), entry(2, { status: "read" }), entry(3)]
  assert.deepEqual(
    mod.listQueueEntries().map(({ id }) => id),
    [1, 3],
  )
  // Saved or History: none unread on screen, the stories on screen are taken.
  globalThis.__displayed = [entry(4, { status: "read" }), entry(5, { status: "read" })]
  assert.deepEqual(
    mod.listQueueEntries().map(({ id }) => id),
    [4, 5],
  )
  globalThis.__displayed = []
  assert.deepEqual(mod.listQueueEntries(), [])
  assert.equal(mod.hasDisplayedEntries(), false)
  globalThis.__displayed = [entry(6)]
  assert.equal(mod.hasDisplayedEntries(), true)
})

test("the limit counts what is in the queue already: with 25 queued, at most 5 more are prepared", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  await mod.queueStories(Array.from({ length: 25 }, (_, index) => entry(index + 1)))
  assert.equal(phone.queue.length, 25)
  globalThis.__fetches.length = 0
  const result = await mod.queueStories(
    Array.from({ length: 10 }, (_, index) => entry(100 + index)),
  )
  assert.equal(result.added, 5)
  assert.equal(phone.queue.length, 30)
  // Only the 5 that still fit were prepared (their full text fetched), not 10.
  assert.deepEqual(globalThis.__fetches, [100, 101, 102, 103, 104])
})

test("no tap without an answer: everything offered is already in the queue", async () => {
  await mod.queueStories([entry(1), entry(2)])
  globalThis.__messages = []
  const result = await mod.queueStories([entry(1), entry(2)])
  assert.deepEqual(result, { added: 0, started: false })
  assert.deepEqual(globalThis.__messages, ["listen.already_queued:{}"])
})

test("no tap without an answer: the queue is full", async () => {
  phone.queue = Array.from({ length: 30 }, (_, index) => ({
    entryId: index + 1,
    title: `Story ${index + 1}`,
    source: "Feed",
    chunks: [{ text: "text", block: 0 }],
  }))
  const result = await mod.queueStories([entry(99)])
  assert.deepEqual(result, { added: 0, started: false })
  assert.deepEqual(globalThis.__messages, ['listen.queue_full:{"smart_count":30}'])
})

test("no tap without an answer: nothing could be read aloud", async () => {
  const previous = globalThis.__toSpeechItem
  globalThis.__toSpeechItem = () => ({
    entryId: 0,
    title: "",
    source: "",
    image: "",
    lang: "",
    chunks: [],
  })
  const result = await mod.queueStories([entry(1), entry(2)])
  globalThis.__toSpeechItem = previous
  assert.deepEqual(result, { added: 0, started: false })
  assert.deepEqual(globalThis.__messages, ["listen.nothing_readable:{}"])
})

test("a stored text of 120 words or more is read as it is even when the source always gets the full text", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  const long = `<p>${Array.from({ length: 130 }, (_, index) => `word${index}`).join(" ")}</p>`
  await mod.queueStories([entry(1, { content: long })])
  assert.deepEqual(globalThis.__fetches, [])
  assert.ok(globalThis.__items[0].content.includes("word129"))
  // Just below the guess: the full text is fetched.
  const short = `<p>${Array.from({ length: 119 }, (_, index) => `word${index}`).join(" ")}</p>`
  await mod.queueStories([entry(2, { content: short })])
  assert.deepEqual(globalThis.__fetches, [2])
})

test("a phone whose speechState keeps idle while the service starts still gets the whole list", async () => {
  // Android: speechAdd answers at once, the service comes up later; speechState says idle for
  // the first two asks. The run must not end after the first story.
  const realState = phone.speechState
  let asks = 0
  phone.speechState = async () => {
    phone.events.push("state")
    asks += 1
    return asks <= 2 ? { ...IDLE } : { ...phone.state }
  }
  const result = await mod.queueStories([entry(1), entry(2), entry(3), entry(4), entry(5)])
  phone.speechState = realState
  assert.deepEqual(result, { added: 5, started: true })
  assert.equal(phone.queue.length, 5)
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1", "add:2", "add:3", "add:4", "add:5"],
  )
})

test("a phone that refuses the start (queue 0) is asked once", async () => {
  const realAdd = phone.speechAdd
  phone.speechAdd = async ({ items }) => {
    phone.events.push(`add:${items.map((item) => item.entryId).join(",")}`)
    return { added: 0, queue: 0 }
  }
  const result = await mod.queueStories([entry(1), entry(2), entry(3)])
  phone.speechAdd = realAdd
  assert.deepEqual(result, { added: 0, started: false })
  // One add, not one per story.
  assert.deepEqual(
    phone.events.filter((event) => event.startsWith("add:")),
    ["add:1"],
  )
  assert.deepEqual(globalThis.__messages, ["listen.nothing_readable:{}"])
})

test("when the limit cut the choice, the message after adding says the queue is full", async () => {
  // 28 stories in the queue already: 2 places left, 5 offered.
  phone.queue = Array.from({ length: 28 }, (_, index) => ({
    entryId: index + 1,
    title: `Story ${index + 1}`,
    source: "Feed",
    chunks: [{ text: "text", block: 0 }],
  }))
  Object.assign(phone.state, { status: "playing", entryId: 1, itemCount: 28 })
  globalThis.__speechAtom.set({ ...phone.state })
  const result = await mod.queueStories([
    entry(100),
    entry(101),
    entry(102),
    entry(103),
    entry(104),
  ])
  assert.deepEqual(result, { added: 2, started: false })
  assert.deepEqual(globalThis.__messages, ['listen.added_queue_full:{"smart_count":2}'])
})

test("removeFromListenQueue takes the story out and asks the player's state once", async () => {
  await mod.queueStories([entry(1), entry(2)])
  phone.events.length = 0
  const result = await mod.removeFromListenQueue(2)
  assert.deepEqual(result, { removed: true })
  // The remove is answered, then speechState is asked once and its answer kept.
  assert.deepEqual(phone.events, ["remove:2", "state"])
  assert.equal(globalThis.__speechAtom.get().itemCount, 1)
  assert.equal(globalThis.__speechAtom.get().entryId, 1)
})

test("an app that does not know the queue methods queues nothing and shows no menu", async () => {
  connectBridge({ speechStart: async () => {} }) // an app that predates the queue methods
  assert.equal(mod.canListenQueue(), false)
  const result = await mod.queueStories([entry(1)])
  assert.deepEqual(result, { added: 0, started: false })
  assert.deepEqual(phone.events, [])
  connectBridge(phone)
  assert.equal(mod.canListenQueue(), true)
})
