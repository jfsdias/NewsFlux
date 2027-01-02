import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native Node ESM tests import source files directly. */
// eslint-disable-next-line import/no-relative-parent-imports -- The same server the e2e scenarios use.
import { createChoicesServer } from "#e2e/support/choices-server.js"

import { createChoiceKinds } from "./choice-kinds.js"
import {
  createChoicesRecord,
  fingerprint,
  noteEdits,
  retryLeftovers,
  sanitizeChoicesRecord,
} from "./choices-record.js"
import { ChoicesRefusal, syncChoices } from "./choices-sync.js"
import { addMute, removeMute } from "./mutes.js"
/* eslint-enable import/extensions */

const ACCOUNT = '["https://miniflux.example",1]'
const DAY = 86_400_000
const START = Date.UTC(2027, 0, 1, 12)

const createClock = () => {
  let time = START
  return {
    now: () => time,
    pass: (ms) => {
      time += ms
    },
  }
}

const createStore = (initial) => {
  const store = {
    value: initial,
    isGone: false,
    hasRoom: true,
    get: () => store.value,
    isLost: () => store.isGone,
    set: (value) => {
      if (!store.hasRoom) {
        return false
      }
      store.value = value
      store.isGone = false
      return true
    },
  }
  return store
}

const createPlaceStore = (initial) => {
  const store = createStore(initial)
  let agreed = []
  store.getAgreed = () => agreed
  store.setAgreed = (places) => {
    agreed = places
  }
  return store
}

/** One phone: its stores, its record, and what it does when the app is opened. */
const createDevice = (server, clock, initial = {}, { isOlderApp = false } = {}) => {
  const stores = {
    highlights: createStore(initial.highlights ?? []),
    home: createStore(initial.home ?? { sources: {}, categories: {} }),
    mutes: createStore(initial.mutes ?? []),
    pins: createStore(initial.pins ?? []),
    places: createPlaceStore(initial.places ?? []),
    tints: createStore(initial.tints ?? {}),
    views: createStore(initial.views ?? []),
  }
  const all = createChoiceKinds({
    ...stores,
    getHighlightAccount: () => "1:reader",
    getScope: () => ACCOUNT,
    now: clock.now,
  })
  // An app from before the places in stories passed has one kind less.
  const kinds = isOlderApp ? all.filter(({ kind }) => kind !== "place") : all
  const device = {
    ...stores,
    record: createChoicesRecord(ACCOUNT),
    beforeAnswer: () => {},
    beforeSave: () => {},
    /** What the app does as the reader changes something. */
    note: () => {
      device.record = noteEdits(device.record, kinds, clock.now())
    },
    sync: () =>
      syncChoices({
        kinds,
        now: clock.now,
        load: () => device.record && sanitizeChoicesRecord(structuredClone(device.record), ACCOUNT),
        save: (record) => {
          device.beforeSave(record)
          device.record = record
        },
        send: async (request) => {
          const { answer, status } = server.answer("/v1/choices/sync", structuredClone(request))
          device.beforeAnswer()
          if (status === 409) {
            throw new ChoicesRefusal(answer.error)
          }
          return structuredClone(answer)
        },
      }),
  }
  return device
}

const syncAll = async (...devices) => {
  for (const device of devices) {
    await device.sync()
  }
}

const mark = (id, { note = "", updatedAt = START, ...rest } = {}) => ({
  id,
  account: "1:reader",
  entryId: 7,
  url: "https://news.example/story",
  title: "Story",
  source: "Source",
  publishedAt: "2027-01-01T10:00:00Z",
  quote: `quote of ${id}`,
  prefix: "",
  suffix: "",
  position: 3,
  note,
  createdAt: START - DAY,
  updatedAt,
  ...rest,
})

const view = (id, name = id) => ({
  id,
  name,
  query: name,
  source: "all",
  sourceId: null,
  showStatus: "unread",
  orderBy: "published_at",
  orderDirection: "desc",
  filterDate: null,
})

const names = (device) => device.views.get().map(({ name }) => name)

const mute = (store, term, now, duration = "forever") =>
  store.set(addMute(store.get(), { kind: "word", term, duration }, now))

test("joining puts the choices of both devices together and takes nothing away", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [3, 1], tints: { 3: "blue" } })
  const tablet = createDevice(server, clock, {
    pins: [1, 9],
    home: { sources: { 4: 1 }, categories: { 2: -1 } },
    highlights: [mark("a", { note: "mine" })],
  })
  mute(phone.mutes, "lottery", clock.now())
  await syncAll(phone, tablet, phone)

  assert.deepEqual(phone.pins.get(), [3, 1, 9])
  assert.deepEqual(tablet.pins.get(), [3, 1, 9])
  assert.deepEqual(tablet.tints.get(), { 3: "blue" })
  assert.deepEqual(phone.home.get(), { sources: { 4: 1 }, categories: { 2: -1 } })
  assert.deepEqual(phone.highlights.get(), [mark("a", { note: "mine" })])
  assert.equal(tablet.mutes.get()[0].term, "lottery")
})

