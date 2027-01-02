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

/** A fake phone that keeps the queue the way the contract says (docs/native-bridge.md). */
const makePhone = () => {
  const listeners = new Map()
  const phone = {
    events: [],
    state: { ...IDLE },
    queue: [],
    run: 1,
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
    /** The last story ends, or is taken out: nothing queued, the same number. */
    finish() {
      phone.queue = []
      Object.assign(phone.state, { ...IDLE })
      phone.emit()
    },
    /** Another reading takes the player: the Essentials, the open article, a widget. */
    replace(items) {
      phone.run += 1
      phone.queue = items
      Object.assign(phone.state, { ...IDLE, status: "playing", entryId: items[0].entryId })
      phone.emit()
    },
    speechAdd: async ({ items, run }) => {
      let added = 0
      if (run !== undefined && run !== phone.run) {
        phone.events.push(`refused:${items.map((item) => item.entryId).join(",")}`)
        return { added, queue: phone.queue.length, run: phone.run }
      }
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
      return { added, queue: phone.queue.length, run: phone.run }
    },
    speechRemove: async ({ entryId }) => {
      const position = phone.queue.findIndex((row) => row.entryId === entryId)
      if (position === -1) {
        return { removed: false }
      }
      const wasLast = position === phone.queue.length - 1
      phone.queue.splice(position, 1)
      phone.events.push(`remove:${entryId}`)
      if (position === phone.state.itemIndex && wasLast) {
        phone.finish()
        return { removed: true }
      }
      if (position < phone.state.itemIndex) {
        phone.state.itemIndex -= 1
      } else if (position === phone.state.itemIndex) {
        phone.state.chunk = 0
      }
      phone.state.entryId = phone.queue[phone.state.itemIndex].entryId
      phone.state.itemCount = phone.queue.length
      phone.emit()
      return { removed: true }
    },
    speechQueue: async () => ({
      queue: phone.queue.map(({ entryId: id, title, source }) => ({ entryId: id, title, source })),
      run: phone.run,
    }),
    speechState: async () => {
      phone.events.push("state")
      return { ...phone.state }
    },
    speechStop: async () => {
      phone.events.push("stop")
      phone.run += 1
      phone.finish()
    },
  }
  return phone
}

// One phone for the whole file: the module is connected to it when it loads. Its number goes on
// counting, as on a phone that is not restarted.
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

beforeEach(async () => {
  // What the scenario before left on its way is meant for a queue that is over.
  await phone.speechStop()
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

/** Queues and waits for the end, as no screen does. */
const queueAll = async (entries) => {
  const { accepted, done } = await mod.queueStories(entries)
  return { accepted, ...(await done) }
}

/** The ids handed to the phone and taken by it. */
const addCalls = () => phone.events.filter((event) => event.startsWith("add:"))

/** Every story's full text has to be fetched, which takes a little. */
const slowTexts = (milliseconds = 10) => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async (id) => {
    globalThis.__fetches.push(id)
    await new Promise((resolve) => setTimeout(resolve, milliseconds))
    return { content: `<p>Fetched ${id}</p>` }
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
  assert.deepEqual(await queueAll([entry(1), entry(2), entry(3)]), {
    accepted: 3,
    added: 3,
    cut: false,
  })
  assert.deepEqual(addCalls(), ["add:1", "add:2", "add:3"])
  assert.deepEqual(
    globalThis.__items.map(({ id }) => id),
    [1, 2, 3],
  )
  // It began to read: the bar is the answer, no message.
  assert.deepEqual(globalThis.__messages, [])
  assert.equal(globalThis.__speechAtom.get().status, "playing")
})

test("one preparation at a time: the next story is prepared only after the previous was added", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  await queueAll([entry(1), entry(2), entry(3)])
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

test("when something is queued already, the answer is a passing message, at once", async () => {
  await queueAll([entry(9)])
  slowTexts(50)
  const { accepted, done } = await mod.queueStories([entry(1), entry(2)])
  // Before any of them is ready: the tap is answered, and the selection may close.
  assert.equal(accepted, 2)
  assert.deepEqual(globalThis.__messages, ['listen.added:{"smart_count":2}'])
  assert.deepEqual(addCalls(), ["add:9"])
  await done
  assert.deepEqual(addCalls(), ["add:9", "add:1", "add:2"])
  assert.equal(globalThis.__messages.length, 1)
})

test("a first story that takes long to prepare does not leave the tap without an answer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  let deliver
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = () =>
    new Promise((resolve) => {
      deliver = () => resolve({ content: "<p>Fetched</p>" })
    })
  const { done } = await mod.queueStories([entry(1)])
  t.mock.timers.tick(999)
  assert.deepEqual(globalThis.__messages, [])
  t.mock.timers.tick(1)
  assert.deepEqual(globalThis.__messages, ['listen.added:{"smart_count":1}'])
  deliver()
  await done
  assert.equal(globalThis.__messages.length, 1)
})

test("the stored text is read when the fetch of the full text fails", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  globalThis.__getOriginalContent = async () => {
    throw new Error("no answer")
  }
  await queueAll([entry(7)])
  assert.equal(globalThis.__items[0].id, 7)
  assert.ok(globalThis.__items[0].content.includes("Stored text"))
})

