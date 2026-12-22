import assert from "node:assert/strict"
import test from "node:test"

import {
  applyNotificationSaves,
  clearNotificationSaves,
  NOTIFICATION_SAVES_CACHE,
  rememberNotificationLanguage,
  // eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
} from "./notification-saves.js"

// The service worker fragment is a classic script; importing it exposes its handlers.
// eslint-disable-next-line import/extensions, import/no-relative-parent-imports
await import("../../public/push-sw.js")
const { handleNotificationClick, handlePush } = globalThis.NewsFluxPushSW

const ORIGIN = "https://app.example"

const toKey = (request) => new URL(request.url ?? request, ORIGIN).href
const define = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
const fail = () => Promise.reject(new Error("offline"))
const push = (url) => handlePush({ data: { json: () => ({ title: "T", url }) } })

// Just enough of Cache Storage, shared by the worker's side and the app's.
const createCaches = () => {
  const stores = new Map()
  return {
    has: async (name) => stores.has(name),
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) {
        stores.set(name, new Map())
      }
      const store = stores.get(name)
      return {
        put: async (request, response) => void store.set(toKey(request), response),
        match: async (request) => store.get(toKey(request))?.clone(),
        keys: async () => [...store.keys()].map((url) => ({ url })),
        delete: async (request) => store.delete(toKey(request)),
      }
    },
  }
}

const withWorker = async (run) => {
  const names = ["caches", "clients", "location", "registration"]
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  const log = { messages: [], opened: [], shown: [] }
  define("caches", createCaches())
  define("location", { href: `${ORIGIN}/sw.js`, origin: ORIGIN })
  define("clients", {
    // A window opened before the worker took over is only listed with includeUncontrolled.
    matchAll: async ({ includeUncontrolled }) =>
      includeUncontrolled ? [{ postMessage: (message) => log.messages.push(message) }] : [],
    openWindow: async (url) => void log.opened.push(url),
  })
  define("registration", {
    showNotification: async (title, options) => void log.shown.push({ title, options }),
  })
  try {
    await run(log)
  } finally {
    for (const [index, name] of names.entries()) {
      if (previous[index]) {
        Object.defineProperty(globalThis, name, previous[index])
      } else {
        delete globalThis[name]
      }
    }
  }
}

const tapSave = (url) =>
  handleNotificationClick({
    action: "save",
    notification: { close: () => {}, data: { url } },
    waitUntil: (promise) => promise,
  })

test("a tap on Save keeps the story for the app, which saves it once", async () => {
  await withWorker(async (log) => {
    await tapSave("/feed/7/entry/42")
    await tapSave("/feed/7/entry/42")
    await tapSave("/entry/9")
    assert.deepEqual(log.opened, [])
    assert.equal(log.messages.length, 3)

    const saved = []
    const save = async (ids) => void saved.push(ids)
    assert.deepEqual(await applyNotificationSaves({ save }), [42, 9])
    assert.deepEqual(await applyNotificationSaves({ save }), [])
    assert.deepEqual(saved, [[42, 9]])
  })
})

test("a failed save stays for the next time, and signing out forgets it", async () => {
  await withWorker(async () => {
    await tapSave("/entry/42")
    await assert.rejects(applyNotificationSaves({ save: fail }))
    assert.deepEqual(await applyNotificationSaves({ save: async () => {} }), [42])

    await tapSave("/entry/43")
    await clearNotificationSaves()
    assert.equal(await globalThis.caches.has(NOTIFICATION_SAVES_CACHE), false)
    assert.deepEqual(await applyNotificationSaves({ save: fail }), [])
  })
})

test("when the story cannot be kept, Save opens it instead", async () => {
  await withWorker(async (log) => {
    globalThis.caches.open = () => Promise.reject(new Error("no storage"))
    await tapSave("/entry/42")
    assert.deepEqual(log.opened, ["/entry/42"])
  })
})

test("only a notification about one story offers Save, in the interface language", async () => {
  await withWorker(async (log) => {
    await push("/feed/7")
    await push("https://evil.example/entry/1")
    await push("/feed/7/entry/42")
    await rememberNotificationLanguage("pt-BR")
    await push("/feed/7/entry/42")
    assert.deepEqual(
      log.shown.map(({ options }) => options.actions),
      [
        undefined,
        undefined,
        [{ action: "save", title: "Save" }],
        [{ action: "save", title: "Salvar" }],
      ],
    )
  })
})

test("without Cache Storage nothing happens", async () => {
  await rememberNotificationLanguage("en-US", {})
  await clearNotificationSaves({})
  assert.deepEqual(await applyNotificationSaves({ save: async () => {}, env: {} }), [])
})