test("a choice without a date gives way to the server's on joining; a dated one does not when later", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, {
    tints: { 3: "blue" },
    highlights: [mark("a", { note: "first", updatedAt: START - DAY })],
  })
  await phone.sync()
  clock.pass(DAY)
  const tablet = createDevice(server, clock, {
    tints: { 3: "red" },
    highlights: [mark("a", { note: "first, and more", updatedAt: clock.now() })],
  })
  await syncAll(tablet, phone)
  assert.deepEqual(tablet.tints.get(), { 3: "blue" })
  assert.equal(phone.highlights.get()[0].note, "first, and more")
})

test("a change and a deletion reach the other device; nothing is sent when nothing changed", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1, 2], tints: { 1: "red" } })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.pins.set([2])
  phone.tints.set({ 1: "green" })
  await syncAll(phone, tablet)
  assert.deepEqual(tablet.pins.get(), [2])
  assert.deepEqual(tablet.tints.get(), { 1: "green" })

  server.requests.length = 0
  await syncAll(tablet, phone)
  assert.deepEqual(
    server.requests.map(({ body }) => body.changes),
    [[], []],
  )
})

test("of two changes made apart, the later one stays, whoever comes back first", async () => {
  for (const order of [
    ["phone", "tablet"],
    ["tablet", "phone"],
  ]) {
    const clock = createClock()
    const server = createChoicesServer({ now: clock.now })
    const devices = {
      phone: createDevice(server, clock, { tints: { 1: "red" } }),
      tablet: createDevice(server, clock),
    }
    await syncAll(devices.phone, devices.tablet)
    clock.pass(1000)
    devices.phone.tints.set({ 1: "green" })
    devices.phone.note()
    clock.pass(1000)
    devices.tablet.tints.set({})
    devices.tablet.note()
    clock.pass(DAY)
    const [first, second] = order.map((name) => devices[name])
    await syncAll(first, second, first)
    assert.deepEqual(devices.phone.tints.get(), {}, order[0])
    assert.deepEqual(devices.tablet.tints.get(), {}, order[0])
  }
})

test("a choice changed twice without a connection has the time of the last change", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { tints: { 1: "red" } })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.tints.set({ 1: "blue" })
  phone.note()
  clock.pass(1000)
  tablet.tints.set({ 1: "green" })
  tablet.note()
  await tablet.sync()
  clock.pass(1000)
  phone.tints.set({ 1: "teal" })
  phone.note()
  clock.pass(DAY)
  await syncAll(phone, tablet)
  assert.deepEqual([phone.tints.get(), tablet.tints.get()], [{ 1: "teal" }, { 1: "teal" }])
})

test("a word muted again after its mute ran out is a new choice", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  const tablet = createDevice(server, clock)
  mute(phone.mutes, "lottery", clock.now(), "day")
  await syncAll(phone, tablet)
  clock.pass(2 * DAY)
  phone.note()
  tablet.note()
  await tablet.sync()
  clock.pass(1000)
  mute(phone.mutes, "lottery", clock.now(), "forever")
  phone.note()
  await syncAll(phone, tablet)
  assert.deepEqual(
    tablet.mutes.get().map(({ expiresAt, term }) => [term, expiresAt]),
    [["lottery", null]],
  )
})

test("an order this device completed does not undo one the reader made meanwhile", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const devices = [[1, 2, 3], [], []].map((pins) => createDevice(server, clock, { pins }))
  const [phone, tablet, desk] = devices
  await syncAll(...devices)
  clock.pass(1000)
  phone.pins.set([1, 2, 3, 9])
  phone.note()
  clock.pass(1000)
  tablet.pins.set([2, 1, 3])
  tablet.note()
  await tablet.sync()
  clock.pass(1000)
  desk.pins.set([3, 2, 1])
  desk.note()
  clock.pass(DAY)
  await syncAll(phone, desk, phone, tablet, desk)
  for (const device of devices) {
    assert.deepEqual(device.pins.get(), [3, 2, 1, 9])
  }
})

test("two notes written apart are both kept", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { highlights: [mark("a")] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.highlights.set([mark("a", { note: "from the phone", updatedAt: START + 1000 })])
  tablet.highlights.set([mark("a", { note: "from the tablet", updatedAt: START + 2000 })])
  clock.pass(5000)
  await syncAll(phone, tablet, phone)
  const both = "from the phone\n\nfrom the tablet"
  assert.equal(phone.highlights.get()[0].note, both)
  assert.equal(tablet.highlights.get()[0].note, both)
  await syncAll(tablet, phone, tablet)
  assert.equal(tablet.highlights.get()[0].note, both)
})

test("a note edited twice while the first version travels is not joined to itself", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  await phone.sync()
  phone.highlights.set([mark("a", { note: "one", updatedAt: START + 1 })])
  phone.beforeAnswer = () => {
    phone.beforeAnswer = () => {}
    clock.pass(10)
    phone.highlights.set([mark("a", { note: "two", updatedAt: START + 10 })])
  }
  await phone.sync()
  assert.equal(phone.highlights.get()[0].note, "two")
  assert.equal(server.values["highlight|a"].note, "two")
})

