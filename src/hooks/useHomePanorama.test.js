import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom
const SERVER = "https://miniflux.test"
const TITLE = "Harbour bridge closes for repairs after storm damages two pillars"

// A Miniflux with three outlets and one story in each; `requests` keeps what the band asked for.
const now = Date.now()
const feeds = [1, 2, 3].map((id) => ({
  id,
  title: `Outlet ${id}`,
  site_url: `https://outlet-${id}.test/`,
  category: { id: 1, title: "News" },
}))
let requests = []
let unreadIds = []
let failing = false
const answer = (value) => Response.json(value)
globalThis.fetch = async (input) => {
  const url = new URL(typeof input === "string" ? input : input.url)
  requests.push(`${url.pathname}${url.search}`)
  if (failing) {
    throw new TypeError("network down")
  }
  if (url.pathname === "/v1/entries/ids") {
    return answer({ total: unreadIds.length, entry_ids: unreadIds })
  }
  const after = Number(url.searchParams.get("after_entry_id") ?? 0)
  const entries = feeds
    .map((feed, index) => ({
      id: 100 + index,
      title: TITLE,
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
  return answer({ total: entries.length, entries })
}

const { default: useHomePanorama } = await dom.load("/src/hooks/useHomePanorama.js")
const { authState } = await dom.load("/src/store/authState.js")
const data = await dom.load("/src/store/dataState.js")
const { updateEntriesStatusInBatches } = await dom.load("/src/apis/entries.js")

const signIn = (userId) => {
  authState.set({ server: SERVER, token: "test", username: "", password: "" })
  data.commitIdentityData({ id: userId, username: `reader-${userId}` })
  data.commitCatalogData({ feedsData: feeds, categoriesData: [{ id: 1, title: "News" }] })
}

let shown = []
const Probe = (props) => {
  shown = useHomePanorama(props)
  return null
}
const home = (props) =>
  createElement(Probe, { enabled: true, atTop: true, snapshotKey: "1", ...props })
// The band asks for its data when the browser is idle.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 1700)))
const statuses = () => shown[0]?.entries.map(({ id, status }) => [id, status])

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  requests = []
  failing = false
  unreadIds = [100, 101, 102]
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
