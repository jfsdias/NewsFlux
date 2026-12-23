/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  PANORAMA_SCOPES,
  panoramaScopeByFeed,
  sanitizePanoramaScopes,
  storyScope,
  withFolderScope,
} from "./panorama-scopes.js"

// Feed 1 and 2 in folder 1, feed 3 in folder 2, feed 4 in folder 3, feed 5 in folder 4.
const feedsById = new Map(
  [1, 1, 2, 3, 4].map((categoryId, index) => [
    String(index + 1),
    { id: index + 1, category: { id: categoryId } },
  ]),
)
const member = (feedId, siteUrl = `https://site${feedId}.test`) => ({ feedId, siteUrl })

test("sanitizePanoramaScopes keeps folder ids with a known scope, and a valid value as it is", () => {
  const valid = { 1: "local", 20: "world" }
  assert.equal(sanitizePanoramaScopes(valid), valid)
  const empty = {}
  assert.equal(sanitizePanoramaScopes(empty, { 1: "local" }), empty)
  assert.deepEqual(
    sanitizePanoramaScopes({ 1: "local", 2: "galaxy", 0: "local", "-3": "world", name: "local" }),
    { 1: "local" },
  )
  const fallback = {}
  for (const wrong of [null, undefined, "local", 3, ["local"]]) {
    assert.equal(sanitizePanoramaScopes(wrong, fallback), fallback)
  }
})

test("withFolderScope marks, changes and unmarks one folder without touching its input", () => {
  const start = Object.freeze({ 1: "local" })
  assert.deepEqual(withFolderScope(start, 2, "world"), { 1: "local", 2: "world" })
  assert.deepEqual(withFolderScope(start, 1, "national"), { 1: "national" })
  assert.deepEqual(withFolderScope(start, 1, null), {})
  assert.deepEqual(withFolderScope(start, 9, null), { 1: "local" })
})

test("panoramaScopeByFeed: the feeds of marked folders, null when no feed has one", () => {
  assert.deepEqual(
    [...panoramaScopeByFeed(feedsById, { 1: "local", 3: "world" })],
    [
      ["1", "local"],
      ["2", "local"],
      ["4", "world"],
    ],
  )
  assert.equal(panoramaScopeByFeed(feedsById, {}), null)
  // A folder that is gone (or hidden: its feeds are not in the map) splits nothing.
  assert.equal(panoramaScopeByFeed(feedsById, { 99: "local" }), null)
})

test("storyScope: the scope with the most distinct outlets", () => {
  const scopeByFeed = panoramaScopeByFeed(feedsById, { 1: "world", 2: "local", 3: "national" })
  assert.equal(storyScope([member(1), member(2), member(3)], scopeByFeed), "world")
  // Two feeds of one site are one outlet: one to one, and the tie goes to the nearer scope.
  const site = "https://one.test"
  assert.equal(storyScope([member(1, site), member(2, site), member(3)], scopeByFeed), "local")
  assert.equal(storyScope([member(1), member(4)], scopeByFeed), "national")
  assert.deepEqual(PANORAMA_SCOPES, ["local", "national", "world"])
})

test("storyScope: unmarked folders do not count, and alone they give no scope", () => {
  const scopeByFeed = panoramaScopeByFeed(feedsById, { 3: "world" })
  assert.equal(storyScope([member(1), member(2), member(4)], scopeByFeed), "world")
  assert.equal(storyScope([member(1), member(2), member(3)], scopeByFeed), null)
  assert.equal(storyScope([], scopeByFeed), null)
})