test("a highlight edited on one device and deleted on the other stays on both", async () => {
  for (const isDeletedFirst of [true, false]) {
    const clock = createClock()
    const server = createChoicesServer({ now: clock.now })
    const phone = createDevice(server, clock, { highlights: [mark("a"), mark("b")] })
    const tablet = createDevice(server, clock)
    await syncAll(phone, tablet)
    clock.pass(1000)
    phone.highlights.set([mark("a", { note: "kept", updatedAt: clock.now() }), mark("b")])
    phone.note()
    clock.pass(1000)
    tablet.highlights.set([])
    tablet.note()
    await syncAll(...(isDeletedFirst ? [tablet, phone, tablet] : [phone, tablet, phone]))
    for (const device of [phone, tablet]) {
      assert.deepEqual(
        device.highlights.get().map(({ id, note }) => [id, note]),
        [["a", "kept"]],
      )
    }
  }
})

test("a deletion taken back, before or after it travelled, brings the highlight back everywhere", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { highlights: [mark("a", { note: "text" })] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.highlights.set([])
  await syncAll(phone, tablet)
  assert.deepEqual(tablet.highlights.get(), [])
  clock.pass(4000)
  phone.highlights.set([mark("a", { note: "text" })])
  await syncAll(phone, tablet)
  assert.equal(tablet.highlights.get()[0].note, "text")
})

test("a mute that ran out here does not undo the one renewed elsewhere", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  const tablet = createDevice(server, clock)
  mute(phone.mutes, "storm", clock.now(), "day")
  await syncAll(phone, tablet)
  clock.pass(DAY / 2)
  mute(phone.mutes, "storm", clock.now(), "week")
  await phone.sync()
  clock.pass(DAY)
  tablet.note()
  await syncAll(tablet, phone)
  assert.equal(tablet.mutes.get().length, 1)
  assert.equal(phone.mutes.get().length, 1)

  clock.pass(8 * DAY)
  await syncAll(tablet, phone)
  assert.deepEqual(server.values, {})
})

test("the same word muted on two devices is one mute, and unmuting it frees both", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  const tablet = createDevice(server, clock)
  mute(phone.mutes, "storm", clock.now())
  mute(tablet.mutes, "storm", clock.now() + 5)
  await syncAll(phone, tablet, phone)
  assert.equal(phone.mutes.get().length, 1)
  assert.equal(tablet.mutes.get().length, 1)
  tablet.mutes.set(removeMute(tablet.mutes.get(), tablet.mutes.get()[0].id))
  await syncAll(tablet, phone)
  assert.deepEqual(phone.mutes.get(), [])
})

test("a source mute of another account on this browser is neither sent nor touched", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const other = addMute(
    [],
    { kind: "source", feedId: 5, scope: "other", title: "X", duration: "forever" },
    START,
  )
  const phone = createDevice(server, clock, { mutes: other })
  const tablet = createDevice(server, clock)
  tablet.mutes.set(
    addMute(
      [],
      { kind: "source", feedId: 5, scope: ACCOUNT, title: "Y", duration: "forever" },
      START,
    ),
  )
  await syncAll(phone, tablet, phone)
  assert.deepEqual(
    phone.mutes.get().map(({ scope, title }) => [scope, title]),
    [
      ["other", "X"],
      [ACCOUNT, "Y"],
    ],
  )
  assert.equal(server.values["mute|source:5"].scope, undefined)
})

test("the same view saved by hand on two devices is one view; the order passes too", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { views: [view("p1", "climate"), view("p2", "tech")] })
  const tablet = createDevice(server, clock, { views: [view("t1", "tech"), view("t2", "music")] })
  await syncAll(phone, tablet, phone)
  assert.deepEqual(names(tablet), ["climate", "tech", "music"])
  assert.deepEqual(names(phone), ["climate", "tech", "music"])
  phone.views.set(phone.views.get().toReversed())
  await syncAll(phone, tablet)
  assert.deepEqual(names(tablet), ["music", "tech", "climate"])
  server.requests.length = 0
  await syncAll(tablet, phone, tablet)
  assert.ok(server.requests.every(({ body }) => body.changes.length === 0))
})

test("storage that vanished is asked for again, not taken for a deletion", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, {
    highlights: [mark("a", { note: "text" })],
    pins: [1],
  })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.highlights.value = []
  phone.highlights.isGone = true
  await syncAll(phone, tablet)
  assert.equal(phone.highlights.get()[0].note, "text")
  assert.equal(tablet.highlights.get()[0].note, "text")
  assert.deepEqual(phone.pins.get(), [1])
})

test("a list written by a later version of the app is left alone", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { highlights: [mark("a")] })
  await phone.sync()
  phone.highlights.value = null
  server.requests.length = 0
  assert.equal(await phone.sync(), "unreadable")
  assert.deepEqual(server.requests, [])
})

