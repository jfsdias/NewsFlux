import assert from "node:assert/strict"
import process from "node:process"
import test, { after, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

process.env.VITE_STORY_CANDIDATE_RANKING = "1"
const dom = await createDomHarness()

const { updateEntriesStatusInBatches } = await dom.load("/src/apis/index.js")
const { updateEntriesStatusOptimistically } = await dom.load("/src/hooks/useEntryActions.js")
const { authState } = await dom.load("/src/store/authState.js")
const { contentState, resetContent, setArticleListSource, setEntries } = await dom.load(
  "/src/store/contentState.js",
)
const { dataState, resetData, setFeedsData, setUnreadInfo } =
  await dom.load("/src/store/dataState.js")
const { offlineState } = await dom.load("/src/store/offlineState.js")
const { updateSettings } = await dom.load("/src/store/settingsState.js")
const { countCopiesRead, startReadingCopies } = await dom.load(
  "/src/utils/same-story/read-copies.js",
)

const NOW = new Date().toISOString()
const feed = (id) => ({
  id,
  title: `Source ${id}`,
  site_url: `https://source-${id}.example.invalid`,
  feed_url: `https://source-${id}.example.invalid/rss`,
  category: { id: 1, title: "Cities" },
})
const TITLE = "Waterfront library opens to residents"
const entry = (id, feedId, extra) => ({
  id,
  feed_id: feedId,
  feed: feed(feedId),
  status: "unread",
  starred: false,
  title: TITLE,
  url: `https://source-${feedId}.example.invalid/${id}`,
  content: "<p>Body</p>",
  published_at: NOW,
  reading_time: 1,
  ...extra,
})
const other = (id, feedId) => ({
  id,
  feed_id: feedId,
  published_at: NOW,
  title: TITLE,
  score: 8,
  cosine: 0.95,
  near: 0,
})

/** What the account has, and every request it got. */
let server
const answer = (body, status = 200) => Response.json(body, { status })
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const { pathname, searchParams } = new URL(
    typeof input === "string" ? input : (input.url ?? input),
    "http://localhost",
  )
  const method = init.method ?? input.method ?? "GET"
  if (method === "GET" && server.isSilent) {
    throw new TypeError("Failed to fetch")
  }
  const body = init.body ? JSON.parse(init.body) : null
  if (pathname === "/api/story-candidates/v1/same-story") {
    server.lookups.push(body.ids)
    const stories = Object.fromEntries(
      body.ids
        .filter((id) => server.links[id])
        .map((id) => {
          const { feed_id, published_at, title } = server.entries.get(id)
          return [id, { feed_id, published_at, title, near: 0, others: server.links[id] }]
        }),
    )
    return server.indexIsOff
      ? answer({ available: false, reason_code: "INDEX_OFF" })
      : answer({ available: true, complete: true, pending: [], persistent_state: false, stories })
  }
  if (method === "PUT" && pathname === "/v1/entries") {
    server.puts.push([body.status, body.entry_ids])
    for (const id of body.entry_ids) {
      server.entries.get(id).status = body.status
    }
    return new Response(null, { status: 204 })
  }
  server.gets.push(pathname)
  if (pathname === "/v1/entries/ids") {
    const ids = [...server.entries.values()]
      .filter(({ status }) => status === searchParams.get("status"))
      .filter(({ starred }) => searchParams.get("starred") !== "true" || starred)
      .map(({ id }) => id)
    return answer({ total: ids.length, entry_ids: ids })
  }
  const found = server.entries.get(Number(pathname.split("/").pop()))
  return found ? answer(found) : answer({ error_message: "Entry not found" }, 404)
}

const settled = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    await countCopiesRead([])
  }
}

const unread = () => Object.values(dataState.get().unreadInfo)

let stop = () => {}
after(async () => {
  stop()
  globalThis.fetch = originalFetch
  await dom.close()
})

const open = (entries, links = {}) => {
  server = {
    entries: new Map(entries.map((item) => [item.id, { ...item }])),
    gets: [],
    links,
    lookups: [],
    puts: [],
  }
  setEntries(entries.filter(({ feed_id }) => feed_id === 1))
}

beforeEach(() => {
  stop()
  resetContent()
  resetData()
  authState.set({ server: "https://miniflux.example.invalid", token: "tok-1" })
  setFeedsData([1, 2, 3].map((id) => feed(id)))
  setUnreadInfo({ 1: 10, 2: 10, 3: 10 })
  updateSettings({ readCopiesToo: true, removeDuplicates: "none", feedTriage: false })
  setArticleListSource({ from: "feed", id: 1 })
  stop = startReadingCopies()
})

