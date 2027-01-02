import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native ESM tests need the extension. */
import {
  publishEntryStatusBatchEvent,
  publishEntryStatusMutationEvent,
} from "./entry-status-mutation-events.js"
import { createTabPlaces, TAB_PLACE_AGE_MS, tabPlaces } from "./tab-place.js"
/* eslint-enable import/extensions */

const LEFT = 1_000_000_000
const context = { sessionRevision: 1, now: LEFT + 1000, requestKeyOf: () => "request" }
const record = (more) => ({
  sessionRevision: 1,
  requestKey: "request",
  from: "today",
  place: { entryId: 2, y: 20 },
  snapshot: { entries: [{ id: 1, status: "unread", starred: false }] },
  ...more,
})
const keepIn = (places, more, key = "today") => places.keep(key, record(more), LEFT)
const homeRecord = (builtAt, more) => ({
  from: "home",
  home: { session: { builtAt } },
  ...more,
})

test("a tab left for a short while is taken back as it was, once", () => {
  const places = createTabPlaces()
  keepIn(places, { stamp: places.stamp() })
  assert.deepEqual(places.take("today", context).place, { entryId: 2, y: 20 })
  assert.equal(places.take("today", context), null)
})

test("a list marked read as a whole starts at its top, kept before or still on screen", () => {
  const places = createTabPlaces()
  const onScreen = places.stamp()
  keepIn(places, {}, "all")
  places.forget()
  keepIn(places, { stamp: onScreen })
  assert.equal(places.peek("all", context), null)
  assert.equal(places.peek("today", context), null)
  // A list loaded after it is kept again.
  keepIn(places, { stamp: places.stamp() })
  assert.ok(places.peek("today", context))
})

test("a list refreshed, filtered or ordered otherwise since starts at its top", () => {
  const places = createTabPlaces()
  keepIn(places)
  assert.equal(places.take("today", { ...context, requestKeyOf: () => "another request" }), null)
})

test("signing out or changing account drops what was kept", () => {
  const places = createTabPlaces()
  keepIn(places)
  assert.equal(places.take("today", { ...context, sessionRevision: 2 }), null)
})

test("after more than 30 minutes the tab starts at its top", () => {
  const places = createTabPlaces()
  keepIn(places)
  assert.ok(places.peek("today", { ...context, now: LEFT + TAB_PLACE_AGE_MS }))
  assert.equal(places.take("today", { ...context, now: LEFT + TAB_PLACE_AGE_MS + 1 }), null)
})

test("Home at its top takes a new edition once the kept one is old", () => {
  const places = createTabPlaces()
  const old = LEFT - 20 * 60_000
  keepIn(places, homeRecord(old, { place: null }), "home")
  assert.equal(places.peek("home", context), null)
  // Read further down, made a moment ago, or with no server to make one from: the one kept.
  keepIn(places, homeRecord(old), "home")
  assert.ok(places.peek("home", context))
  keepIn(places, homeRecord(LEFT, { place: null }), "home")
  assert.ok(places.peek("home", context))
  keepIn(
    places,
    homeRecord(null, { place: null, snapshot: { entries: [], isHomeSnapshotOffline: true } }),
    "home",
  )
  assert.ok(places.peek("home", context))
})

test("no more than eight places are kept", () => {
  const places = createTabPlaces()
  for (let tab = 0; tab < 9; tab += 1) {
    keepIn(places, {}, `tab ${tab}`)
  }
  assert.equal(places.peek("tab 0", context), null)
  assert.ok(places.peek("tab 1", context))
  assert.ok(places.peek("tab 8", context))
})

test("a story read or saved elsewhere is so in the kept list", () => {
  const places = createTabPlaces()
  keepIn(places)
  places.change([1], { status: "read" })
  places.change([1], { starred: true })
  assert.deepEqual(places.peek("today", context).snapshot.entries, [
    { id: 1, status: "read", starred: true },
  ])
})

test("reading makes History another list, and saving makes Saved another", () => {
  const places = createTabPlaces()
  keepIn(places, { from: "history" }, "history")
  keepIn(places, { from: "starred" }, "saved")
  places.change([7], { status: "read" })
  assert.equal(places.peek("history", context), null)
  assert.ok(places.peek("saved", context))
  places.change([7], { starred: true })
  assert.equal(places.peek("saved", context), null)
})

test("the kept lists follow single marks, their failure and marks in batches", () => {
  const status = () => tabPlaces.peek("today", context).snapshot.entries[0].status
  const event = { entryIds: [1], sessionRevision: 1 }
  keepIn(tabPlaces)
  publishEntryStatusMutationEvent({ ...event, targetStatus: "read", outcome: "intent" }, 1)
  assert.equal(status(), "read")
  publishEntryStatusMutationEvent(
    { ...event, targetStatus: "read", outcome: "rejected", previousStatuses: { 1: "unread" } },
    1,
  )
  assert.equal(status(), "unread")
  publishEntryStatusBatchEvent({ ...event, targetStatus: "read" }, 1)
  assert.equal(status(), "read")
  tabPlaces.forget()
})