test("a kind or a value this version does not know is skipped, and stays on the server", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  server.answer("/v1/choices/sync", {
    schema: 1,
    epoch: null,
    since: 0,
    joined: false,
    changes: [
      { kind: "playlist", key: "1", base: 0, at: 1, value: {} },
      { kind: "tint", key: "1", base: 0, at: 1, value: "ultraviolet" },
      { kind: "mute", key: "word:x", base: 0, at: 1, value: { kind: "regex", id: "1" } },
      { kind: "place", key: "recent", base: 0, at: 1, value: { a: "later shape" } },
    ],
  })
  const phone = createDevice(server, clock, { tints: { 2: "red" } })
  assert.equal(await phone.sync(), "done")
  assert.deepEqual(phone.tints.get(), { 2: "red" })
  assert.equal(server.values["tint|1"], "ultraviolet")
  assert.deepEqual(server.values["place|recent"], { a: "later shape" })
  assert.deepEqual(phone.places.get(), [])
})

const place = (entryId, at) => ({
  entryId,
  scope: "a".repeat(64),
  line: { text: entryId * 100, gap: 4 },
  at,
})
const stories = (device) => device.places.get().map(({ entryId }) => entryId)

test("where the reader stopped reaches the other device; finished there, it is forgotten", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { places: [place(1, START)] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  assert.deepEqual(tablet.places.get(), [place(1, START)])
  tablet.places.set([])
  await syncAll(tablet, phone)
  assert.deepEqual(phone.places.get(), [])
  assert.equal(server.values["place|recent"], undefined)
})

test("two lists changed apart are put together, and a finished story stays finished", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { places: [place(1, START), place(2, START - 1)] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  clock.pass(DAY)
  // The tablet finishes the first story while the phone, not having heard, reads a third.
  tablet.places.set([place(2, START - 1)])
  phone.places.set([place(3, clock.now()), ...phone.places.get()])
  await syncAll(tablet, phone, tablet)
  assert.deepEqual(stories(phone), [3, 2])
  assert.deepEqual(stories(tablet), [3, 2])
})

test("an app from before the places passed leaves them on the server", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { places: [place(1, START)], pins: [5] })
  const older = createDevice(server, clock, {}, { isOlderApp: true })
  await syncAll(phone, older)
  older.pins.set([5, 6])
  await syncAll(older, phone)
  assert.deepEqual(older.places.get(), [])
  assert.deepEqual(server.values["place|recent"], [place(1, START)])
  assert.deepEqual(phone.pins.get(), [5, 6])
})

const paintFirst = (device, clock) => {
  clock.pass(1000)
  device.tints.set({ 1: "blue", 2: "red" })
  device.note()
}

test("a value of a later version gives way to a later change made here, and never stops the exchange", async () => {
  for (const isLater of [true, false]) {
    const clock = createClock()
    const server = createChoicesServer({ now: clock.now })
    const phone = createDevice(server, clock, { tints: { 1: "red", 2: "red" } })
    await phone.sync()
    if (!isLater) {
      paintFirst(phone, clock)
    }
    clock.pass(1000)
    const { answer } = server.answer("/v1/choices/sync", {
      schema: 1,
      epoch: phone.record.epoch,
      since: phone.record.cursor,
      joined: true,
      changes: [{ kind: "tint", key: "1", base: 1, at: clock.now(), value: "a-later-colour" }],
    })
    assert.deepEqual(answer.conflicts, [])
    if (isLater) {
      paintFirst(phone, clock)
    }
    assert.equal(await phone.sync(), "done")
    assert.equal(server.values["tint|1"], isLater ? "blue" : "a-later-colour")
    assert.equal(phone.tints.get()[1], "blue")
    phone.tints.set({ 1: "blue", 2: "green" })
    phone.note()
    assert.equal(await phone.sync(), "done")
    assert.equal(server.values["tint|2"], "green", "the others still pass")
  }
})

test("what the server forgot was deleted does not stay here, and can be chosen again", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { tints: { 1: "red", 2: "red" } })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.tints.set({ 2: "red" })
  await phone.sync()
  server.forgetDeletions()
  await phone.sync()
  assert.equal(await tablet.sync(), "done", "it missed the deletion, and joins again")
  phone.tints.set({ 1: "blue", 2: "red" })
  phone.note()
  await syncAll(phone, tablet, phone)
  assert.deepEqual(tablet.tints.get(), phone.tints.get())
  assert.equal(server.values["tint|1"], "blue")
})

test("joining takes as many pages as it needs, also after deletions were forgotten", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now, pageItems: 2 })
  const phone = createDevice(server, clock, { pins: [1, 2, 3, 4, 5, 6, 7] })
  await phone.sync()
  phone.pins.set([1, 2, 3, 4, 5, 6])
  await phone.sync()
  server.forgetDeletions()
  const tablet = createDevice(server, clock)
  assert.equal(await tablet.sync(), "done")
  assert.deepEqual(tablet.pins.get(), [1, 2, 3, 4, 5, 6])
})