test("a story read in one source leaves the counters of all of them right, and so does going back", async () => {
  const story = entry(10, 1)
  open([story, entry(20, 2), entry(30, 3, { status: "read" })], {
    10: [other(20, 2), other(30, 3)],
  })
  updateEntriesStatusOptimistically([story], "read")
  await settled()
  assert.deepEqual(server.puts, [
    ["read", [10]],
    ["read", [20]],
  ])
  assert.deepEqual(unread(), [9, 9, 10])
  assert.equal(await countCopiesRead([10]), 1)

  updateEntriesStatusOptimistically([contentState.get().entries[0]], "unread")
  await settled()
  assert.deepEqual(server.puts.slice(2), [
    ["unread", [10]],
    ["unread", [20]],
  ])
  assert.deepEqual(unread(), [10, 10, 10])
})

test("a whole source asks once which copies are unread, and its Undo returns them all", async () => {
  const stories = Array.from({ length: 8 }, (_, index) => entry(100 + index, 1))
  const copies = stories.map(({ id }, index) =>
    entry(id + 100, 2, { status: index === 0 ? "read" : "unread", starred: index === 1 }),
  )
  open(
    [...stories, ...copies],
    Object.fromEntries(stories.map(({ id }) => [id, [other(id + 100, 2)]])),
  )
  const ids = stories.map(({ id }) => id)
  await updateEntriesStatusInBatches(ids, "read")
  assert.equal(await countCopiesRead(ids), 7)
  await settled()
  assert.deepEqual(server.lookups, [ids, ids.map((id) => id + 100)])
  assert.deepEqual(server.gets, ["/v1/entries/ids", "/v1/entries/ids"])
  assert.deepEqual(server.puts[1], ["read", ids.slice(1).map((id) => id + 100)])
  assert.deepEqual(unread(), [10, 3, 10])

  await updateEntriesStatusInBatches(ids, "unread")
  await settled()
  assert.deepEqual(server.puts[3], ["unread", ids.slice(1).map((id) => id + 100)])
  assert.equal(server.entries.get(200).status, "read")
  assert.equal(server.entries.get(201).starred, true)
  assert.deepEqual(unread(), [10, 10, 10])
})

test("copies whose status the server did not tell follow once it is back", async () => {
  const stories = Array.from({ length: 8 }, (_, index) => entry(100 + index, 1))
  const copies = stories.map(({ id }) => entry(id + 100, 2))
  const links = Object.fromEntries(stories.map(({ id }) => [id, [other(id + 100, 2)]]))
  for (const count of [1, 7]) {
    open([...stories, ...copies], links)
    const ids = stories.slice(0, count).map(({ id }) => id)
    server.isSilent = true
    await updateEntriesStatusInBatches(ids, "read")
    await settled()
    assert.equal(await countCopiesRead(ids), 0)
    assert.equal(server.puts.length, 1)

    server.isSilent = false
    offlineState.set({ ...offlineState.get(), unreachable: true })
    offlineState.set({ ...offlineState.get(), unreachable: false })
    await settled()
    const [status, read] = server.puts[1]
    assert.equal(status, "read")
    assert.deepEqual(
      read.toSorted((a, b) => a - b),
      ids.map((id) => id + 100),
    )
    assert.equal(await countCopiesRead(ids), count)
    stop()
    stop = startReadingCopies()
    setEntries(stories)
  }
})

test("a server without the index changes nothing else, and is not asked again at every story", async () => {
  const stories = [entry(10, 1), entry(11, 1), entry(12, 1)]
  open(stories)
  server.indexIsOff = true
  for (const story of stories) {
    updateEntriesStatusOptimistically([story], "read")
    await settled()
  }
  assert.equal(server.lookups.length, 1)
  assert.deepEqual(server.puts, [
    ["read", [10]],
    ["read", [11]],
    ["read", [12]],
  ])
  assert.deepEqual(unread(), [7, 10, 10])
})

test("a pair the rule refuses, and a copy that is gone, stay out", async () => {
  const story = entry(10, 1)
  open([story, entry(20, 2)], { 10: [{ ...other(20, 2), score: 4 }, other(31, 3)] })
  updateEntriesStatusOptimistically([story], "read")
  await settled()
  assert.deepEqual(server.puts, [["read", [10]]])
})