test("the stored text is used as it is when the source does not always get the full text", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: false }]])
  await queueAll([entry(1)])
  assert.deepEqual(globalThis.__fetches, [])
  assert.ok(globalThis.__items[0].content.includes("Stored text"))
})

test("a stored text of 120 words or more is read as it is even when the source always gets the full text", async () => {
  globalThis.__feeds = new Map([["1", { id: 1, crawler: true }]])
  const long = `<p>${Array.from({ length: 130 }, (_, index) => `word${index}`).join(" ")}</p>`
  await queueAll([entry(1, { content: long })])
  assert.deepEqual(globalThis.__fetches, [])
  assert.ok(globalThis.__items[0].content.includes("word129"))
  // Just below the guess: the full text is fetched.
  const short = `<p>${Array.from({ length: 119 }, (_, index) => `word${index}`).join(" ")}</p>`
  await queueAll([entry(2, { content: short })])
  assert.deepEqual(globalThis.__fetches, [2])
})

test("the limit of 30 counts what is in the queue and on its way to it", async () => {
  slowTexts(1)
  const first = await mod.queueStories(Array.from({ length: 25 }, (_, index) => entry(index + 1)))
  // The second tap comes while the first is still being prepared: 1 and 2 are known already, and
  // of the other ten only five fit.
  const second = await mod.queueStories([
    entry(1),
    entry(2),
    ...Array.from({ length: 10 }, (_, index) => entry(100 + index)),
  ])
  assert.equal(second.accepted, 5)
  assert.deepEqual(globalThis.__messages, ['listen.added_queue_full:{"smart_count":5}'])
  // And now nothing more does.
  const third = await mod.queueStories([entry(200)])
  assert.equal(third.accepted, 0)
  assert.equal(globalThis.__messages.at(-1), 'listen.queue_full:{"smart_count":30}')
  await Promise.all([first.done, second.done])
  assert.equal(phone.queue.length, 30)
  // Only the stories that fit were prepared.
  assert.equal(globalThis.__fetches.length, 30)
  assert.deepEqual(globalThis.__fetches.slice(25), [100, 101, 102, 103, 104])
})

test("a second tap on a story still being prepared says that it is in the queue", async () => {
  slowTexts()
  const first = await mod.queueStories([entry(1)])
  const second = await mod.queueStories([entry(1)])
  assert.equal(second.accepted, 0)
  assert.deepEqual(globalThis.__messages, ["listen.already_queued:{}"])
  await first.done
  // In the queue too; and it is prepared once.
  await queueAll([entry(1)])
  assert.deepEqual(globalThis.__messages, ["listen.already_queued:{}", "listen.already_queued:{}"])
  assert.deepEqual(globalThis.__fetches, [1])
  assert.deepEqual(addCalls(), ["add:1"])
})