test("erased by another device between two pages: this one stops, and sends nothing back", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now, pageItems: 2 })
  const phone = createDevice(server, clock, { pins: [1, 2, 3, 4, 5] })
  await phone.sync()
  const tablet = createDevice(server, clock)
  tablet.beforeAnswer = () => {
    tablet.beforeAnswer = () => {}
    server.answer("/v1/choices/reset", {})
  }
  assert.equal(await tablet.sync(), "erased")
  assert.deepEqual(server.values, {})
})

test("pages are joined before anything is sent", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now, pageItems: 2 })
  const phone = createDevice(server, clock, { pins: [1, 2, 3, 4, 5] })
  await phone.sync()
  server.requests.length = 0
  const tablet = createDevice(server, clock, { pins: [6] })
  await tablet.sync()
  assert.deepEqual(tablet.pins.get(), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(
    server.requests.map(({ body }) => body.changes.length),
    [0, 0, 0, 2],
  )
})

test("many changes go in several requests", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const highlights = Array.from({ length: 450 }, (_, index) =>
    mark(`h${index}`, { note: "n".repeat(900) }),
  )
  const phone = createDevice(server, clock, { highlights })
  await phone.sync()
  assert.equal(Object.keys(server.values).length, 450)
  for (const { body } of server.requests) {
    assert.ok(body.changes.length <= 200)
    assert.ok(JSON.stringify(body).length < 300 * 1024)
  }
})

test("erased from another device: this one is told, and sends nothing back", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  server.answer("/v1/choices/reset")
  assert.equal(await tablet.sync(), "erased")
  assert.deepEqual(tablet.pins.get(), [1])
  assert.deepEqual(server.values, {})
})

test("a server that went back in time is joined again by every device", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  const copy = server.copy()
  phone.pins.set([1, 2])
  await syncAll(phone, tablet)
  server.restore(copy)
  tablet.pins.set([1, 2, 3])
  await syncAll(phone, tablet, phone)
  assert.deepEqual(phone.pins.get(), [1, 2, 3])
  assert.deepEqual(tablet.pins.get(), [1, 2, 3])
  server.restore(null)
  await syncAll(phone, tablet)
  assert.deepEqual(server.values, {
    "pin|1": true,
    "pin|2": true,
    "pin|3": true,
    "pin-order|all": [1, 2, 3],
  })
})

test("what does not fit here stays on the server and is asked for again", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, {
    highlights: [mark("a", { note: "long" })],
    pins: [1],
  })
  const tablet = createDevice(server, clock)
  tablet.highlights.hasRoom = false
  await syncAll(phone, tablet, phone)
  assert.deepEqual(tablet.pins.get(), [1])
  assert.equal(tablet.record.isShort, true)
  assert.equal(phone.highlights.get().length, 1)
  tablet.highlights.hasRoom = true
  tablet.record = retryLeftovers(tablet.record)
  await tablet.sync()
  assert.equal(tablet.highlights.get()[0].note, "long")
  assert.equal(tablet.record.isShort, false)
})

test("a joined note that does not fit does not go round for ever", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { highlights: [mark("a")] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.highlights.set([mark("a", { note: "one", updatedAt: START + 1 })])
  tablet.highlights.set([mark("a", { note: "two", updatedAt: START + 2 })])
  tablet.highlights.hasRoom = false
  await phone.sync()
  assert.equal(await tablet.sync(), "done")
  assert.equal(tablet.highlights.get()[0].note, "two")
  assert.equal(server.values["highlight|a"].note, "one")
})

test("turned off while the server answers: the answer is dropped", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1] })
  await phone.sync()
  const tablet = createDevice(server, clock)
  tablet.beforeAnswer = () => {
    tablet.record = null
  }
  assert.equal(await tablet.sync(), "stopped")
  assert.deepEqual(tablet.pins.get(), [])
})

test("an exchange that failed half way is taken up again without losing or doubling anything", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1] })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  phone.pins.set([1, 2])
  phone.tints.set({ 2: "pink" })
  phone.beforeAnswer = () => {
    throw new TypeError("network") // it arrived; the answer did not
  }
  await assert.rejects(phone.sync(), TypeError)
  phone.beforeAnswer = () => {}
  phone.pins.set([1])
  await syncAll(phone, tablet)
  assert.deepEqual(tablet.pins.get(), [1])
  assert.deepEqual(tablet.tints.get(), { 2: "pink" })
})

test("a note changed after its first version left, with the answer lost, is not joined to itself", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  await phone.sync()
  phone.beforeAnswer = () => {
    throw new TypeError("network")
  }
  for (const note of ["one", "two"]) {
    clock.pass(10)
    phone.highlights.set([mark("a", { note, updatedAt: clock.now() })])
    await assert.rejects(phone.sync(), TypeError)
  }
  clock.pass(10)
  phone.highlights.set([mark("a", { note: "three", updatedAt: clock.now() })])
  phone.beforeAnswer = () => {}
  await phone.sync()
  assert.equal(phone.highlights.get()[0].note, "three")
  assert.equal(server.values["highlight|a"].note, "three")
})

