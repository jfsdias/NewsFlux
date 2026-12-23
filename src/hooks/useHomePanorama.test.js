import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom
const SERVER = "https://miniflux.test"
const BASE_TITLE = "Harbour bridge closes for repairs after storm damages two pillars"

// Time is controlled: no test waits five real minutes.
const realNow = Date.now.bind(Date)
let now = realNow()
Date.now = () => now

// The band asks for its data when the browser is idle; run that at once instead of sleeping.
globalThis.requestIdleCallback = (callback) => {
  callback({ didTimeout: true, timeRemaining: () => 0 })
  return 0
}
globalThis.cancelIdleCallback = () => {}

// A Miniflux with three outlets and one story in each; `requests` keeps what the band asked for.
// The answer of a question is fixed when the question is asked, like a server read at that instant.
const feeds = [1, 2, 3].map((id) => ({
  id,
  title: `Outlet ${id}`,
  site_url: `https://outlet-${id}.test/`,
  category: { id: 1, title: "News" },
}))
let requests = []
let unreadIds = []
let failing = false
let deferGets = false
let pendingGets = []
let storyTag = "storm"
const answer = (value) => Response.json(value)

const entriesPayload = (url) => {
  const after = Number(url.searchParams.get("after_entry_id") ?? 0)
  const entries = feeds
    .map((feed, index) => ({
      id: 100 + index,
      title: `${BASE_TITLE} (${storyTag})`,
      url: `https://outlet-${feed.id}.test/story`,
      published_at: new Date(now - (index + 1) * 60_000).toISOString(),
      created_at: new Date(now).toISOString(),
      status: unreadIds.includes(100 + index) ? "unread" : "read",
      starred: false,
      content: "",
      feed_id: feed.id,
      feed,
    }))
    .filter(({ id }) => id > after)
  return { total: entries.length, entries }
}

globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url)
  const method = init?.method ?? (typeof input === "object" ? input.method : undefined) ?? "GET"
  requests.push(`${url.pathname}${url.search}`)
  if (failing) {
    // A refusal the client does not retry, so a failed run settles at once.
    return Promise.resolve(Response.json({ message: "down" }, { status: 400 }))
  }
  if (method !== "GET") {
    return Promise.resolve(answer({}))
  }
  const payload =
    url.pathname === "/v1/entries/ids"
      ? { total: unreadIds.length, entry_ids: [...unreadIds] }
      : entriesPayload(url)
  if (deferGets) {
    return new Promise((resolve) => pendingGets.push(() => resolve(answer(payload))))
  }
  return Promise.resolve(answer(payload))
}
const flushGets = () => {
  const pending = pendingGets
  pendingGets = []
  for (const resolve of pending) {
    resolve()
  }
}

const setSaveData = (value) => {
  Object.defineProperty(globalThis.navigator, "connection", {
    configurable: true,
    value: { saveData: value },
  })
}

const { default: useHomePanorama } = await dom.load("/src/hooks/useHomePanorama.js")
const { authState } = await dom.load("/src/store/authState.js")
const data = await dom.load("/src/store/dataState.js")
const { PANORAMA_CACHE_KEY } = await dom.load("/src/utils/home-panorama-cache.js")
const { updateEntriesStatusInBatches } = await dom.load("/src/apis/entries.js")

const signIn = (userId) => {
  authState.set({ server: SERVER, token: "test", username: "", password: "" })
  data.commitIdentityData({ id: userId, username: `reader-${userId}` })
  data.commitCatalogData({ feedsData: feeds, categoriesData: [{ id: 1, title: "News" }] })
}

let shown = []
let firstRenderRows = null
const Probe = (props) => {
  const rows = useHomePanorama(props)
  if (firstRenderRows === null) {
    firstRenderRows = rows
  }
  shown = rows
  return null
}
const home = (props) =>
  createElement(Probe, { enabled: true, atTop: true, snapshotKey: "1", ...props })
// Lets the idle-started run and its answers settle; the idle wait itself runs at once.
const settle = () =>
  act(async () => {
    for (let tick = 0; tick < 20; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  })
const statuses = () => shown[0]?.entries.map(({ id, status }) => [id, status])
const titles = () => shown[0]?.entries.map(({ title }) => title)

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  requests = []
  failing = false
  deferGets = false
  pendingGets = []
  storyTag = "storm"
  unreadIds = [100, 101, 102]
  now = realNow()
  firstRenderRows = null
  setSaveData(false)
  globalThis.localStorage.removeItem(PANORAMA_CACHE_KEY)
})

test("the band shows the story, and follows what is read in bulk elsewhere", async () => {
  signIn(1)
  const first = await render(home())
  await settle()
  assert.equal(shown.length, 1)
  assert.deepEqual(statuses(), [
    [100, "unread"],
    [101, "unread"],
    [102, "unread"],
  ])
  await first.unmount()

  await act(async () => updateEntriesStatusInBatches([100], "read"))
  failing = true
  await render(home({ snapshotKey: "2" }))
  assert.deepEqual(statuses()[0], [100, "read"], "marked at once, before any answer")
})

test("rows asked for before a bulk read never undo it when they arrive late", async () => {
  signIn(2)
  now = 1_800_000_000_000
  deferGets = true
  await render(home())
  await settle()
  assert.ok(
    requests.some((request) => request.startsWith("/v1/entries?")),
    "the run asked for its pages",
  )

  now += 60_000
  await act(async () => updateEntriesStatusInBatches([100], "read"))
  flushGets() // the page arrives late, still saying "unread" for 100, as asked before the read
  await settle()
  flushGets() // the unread ids arrive late too, still including 100
  await settle()

  assert.deepEqual(statuses(), [
    [100, "read"],
    [101, "unread"],
    [102, "unread"],
  ])
})

