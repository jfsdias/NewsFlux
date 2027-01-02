/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { readWindowSegments, setNativeFold } from "../utils/book-fold.js" // eslint-disable-line import/no-relative-parent-imports

import { connectBridge } from "./bridge.js"
import { describePlace, placeToResume, resumePlace } from "./last-place.js"
import { safeLaunchAction, safeLaunchRoute } from "./launch.js"
import phonePicture from "./pictures.js"
import { openedSource, quickSources, withOpened } from "./recent-sources.js"
import { gatedFetch } from "./runtime.js"
import { buildSnapshot, patchSnapshot } from "./snapshot.js"
import buildSources from "./sources.js"

const base = new URL("https://reader.invalid/")

test("a launch opens only the reader's own places", () => {
  for (const route of [
    "/",
    "/catch-up",
    "/starred",
    "/all",
    "/sources",
    "/entry/42",
    "/feed/7",
    "/feed/7/entry/42",
  ]) {
    assert.equal(safeLaunchRoute(route), route)
  }
  assert.equal(safeLaunchRoute(""), "")
  assert.equal(
    safeLaunchRoute("/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed&extra=1"),
    "/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed",
  )
  // The share's title travels with the address, cut like the reader cuts it.
  assert.equal(
    safeLaunchRoute("/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed&title=A%20shared%20page"),
    "/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed&title=A+shared+page",
  )
  assert.equal(
    safeLaunchRoute("/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed&title="),
    "/subscribe?url=https%3A%2F%2Fa.invalid%2Ffeed",
  )
  assert.equal(safeLaunchRoute("/subscribe?title=only"), "/")
  // A long address and a title of 300 emoji, 12 characters each once encoded, still open.
  const longShare = new URLSearchParams({
    url: `https://a.invalid/${"b".repeat(2000)}`,
    title: "😀".repeat(300),
  })
  assert.equal(safeLaunchRoute(`/subscribe?${longShare}`), `/subscribe?${longShare}`)
  assert.equal(safeLaunchRoute("/all?search=caf%C3%A9"), "/all?search=caf%C3%A9")
  for (const route of [
    "//evil.invalid",
    "https://evil.invalid/",
    "/entry/0",
    "/entry/1/../../settings",
    "/feed/0",
    "/feed/7/entry/",
    "/feed/7/entry/42/edit",
    "/feed/7/settings",
    "/settings",
    "/subscribe",
    "/all?search=",
    "/all?search=a?b",
  ]) {
    assert.equal(safeLaunchRoute(route), "/")
  }
  assert.equal(safeLaunchRoute(null), "")
  assert.equal(safeLaunchAction("listen"), "listen")
  assert.equal(safeLaunchAction("delete"), "")
})

test("the phone is offered the visible sources, in the reader's order", () => {
  const feeds = [
    { id: 3, title: " Folha ", category: { id: 1, title: "Brasil" } },
    { id: 1, title: "Hidden", category: { id: 1, title: "Brasil" } },
    { id: 2, title: "Loose", category: null },
    { id: 4, title: "  ", category: { id: 1, title: "Brasil" } },
  ]
  assert.deepEqual(buildSources(feeds, new Set([1])), [
    { id: 3, title: "Folha", category: "Brasil" },
    { id: 2, title: "Loose", category: "" },
  ])
  const many = Array.from({ length: 2100 }, (_, index) => ({ id: index + 1, title: "Source" }))
  assert.equal(buildSources(many).length, 2000)
})

test("a story left open a moment ago opens again over its list", () => {
  const now = 1_800_000_000_000
  const minute = 60_000
  const after = (route, minutes) => placeToResume(describePlace(route, now), now + minutes * minute)
  assert.deepEqual(after("/feed/7/entry/42", 5), { list: "/feed/7", route: "/feed/7/entry/42" })
  assert.deepEqual(after("/entry/42", 59), { list: "/", route: "/entry/42" })
  assert.deepEqual(after("/catch-up/entry/42", 0).list, "/catch-up")
  assert.equal(after("/entry/42", 60), null)
  // The clock went back.
  assert.equal(after("/entry/42", -1), null)
  for (const route of ["/", "/feed/7", "/settings", "/feed/0/entry/42", "/x/entry/42"]) {
    assert.equal(describePlace(route, now), "")
    assert.equal(placeToResume(JSON.stringify({ route, at: now }), now), null)
  }
  for (const stored of ["", "null", "{}", "nonsense", '{"route":"/entry/1"}']) {
    assert.equal(placeToResume(stored, now), null)
  }
})