/** The reader does something while the first answer is on its way. */
const duringAnswer = (device, act) => {
  device.beforeAnswer = () => {
    device.beforeAnswer = () => {}
    act()
    device.note()
  }
}

test("what changes here while this device joins is the reader's last word", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now, pageItems: 2 })
  const phone = createDevice(server, clock, {
    highlights: [mark("gone"), mark("kept", { note: "theirs" })],
    pins: [5, 6],
    tints: { 1: "red", 2: "red" },
  })
  await phone.sync()
  clock.pass(1000)
  const tablet = createDevice(server, clock, {
    highlights: [mark("gone", { updatedAt: START - DAY })],
    pins: [5, 6],
    tints: { 1: "blue", 2: "blue" },
  })
  duringAnswer(tablet, () => {
    tablet.highlights.set([])
    tablet.pins.set([6])
    tablet.tints.set({ 1: "teal", 2: "blue", 3: "pink" })
  })
  await syncAll(tablet, phone)
  for (const device of [tablet, phone]) {
    assert.deepEqual(device.tints.get(), { 1: "teal", 2: "red", 3: "pink" })
    assert.deepEqual(device.pins.get(), [6])
    assert.deepEqual(
      device.highlights.get().map(({ id }) => id),
      ["kept"],
    )
  }
})

test("a change made here while joining gives way to a later one made elsewhere", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [5], tints: { 1: "red" } })
  await phone.sync()
  const tablet = createDevice(server, clock, { pins: [5], tints: { 1: "blue" } })
  duringAnswer(tablet, () => {
    tablet.tints.set({ 1: "teal" })
    tablet.pins.set([])
    throw new TypeError("network")
  })
  await assert.rejects(tablet.sync(), TypeError)
  tablet.note()
  clock.pass(1000)
  phone.tints.set({ 1: "green" })
  await syncAll(phone, tablet, phone)
  assert.deepEqual(tablet.tints.get(), { 1: "green" })
  assert.deepEqual(phone.pins.get(), [], "unpinned after the phone pinned it")
})

test("a mute that runs out while this device joins is no wish to unmute", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock)
  const tablet = createDevice(server, clock)
  mute(tablet.mutes, "goal", clock.now(), "day")
  clock.pass(1000)
  mute(phone.mutes, "goal", clock.now())
  await phone.sync()
  tablet.beforeAnswer = () => {
    throw new TypeError("network")
  }
  await assert.rejects(tablet.sync(), TypeError)
  tablet.beforeAnswer = () => {}
  clock.pass(2 * DAY)
  tablet.note()
  await syncAll(tablet, phone)
  assert.equal(phone.mutes.get().length, 1)
  assert.equal(tablet.mutes.get()[0].expiresAt, null)
})

test("storage that vanishes while this device joins is not taken for a deletion either", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1, 2] })
  await phone.sync()
  clock.pass(1000)
  const tablet = createDevice(server, clock, { pins: [1, 2] })
  duringAnswer(tablet, () => {
    tablet.pins.value = []
    tablet.pins.isGone = true
  })
  await syncAll(tablet, phone)
  assert.deepEqual(tablet.pins.get(), [1, 2])
  assert.deepEqual(phone.pins.get(), [1, 2])
})

test("what the server sent is not taken for a change made here when the device could not note it", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, {
    highlights: [mark("a", { note: "one" })],
    pins: [1, 2],
    tints: { 1: "red", 2: "red" },
  })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  clock.pass(1000)
  phone.highlights.set([mark("a", { note: "two", updatedAt: clock.now() })])
  phone.pins.set([1])
  phone.tints.set({ 1: "blue" })
  await phone.sync()
  const { cursor } = tablet.record
  tablet.beforeSave = (record) => {
    if (record.cursor !== cursor) {
      throw new DOMException("Full", "QuotaExceededError")
    }
  }
  await assert.rejects(tablet.sync(), { name: "QuotaExceededError" })
  assert.deepEqual(tablet.tints.get(), { 1: "blue" }, "it is shown, and not noted")
  clock.pass(1000)
  phone.highlights.set([mark("a", { note: "three", updatedAt: clock.now() })])
  phone.pins.set([1, 2])
  phone.tints.set({ 1: "green", 2: "teal" })
  await phone.sync()
  clock.pass(1000)
  tablet.note()
  tablet.beforeSave = () => {}
  await syncAll(tablet, phone)
  for (const device of [tablet, phone]) {
    assert.equal(device.highlights.get()[0].note, "two\n\nthree", "of two notes none is dropped")
    assert.deepEqual(device.pins.get(), [1, 2])
    assert.deepEqual(device.tints.get(), { 1: "green", 2: "teal" })
  }
})