test("the Undo of a bulk read brings unread back", async () => {
  signIn(3)
  await render(home())
  await settle()

  await act(async () => updateEntriesStatusInBatches([100, 101], "read"))
  assert.deepEqual(statuses().slice(0, 2), [
    [100, "read"],
    [101, "read"],
  ])
  // What the Undo button sends (mark-all-read-undo.js): the same ids, back to unread.
  await act(async () => updateEntriesStatusInBatches([100, 101], "unread"))
  assert.deepEqual(statuses(), [
    [100, "unread"],
    [101, "unread"],
    [102, "unread"],
  ])
})

test("within five minutes a new snapshot asks only for the unread ids, after five minutes with after_entry_id", async () => {
  signIn(4)
  now = 1_800_000_000_000
  const view = await render(home({ snapshotKey: "1" }))
  await settle()
  assert.ok(requests.some((request) => request.startsWith("/v1/entries?")))
  assert.ok(!requests.some((request) => request.includes("after_entry_id=")))

  requests = []
  unreadIds = [] // everything was read elsewhere in the meantime
  now += 60_000
  await view.rerender(home({ snapshotKey: "2" }))
  await settle()
  assert.deepEqual(
    requests.map((request) => request.split("?", 1)[0]),
    ["/v1/entries/ids"],
    "within five minutes only the unread ids are asked again",
  )
  assert.deepEqual(statuses(), [
    [100, "read"],
    [101, "read"],
    [102, "read"],
  ])

  requests = []
  now += 6 * 60_000
  await view.rerender(home({ snapshotKey: "3" }))
  await settle()
  assert.ok(
    requests.some(
      (request) => request.startsWith("/v1/entries?") && request.includes("after_entry_id=102"),
    ),
    "after five minutes the entries are asked again, only what is new since the cached maxId",
  )
})

test("a failed run leaves the stories on screen and writes no cache", async () => {
  signIn(5)
  const view = await render(home({ snapshotKey: "1" }))
  await settle()
  const cacheAfterFirstRun = globalThis.localStorage.getItem(PANORAMA_CACHE_KEY)
  assert.ok(cacheAfterFirstRun, "the first run wrote its cache")
  const before = statuses()

  requests = []
  failing = true
  now += 6 * 60_000
  await view.rerender(home({ snapshotKey: "2" }))
  await settle()

  assert.deepEqual(statuses(), before, "the previous stories stay on screen")
  assert.equal(
    globalThis.localStorage.getItem(PANORAMA_CACHE_KEY),
    cacheAfterFirstRun,
    "a failed run writes no cache",
  )
})

test("another account: nothing of the first one is shown, not even in the first render", async () => {
  signIn(6)
  storyTag = "first-account"
  const first = await render(home())
  await settle()
  assert.equal(shown.length, 1)
  assert.ok(titles().every((title) => title.includes("first-account")))
  await first.unmount()

  signIn(7)
  storyTag = "second-account"
  await render(home())
  assert.equal(firstRenderRows.length, 0, "the first render of the other account shows nothing")
  await settle()
  assert.equal(shown.length, 1)
  assert.ok(
    titles().every((title) => title.includes("second-account")),
    "only the new account's stories are shown",
  )
})

test("enabled false: nothing shown, no request, the cache key is removed", async () => {
  signIn(8)
  const view = await render(home({ snapshotKey: "1" }))
  await settle()
  assert.ok(globalThis.localStorage.getItem(PANORAMA_CACHE_KEY))

  requests = []
  await view.rerender(home({ enabled: false, snapshotKey: "2" }))
  await settle()

  assert.equal(shown.length, 0)
  assert.deepEqual(requests, [])
  assert.equal(globalThis.localStorage.getItem(PANORAMA_CACHE_KEY), null)
})

test("navigator.connection.saveData: the cached rows only, no request", async () => {
  signIn(9)
  const first = await render(home({ snapshotKey: "1" }))
  await settle()
  assert.ok(globalThis.localStorage.getItem(PANORAMA_CACHE_KEY))
  await first.unmount()

  // A new session of the same account: the view starts empty, so only the cache can show rows.
  data.resetData()
  signIn(9)
  setSaveData(true)
  requests = []
  await render(home({ snapshotKey: "1" }))
  await settle()

  assert.deepEqual(requests, [], "save-data makes no request")
  assert.equal(shown.length, 1, "the cached rows are shown")
  assert.deepEqual(statuses(), [
    [100, "unread"],
    [101, "unread"],
    [102, "unread"],
  ])
})

test("atTop false: a new result waits, and is applied when atTop becomes true", async () => {
  signIn(10)
  now = 1_800_000_000_000
  storyTag = "before"
  const view = await render(home({ snapshotKey: "1", atTop: true }))
  await settle()
  assert.ok(titles().every((title) => title.includes("before")))

  storyTag = "after"
  now += 6 * 60_000
  await view.rerender(home({ snapshotKey: "2", atTop: false }))
  await settle()
  assert.ok(
    titles().every((title) => title.includes("before")),
    "while the reader is below the top, the new result waits",
  )

  await view.rerender(home({ snapshotKey: "2", atTop: true }))
  await settle()
  assert.ok(
    titles().every((title) => title.includes("after")),
    "at the top the waiting result is applied",
  )
})