test("a launch wins over the story left open, whenever it arrives", async () => {
  const place = { list: "/feed/7", route: "/feed/7/entry/42" }
  const run = async (overruledFrom) => {
    const opened = []
    await resumePlace(place, {
      navigate: async (to) => opened.push(to),
      overruled: () => opened.length >= overruledFrom,
    })
    return opened
  }
  assert.deepEqual(await run(Infinity), ["/feed/7", "/feed/7/entry/42"])
  assert.deepEqual(await run(0), [])
  assert.deepEqual(await run(1), ["/feed/7"])
  await resumePlace(null, { navigate: assert.fail, overruled: () => false })
})

test("the icon's menu offers the sources opened last that the reader still has", () => {
  assert.equal(openedSource("/feed/7"), 7)
  assert.equal(openedSource("/feed/7/entry/42"), 7)
  for (const path of ["/", "/feed/", "/feed/0", "/feed/7x", "/entry/42", "/category/7"]) {
    assert.equal(openedSource(path), null)
  }
  let opened = []
  for (const id of [1, 2, 3, 2, 4]) {
    opened = withOpened(opened, id)
  }
  assert.deepEqual(opened, [4, 2, 3, 1])
  const sources = [1, 2, 3].map((id) => ({ id, title: `Source ${id}`, category: "" }))
  assert.deepEqual(
    quickSources(opened, sources).map(({ id }) => id),
    [2, 3, 1],
  )
  assert.deepEqual(quickSources([9], sources), [])
})

test("services go through the phone's bridge with method, headers and body", async () => {
  const asked = []
  const request = gatedFetch(
    () => assert.fail("must not use the page's network"),
    base,
    (options) => {
      asked.push(options)
      return Promise.resolve({
        status: 201,
        headers: { "content-type": "application/json" },
        body: '{"ok":true}',
      })
    },
  )
  const response = await request("/api/ai/v1/x?y=1", {
    method: "POST",
    headers: { "X-Test": "1" },
    body: "{}",
  })
  assert.equal(response.status, 201)
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal(asked[0].path, "/api/ai/v1/x?y=1")
  assert.equal(asked[0].method, "POST")
  assert.equal(asked[0].headers["x-test"], "1")
  assert.equal(asked[0].body, "{}")
})

test("an aborted service request rejects at once and a failure looks like no answer", async () => {
  const controller = new AbortController()
  const pending = gatedFetch(
    fetch,
    base,
    () => new Promise(() => {}),
  )("/api/ai/v1/x", {
    signal: controller.signal,
  })
  setTimeout(() => controller.abort(), 5)
  await assert.rejects(pending, { name: "AbortError" })
  const failing = gatedFetch(fetch, base, () => Promise.reject(new Error("offline")))
  await assert.rejects(failing("/api/ai/v1/x"), { name: "TypeError" })
})

const entry = (id, options = {}) => ({
  id,
  title: `Story ${id}`,
  status: "unread",
  starred: false,
  published_at: `2026-12-${String(id).padStart(2, "0")}T10:00:00Z`,
  url: "https://news.invalid/story",
  content: "<p>Body</p>",
  feed: { id: 7, title: "Source" },
  ...options,
})

test("the snapshot keeps Home's order for Essentials and the newest unread first for Latest", () => {
  const snapshot = buildSnapshot({
    essentials: [entry(3), entry(1, { status: "read" })],
    entries: [entry(1, { status: "read" }), entry(2), entry(5, { title: "" }), entry(4)],
    unread: 12,
    now: 0,
    toText: () => " Body \n text ",
  })
  assert.deepEqual(
    snapshot.essentials.map(({ id, read }) => [id, read]),
    [
      [3, false],
      [1, true],
    ],
  )
  assert.deepEqual(
    snapshot.latest.map(({ id }) => id),
    [4, 2],
  )
  assert.equal(snapshot.unread, 12)
  assert.equal(snapshot.essentials[0].excerpt, "Body text")
  assert.equal(snapshot.essentials[0].source, "Source")
})