test("a deletion the server forgot still reaches a device that was away", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now, pageItems: 2 })
  const phone = createDevice(server, clock, {
    highlights: [mark("a"), mark("b"), mark("c")],
    tints: { 1: "red", 2: "red", 3: "red", 4: "red" },
  })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  clock.pass(1000)
  phone.highlights.set([mark("c", { note: "new", updatedAt: clock.now() })])
  phone.tints.set({ 3: "pink", 4: "red" })
  await phone.sync()
  server.forgetDeletions()
  tablet.highlights.set([
    mark("a"),
    mark("b", { note: "mine", updatedAt: clock.now() }),
    mark("c"),
    mark("d"),
  ])
  tablet.tints.set({ 1: "red", 2: "blue", 3: "red", 4: "red", 5: "teal" })
  tablet.note()
  await syncAll(tablet, phone)
  for (const device of [tablet, phone]) {
    assert.deepEqual(
      device.highlights
        .get()
        .map(({ id, note }) => `${id} ${note}`)
        .toSorted(),
      ["b mine", "c new", "d "],
      "what was changed here since stays",
    )
    assert.deepEqual(device.tints.get(), { 2: "blue", 3: "pink", 4: "red", 5: "teal" })
  }
})

test("what a restored server does not have is not taken for deleted", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { tints: { 1: "red" } })
  const tablet = createDevice(server, clock)
  await syncAll(phone, tablet)
  const copy = server.copy()
  phone.tints.set({ 1: "red", 2: "red" })
  await syncAll(phone, tablet)
  server.restore(copy)
  server.forgetDeletions()
  await syncAll(tablet, phone)
  assert.deepEqual(phone.tints.get(), { 1: "red", 2: "red" })
  assert.deepEqual(tablet.tints.get(), { 1: "red", 2: "red" })
})

test("a refusal meant for an earlier exchange does not stop a later one", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { pins: [1] })
  await phone.sync()
  server.answer("/v1/choices/reset", {})
  const other = createDevice(server, clock, { pins: [1] })
  await other.sync()
  phone.beforeAnswer = () => {
    phone.record = other.record // turned off and on again while the old request was on its way
  }
  assert.equal(await phone.sync(), "stopped")
  assert.deepEqual(phone.record, other.record)
})

const words = (prefix, count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    kind: "word",
    term: `${prefix}${index}`,
    createdAt: START,
    expiresAt: null,
  }))

test("mutes that do not fit here are said not to fit, and none is dropped for them", async () => {
  const clock = createClock()
  const server = createChoicesServer({ now: clock.now })
  const phone = createDevice(server, clock, { mutes: words("a", 150) })
  const tablet = createDevice(server, clock, { mutes: words("b", 100) })
  await syncAll(phone, tablet)
  assert.equal(tablet.mutes.get().length, 100)
  assert.equal(tablet.record.isShort, true)
  await phone.sync()
  assert.equal(phone.mutes.get().length, 150)
  assert.equal(phone.record.isShort, true)
  assert.equal(Object.keys(server.values).length, 250)
})

test("an answer that makes no sense changes nothing", async () => {
  const clock = createClock()
  const phone = createDevice({ answer: () => ({ status: 200, answer: { items: "?" } }) }, clock, {
    pins: [1],
  })
  await assert.rejects(phone.sync(), TypeError)
  assert.deepEqual(phone.pins.get(), [1])
  assert.equal(phone.record.joined, false)
})

// mulberry32, so that a failure can be repeated from its seed.
const createRandom = (seed) => {
  let state = seed

  return (limit) => {
    state = Math.trunc(state + 0x6d_2b_79_f5) % 4_294_967_296
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * limit)
  }
}

const without = (list, index) => list.filter((_, place) => place !== index)

/** The app usually sees a change at once; not when it was closed right after. */
const doSomething = (device, actions, random) => {
  actions[random(actions.length)]()
  if (random(4) > 0) {
    device.note()
  }
}

