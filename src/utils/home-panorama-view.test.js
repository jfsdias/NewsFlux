/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import createPanoramaView from "./home-panorama-view.js"

// Invented headlines only: this repository is public.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60_000).toISOString()
const row = (id, feedId, title, minutesAgo = 5, status = "unread") => ({
  id,
  feed_id: feedId,
  title,
  url: `https://x.invalid/${id}`,
  published_at: at(minutesAgo),
  status,
})
const feedsById = new Map(
  [1, 2, 3].map((id) => [String(id), { id, site_url: `https://site${id}.test` }]),
)
// One event reported by three outlets, a minute apart.
const storyRows = (baseId, title) =>
  [1, 2, 3].map((feed, index) => row(baseId + index, feed, title, 5 + index))

const STORY = "Harbor authority closes the main port after the storm surge"

test("rows and feeds select the candidates once; a status event does not select again", () => {
  const view = createPanoramaView()
  view.setFeeds(feedsById)
  view.setRows(storyRows(10, STORY), NOW)
  assert.equal(view.groupCalls, 2) // setFeeds and setRows each select
  const before = view.getCandidates()
  assert.equal(before.length, 1)
  assert.equal(before[0].entries.length, 3)
  const callsAfterSelect = view.groupCalls

  // One read/unread event: the members are re-marked, the grouping does not run again.
  const changed = view.applyStatusEvent(
    {
      entryIds: [10, 11],
      previousStatuses: { 10: "unread", 11: "unread" },
      targetStatus: "read",
      outcome: "confirmed",
      sessionRevision: 1,
    },
    NOW,
  )
  assert.equal(changed, true)
  assert.equal(view.groupCalls, callsAfterSelect)
  const after = view.getCandidates()
  assert.notEqual(after, before) // the view changed ...
  assert.deepEqual(
    after[0].entries.map(({ id, status }) => [id, status]),
    [
      [10, "read"],
      [11, "read"],
      [12, "unread"],
    ],
  )
  assert.equal(view.getCandidates(), after) // stable while nothing changes

  // A rejected event restores the previous status, still without selecting.
  view.applyStatusEvent(
    {
      entryIds: [10],
      previousStatuses: { 10: "unread" },
      targetStatus: "read",
      outcome: "rejected",
      sessionRevision: 1,
    },
    NOW,
  )
  assert.equal(view.groupCalls, callsAfterSelect)
  assert.equal(view.getCandidates()[0].entries[0].status, "unread")

  // An event for an id that is not a member changes nothing and notifies nobody.
  const afterRejected = view.getCandidates()
  assert.equal(
    view.applyStatusEvent(
      {
        entryIds: [999],
        targetStatus: "read",
        outcome: "confirmed",
        sessionRevision: 1,
      },
      NOW,
    ),
    false,
  )
  assert.equal(view.getCandidates(), afterRejected)

  // New rows select again and carry fresh statuses (earlier events are settled in them).
  view.setRows(
    storyRows(10, STORY).map((item) => ({ ...item, status: "read" })),
    NOW,
  )
  assert.equal(view.groupCalls, callsAfterSelect + 1)
  assert.ok(view.getCandidates()[0].entries.every(({ status }) => status === "read"))
})

test("a feed change selects again; an unchanged event keeps the same array", () => {
  const view = createPanoramaView()
  view.setRows(storyRows(20, STORY), NOW)
  view.setFeeds(feedsById)
  assert.equal(view.getCandidates().length, 1)
  const calls = view.groupCalls
  const same = view.applyStatusEvent(
    {
      entryIds: [20],
      previousStatuses: { 20: "unread" },
      targetStatus: "unread", // already unread: no change
      outcome: "confirmed",
      sessionRevision: 1,
    },
    NOW,
  )
  assert.equal(same, false)
  assert.equal(view.groupCalls, calls)
  // A hidden feed drops its rows, so the story falls under three outlets and leaves.
  view.setFeeds(
    new Map([
      [1, { id: 1, site_url: "https://site1.test" }],
      [2, { id: 2, site_url: "https://site2.test" }],
    ]),
  )
  assert.equal(view.groupCalls, calls + 1)
  assert.equal(view.getCandidates().length, 0)
})

test("subscribe is notified on change only", () => {
  const view = createPanoramaView()
  let notified = 0
  const unsubscribe = view.subscribe(() => {
    notified += 1
  })
  view.setRows(storyRows(30, STORY), NOW)
  view.setFeeds(feedsById)
  assert.equal(notified, 2)
  view.applyStatusEvent(
    {
      entryIds: [30],
      previousStatuses: { 30: "unread" },
      targetStatus: "read",
      outcome: "confirmed",
      sessionRevision: 1,
    },
    NOW,
  )
  assert.equal(notified, 3)
  unsubscribe()
  view.setRows(storyRows(40, STORY), NOW)
  assert.equal(notified, 3)
})

const read = (id) => ({ entryIds: [id], targetStatus: "read", outcome: "confirmed" })
const statuses = (view) => view.getCandidates()[0].entries.map(({ status }) => status)

test("rows never undo an event that came after they were asked for", () => {
  const view = createPanoramaView()
  view.setFeeds(feedsById)
  view.applyStatusEvent(read(50), NOW) // before any row is known: read in a list, say
  view.applyStatusEvent(read(51), NOW + 2000)

  // The device's copy is older than every event of the session.
  view.setRows(storyRows(50, STORY), NOW + 3000, 0)
  assert.deepEqual(statuses(view), ["read", "read", "unread"])

  // Rows asked for between the two events: the first is settled in them, the second still applies.
  view.setRows(storyRows(50, STORY), NOW + 4000, NOW + 1000)
  assert.deepEqual(statuses(view), ["unread", "read", "unread"])
})

test("reset leaves nothing of the previous account, and keeps the feeds", () => {
  const view = createPanoramaView()
  view.setFeeds(feedsById)
  view.setRows(storyRows(60, STORY), NOW)
  view.applyStatusEvent(read(60), NOW + 1)
  assert.equal(view.hasRows(), true)
  view.reset()
  assert.equal(view.hasRows(), false)
  assert.equal(view.getCandidates().length, 0)
  view.setRows(storyRows(60, STORY), NOW, 0)
  assert.equal(view.getCandidates()[0].entries[0].status, "unread")
})

test("marking a folder chooses again without grouping again, and keeps what was read", () => {
  const view = createPanoramaView()
  view.setFeeds(feedsById)
  view.setRows(storyRows(10, STORY), NOW)
  view.applyStatusEvent({ entryIds: [10], targetStatus: "read", outcome: "confirmed" }, NOW)
  const calls = view.groupCalls
  assert.equal(view.getCandidates()[0].scope, undefined)

  view.setFeeds(feedsById, new Map([["2", "national"]]))
  assert.equal(view.groupCalls, calls)
  const [candidate] = view.getCandidates()
  assert.equal(candidate.scope, "national")
  assert.equal(candidate.entries[0].status, "read")

  // Unmarked again: the single list is back.
  view.setFeeds(feedsById, null)
  assert.equal(view.groupCalls, calls)
  assert.equal(view.getCandidates()[0].scope, undefined)
})