test("a stop while the stories are being prepared is not undone", async () => {
  slowTexts()
  const { done } = await mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  await phone.speechStop()
  assert.deepEqual(await done, { added: 1, cut: true })
  assert.deepEqual(addCalls(), ["add:1"])
  assert.equal(phone.state.status, "idle")
  assert.ok(!globalThis.__fetches.includes(3))
  assert.deepEqual(globalThis.__messages, [])
})

test("a stop before the first story is ready starts nothing and says nothing", async () => {
  slowTexts()
  const { done } = await mod.queueStories([entry(1), entry(2)])
  await phone.speechStop()
  assert.deepEqual(await done, { added: 0, cut: true })
  assert.deepEqual(addCalls(), [])
  assert.deepEqual(globalThis.__messages, [])
  // A new tap is for the queue of now, and does not wait for the old one.
  await queueAll([entry(1)])
  assert.deepEqual(addCalls(), ["add:1"])
})

test("a queue that another reading replaced does not get the rest of the list", async () => {
  slowTexts()
  const { done } = await mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  phone.replace([{ entryId: 90, title: "Essential", source: "Feed", chunks: [{ text: "x" }] }])
  assert.deepEqual(await done, { added: 1, cut: true })
  assert.deepEqual(
    phone.queue.map(({ entryId }) => entryId),
    [90],
  )
})

test("a story that ends before the next is ready does not drop the rest of the list", async () => {
  slowTexts()
  const { done } = await mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  phone.finish()
  assert.deepEqual(await done, { added: 3, cut: false })
  assert.deepEqual(
    phone.queue.map(({ entryId }) => entryId),
    [2, 3],
  )
  assert.equal(phone.state.status, "playing")
})

test("nothing of an account goes into the queue after its sign-out", async () => {
  slowTexts()
  const { done } = await mod.queueStories([entry(1), entry(2), entry(3)])
  await until(() => phone.events.includes("add:1"))
  globalThis.__sessionRevision += 1 // sign-out, before the phone heard of it
  assert.deepEqual(await done, { added: 1, cut: true })
  assert.deepEqual(addCalls(), ["add:1"])
  // The next account's stories have their own way, also on the same queue of the phone.
  const next = await queueAll([entry(4)])
  assert.equal(next.added, 1)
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

test("no tap without an answer: nothing could be read aloud", async () => {
  const previous = globalThis.__toSpeechItem
  globalThis.__toSpeechItem = () => ({ entryId: 0, title: "", source: "", lang: "", chunks: [] })
  const result = await queueAll([entry(1), entry(2)])
  globalThis.__toSpeechItem = previous
  assert.equal(result.added, 0)
  assert.deepEqual(globalThis.__messages, ["listen.nothing_readable:{}"])
})

test("a phone that does not let the reading start is asked once, and the reader is told", async () => {
  const realAdd = phone.speechAdd
  phone.speechAdd = async ({ items, run }) => {
    phone.events.push(`add:${items.map((item) => item.entryId).join(",")}`)
    return { added: 0, queue: 0, run }
  }
  const result = await queueAll([entry(1), entry(2), entry(3)])
  phone.speechAdd = realAdd
  assert.deepEqual(result, { accepted: 3, added: 0, cut: false })
  // One add, not one per story.
  assert.deepEqual(addCalls(), ["add:1"])
  assert.deepEqual(globalThis.__messages, ["listen.nothing_readable:{}"])
  // The next tap asks again.
  const next = await queueAll([entry(1)])
  assert.equal(next.added, 1)
})

test("removeFromListenQueue takes the story out and asks the player's state once", async () => {
  await queueAll([entry(1), entry(2)])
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
  assert.equal(result.accepted, 0)
  assert.deepEqual(phone.events, [])
  connectBridge(phone)
  assert.equal(mod.canListenQueue(), true)
})