test("whatever three devices do, in any order and with answers lost, they end up showing the same", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = createRandom(seed)
    const clock = createClock()
    const server = createChoicesServer({ now: clock.now, pageItems: 1 + random(6) })
    const devices = [0, 1, 2].map((index) =>
      createDevice(server, clock, {
        pins: [1 + index],
        tints: { 1: ["red", "blue", "green"][index] },
        highlights: [mark("old", { note: `old ${index}`, updatedAt: START - index })],
      }),
    )
    let made = 0
    for (let step = 0; step < 40; step += 1) {
      const device = devices[random(3)]
      const { highlights, home, mutes, pins, tints, views } = device
      clock.pass(1 + random(DAY / 4))
      const id = `h${random(4)}`
      const actions = [
        () => pins.set([...new Set([...pins.get(), 1 + random(6)])]),
        () => pins.set(without(pins.get(), random(pins.get().length + 1))),
        () => tints.set({ ...tints.get(), [1 + random(3)]: ["red", "teal", "off"][random(3)] }),
        () => tints.set({}),
        () => home.set({ sources: { [1 + random(3)]: random(2) ? 1 : -1 }, categories: {} }),
        () => mute(mutes, `word${random(3)}`, clock.now(), ["day", "week", "forever"][random(3)]),
        () => mutes.set(without(mutes.get(), random(mutes.get().length + 1))),
        () => {
          made += 1
          views.set([...views.get(), view(`v${seed}-${made}`, `name${random(4)}`)])
        },
        () => views.set(views.get().toReversed()),
        () => views.set(without(views.get(), random(views.get().length + 1))),
        () => {
          const note = `note ${step}`
          const rest = highlights.get().filter((item) => item.id !== id)
          highlights.set([...rest, mark(id, { note, updatedAt: clock.now() })])
        },
        () => highlights.set(highlights.get().filter((item) => item.id !== id)),
      ]
      doSomething(device, actions, random)
      if (random(3) === 0) {
        const isLost = random(3) === 0
        let changesMeanwhile = random(3)
        let saves = random(3) === 0 ? random(6) : Infinity
        device.beforeAnswer = () => {
          if (isLost) {
            throw new TypeError("network")
          }
          if (changesMeanwhile > 0) {
            changesMeanwhile -= 1
            clock.pass(1000)
            doSomething(device, actions, random)
          }
        }
        device.beforeSave = () => {
          saves -= 1
          if (saves < 0) {
            throw new TypeError("no room")
          }
        }
        await device
          .sync()
          .catch((error) => assert.match(error.message, /^(?:network|no room)$/u, `seed ${seed}`))
        device.beforeAnswer = () => {}
        device.beforeSave = () => {}
      }
      if (random(20) === 0) {
        server.forgetDeletions()
      }
    }
    await syncAll(...devices, ...devices, ...devices)
    const shown = devices.map((device) => ({
      highlights: device.highlights.get().toSorted((a, b) => a.id.localeCompare(b.id)),
      home: device.home.get(),
      mutes: device.mutes
        .get()
        .filter(({ expiresAt }) => expiresAt === null || expiresAt > clock.now())
        .map(({ expiresAt, term }) => `${term} ${expiresAt}`)
        .toSorted(),
      pins: device.pins.get(),
      tints: device.tints.get(),
      views: device.views.get(),
    }))
    assert.deepEqual(shown[1], shown[0], `seed ${seed}`)
    assert.deepEqual(shown[2], shown[0], `seed ${seed}`)
    server.requests.length = 0
    await syncAll(...devices)
    assert.ok(
      server.requests.every(({ body }) => body.changes.length === 0),
      `seed ${seed}: still sending`,
    )
  }
})

test("the last thing the reader did to an item is what every device ends up with", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = createRandom(seed)
    const clock = createClock()
    const server = createChoicesServer({ now: clock.now, pageItems: 1 + random(6) })
    const first = ["a", "b", "c"].map((id) => view(id))
    const devices = [first, [], []].map((views) => createDevice(server, clock, { views }))
    await syncAll(...devices)
    const last = new Map(first.map(({ id, name }) => [id, name]))
    for (let step = 0; step < 30; step += 1) {
      const device = devices[random(3)]
      const shown = device.views.get()
      clock.pass(1000)
      const id = ["a", "b", "c", "d"][random(4)]
      const rest = shown.filter((item) => item.id !== id)
      // Made and deleted here before it ever left is as if it had never been.
      const isKnown = device.record.seen[id]?.[1] || device.record.sent[id]
      if (random(4) > 0) {
        device.views.set([...rest, view(id, `name ${step}`)])
        last.set(id, `name ${step}`)
      } else if (rest.length < shown.length && isKnown) {
        device.views.set(rest)
        last.delete(id)
      }
      device.note()
      if (random(3) === 0) {
        const isLost = random(3) === 0
        device.beforeAnswer = () => {
          if (isLost) {
            throw new TypeError("network")
          }
        }
        await device.sync().catch((error) => assert.equal(error.message, "network", `seed ${seed}`))
        device.beforeAnswer = () => {}
      }
    }
    clock.pass(DAY)
    await syncAll(...devices, ...devices)
    for (const device of devices) {
      assert.deepEqual(
        new Map(device.views.get().map(({ id, name }) => [id, name])),
        new Map([...last].toSorted()),
        `seed ${seed}`,
      )
    }
  }
})

test("a stored record of another account is not this one's; a damaged one joins again", () => {
  const record = { ...createChoicesRecord(ACCOUNT), epoch: "e", cursor: 4, joined: true }
  assert.equal(sanitizeChoicesRecord(record, "other"), null)
  assert.equal(sanitizeChoicesRecord(null, ACCOUNT), null)
  assert.deepEqual(sanitizeChoicesRecord(record, ACCOUNT), record)
  assert.deepEqual(
    sanitizeChoicesRecord({ ...record, seen: { "pin|1": ["x"] } }, ACCOUNT),
    createChoicesRecord(ACCOUNT),
  )
})

test("the fingerprint tells values apart and nothing from something", () => {
  assert.equal(fingerprint(), "")
  assert.notEqual(fingerprint(1), fingerprint(-1))
  assert.notEqual(fingerprint({ note: "a" }), fingerprint({ note: "b" }))
  assert.equal(fingerprint([1, 2]), fingerprint([1, 2]))
})