test("only safe addresses and short excerpts reach the widgets", () => {
  const [story] = buildSnapshot({
    essentials: [
      entry(1, { url: "javascript:alert(1)", coverSource: "https://user:pass@img.invalid/a.jpg" }),
    ],
    entries: [],
    unread: Number.NaN,
    toText: () => "word ".repeat(400),
  }).essentials
  assert.equal(story.url, "")
  assert.equal(story.image, "")
  assert.ok(story.excerpt.length <= 600)
  assert.match(story.excerpt, /word…$/u)
})

test("a change in the reader updates the snapshot, and nothing else does", () => {
  const snapshot = buildSnapshot({
    essentials: [entry(1)],
    entries: [entry(1), entry(2)],
    unread: 2,
  })
  const next = patchSnapshot(snapshot, { changes: new Map([[1, { read: true }]]), unread: 1 })
  assert.equal(next.essentials[0].read, true)
  assert.deepEqual(
    next.latest.map(({ id }) => id),
    [2],
  )
  assert.equal(next.unread, 1)
  assert.equal(
    patchSnapshot(snapshot, { changes: new Map([[9, { read: true }]]), unread: 2 }),
    null,
  )
})

test("only a half-open fold inside the window splits the page", () => {
  const win = { innerWidth: 616, innerHeight: 816 }
  const bounds = { left: 308, right: 308, top: 0, bottom: 816 }
  assert.equal(setNativeFold({ posture: "flat", axis: "vertical", bounds }), false)
  assert.equal(readWindowSegments(win), null)
  assert.equal(setNativeFold({ posture: "half-opened", axis: "vertical", bounds }), true)
  assert.deepEqual(readWindowSegments(win), {
    segments: [
      { x: 0, y: 0, width: 308, height: 816 },
      { x: 308, y: 0, width: 308, height: 816 },
    ],
    synthetic: false,
  })
  setNativeFold({
    posture: "half-opened",
    axis: "horizontal",
    bounds: { left: 0, right: 816, top: 300, bottom: 316 },
  })
  assert.deepEqual(
    readWindowSegments({ innerWidth: 816, innerHeight: 616 }).segments.map(({ y, height }) => [
      y,
      height,
    ]),
    [
      [0, 300],
      [316, 300],
    ],
  )
  assert.equal(setNativeFold(null), true)
  assert.equal(readWindowSegments(win), null)
})

test("on the iPhone the app itself, not Capacitor, answers for notifications", () => {
  // Capacitor's own handler shows nothing while the app is open and ignores every tap and button.
  const file = new URL("../../native/capacitor.config.json", import.meta.url)
  const { ios } = JSON.parse(readFileSync(file, "utf8"))
  assert.equal(ios.handleApplicationNotifications, false)
})

test("the phone reads a picture that the page may not", async (t) => {
  const asked = []
  t.after(() => connectBridge(null))
  connectBridge({
    fetchImage: async (options) => {
      asked.push(options)
      if (options.kept) {
        throw new Error("UNAVAILABLE")
      }
      return { type: "image/png", data: btoa("\u0089PNG\u00FF") }
    },
  })
  const url = "https://site.invalid/a.png"
  const response = await phonePicture(url)
  assert.equal(response.ok, true)
  assert.equal(response.headers.get("content-type"), "image/png")
  assert.deepEqual(
    [...new Uint8Array(await response.arrayBuffer())],
    [0x89, 0x50, 0x4e, 0x47, 0xff],
  )
  await assert.rejects(phonePicture(url, { kept: true }), TypeError)
  assert.deepEqual(asked, [
    { url, kept: false },
    { url, kept: true },
  ])
})

test("a picture the phone does not answer for does not hold the sync", async (t) => {
  t.after(() => connectBridge(null))
  connectBridge({ fetchImage: () => new Promise(() => {}) })
  const controller = new AbortController()
  const picture = phonePicture("https://site.invalid/a.png", { signal: controller.signal })
  controller.abort()
  await assert.rejects(picture, TypeError)
})
