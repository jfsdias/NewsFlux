/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  includesIgnoreCaseAndAccents,
  isSourcePinned,
  LIST_TITLE_PICKER_SEARCH_THRESHOLD,
  movePinnedSource,
  normalizeAccentFolded,
  orderPinnedSourcesAs,
  pinSource,
  resolvePinnedFeeds,
  sanitizePinnedSources,
  searchPickerDestinations,
  shouldShowPickerSearch,
  togglePinnedSource,
  unpinSource,
} from "./pinned-sources.js"

test("sanitizePinnedSources keeps unique positive integer feed ids and preserves valid identity", () => {
  const valid = [5, 12, 3]
  assert.equal(sanitizePinnedSources(valid), valid)

  const empty = []
  assert.equal(sanitizePinnedSources(empty, [1]), empty)

  assert.deepEqual(sanitizePinnedSources([5, 5, 0, -2, 1.5, "7", null, undefined, 9, 5]), [5, 9])

  const fallback = [1]
  for (const wrong of [null, undefined, "5", 5, { 0: 5 }]) {
    assert.equal(sanitizePinnedSources(wrong, fallback), fallback)
  }
})

test("pinSource, unpinSource, togglePinnedSource, and isSourcePinned keep pin order", () => {
  const initial = Object.freeze([4, 9])
  assert.equal(isSourcePinned(initial, 4), true)
  assert.equal(isSourcePinned(initial, 7), false)

  // Already pinned keeps input identity and order.
  assert.equal(pinSource(initial, 4), initial)
  assert.deepEqual(pinSource(initial, 7), [4, 9, 7])
  // Invalid ids do not mutate.
  assert.equal(pinSource(initial, 0), initial)
  assert.equal(pinSource(initial, -1), initial)
  assert.equal(pinSource(initial, "7"), initial)

  assert.deepEqual(unpinSource(initial, 4), [9])
  assert.equal(unpinSource(initial, 99), initial)

  assert.deepEqual(togglePinnedSource(initial, 7), [4, 9, 7])
  assert.deepEqual(togglePinnedSource(initial, 9), [4])
})

test("resolvePinnedFeeds preserves pinned order and skips missing or hidden feeds without removing them", () => {
  const setting = Object.freeze([30, 999, 10, 888])
  const visibleFeeds = [
    { id: 10, title: "Alpha", unreadCount: 2 },
    { id: 20, title: "Beta", unreadCount: 5 },
    { id: 30, title: "Gamma", unreadCount: 0 },
  ]

  const resolved = resolvePinnedFeeds(setting, visibleFeeds)
  assert.deepEqual(
    resolved.map((feed) => feed.id),
    [30, 10],
  )
  // Original setting array is untouched.
  assert.deepEqual(setting, [30, 999, 10, 888])
})

test("shouldShowPickerSearch triggers only when folders plus visible sources exceed 12", () => {
  assert.equal(LIST_TITLE_PICKER_SEARCH_THRESHOLD, 12)
  assert.equal(
    shouldShowPickerSearch(
      Array.from({ length: 4 }, () => ({})),
      Array.from({ length: 8 }, () => ({})),
    ),
    false,
  )
  assert.equal(
    shouldShowPickerSearch(
      Array.from({ length: 4 }, () => ({})),
      Array.from({ length: 9 }, () => ({})),
    ),
    true,
  )
})

test("accent- and case-insensitive matching finds accented names without altering case-sensitive structure", () => {
  assert.equal(normalizeAccentFolded("Política & Ciência"), "politica & ciencia")
  assert.equal(includesIgnoreCaseAndAccents("Política", "politica"), true)
  assert.equal(includesIgnoreCaseAndAccents("Épsilon Dev", "epsilon"), true)
  assert.equal(includesIgnoreCaseAndAccents("São Paulo", "SAO"), true)
  assert.equal(includesIgnoreCaseAndAccents("Economia", "política"), false)
})

test("searchPickerDestinations returns folders first, then sources (pinned first, then by name), matching source name only", () => {
  const categories = [
    { id: 1, title: "Política" },
    { id: 2, title: "Tecnologia" },
  ]
  const feeds = [
    { id: 101, title: "Zeta Política", category: { id: 2, title: "Tecnologia" } },
    { id: 102, title: "Alfa Tech", category: { id: 1, title: "Política" } },
    { id: 103, title: "Beta Política", category: { id: 2, title: "Tecnologia" } },
    { id: 104, title: "Política Hoje", category: { id: 1, title: "Política" } },
  ]

  const result = searchPickerDestinations({
    categories,
    feeds,
    pinnedIds: [101],
    query: "politica",
    language: "pt-BR",
  })

  // Folder "Política" matches; folder "Tecnologia" does not.
  assert.deepEqual(
    result.categories.map((category) => category.id),
    [1],
  )
  // "Alfa Tech" is in folder "Política" but its own name does not contain "politica", so it must NOT match.
  // Pinned source (101 Zeta Política) comes first, then remaining matches sorted by name (Beta Política, Política Hoje).
  assert.deepEqual(
    result.feeds.map((feed) => feed.id),
    [101, 103, 104],
  )
})

test("movePinnedSource swaps two neighbours on screen and leaves every other id in its slot", () => {
  const initial = Object.freeze([30, 999, 10, 888, 20])
  const movable = [30, 10, 20]

  for (const [feedId, direction] of [
    [30, -1],
    [20, 1],
    [777, 1],
  ]) {
    assert.equal(movePinnedSource(initial, feedId, direction, movable), initial)
  }
  assert.deepEqual(movePinnedSource(initial, 10, -1, movable), [10, 999, 30, 888, 20])
  assert.deepEqual(movePinnedSource(initial, 10, 1, movable), [30, 999, 20, 888, 10])
  // 10 was unpinned with the picker open: 30 goes past it.
  assert.deepEqual(movePinnedSource(initial, 30, 1, [30, 20]), [20, 999, 10, 888, 30])
})

test("orderPinnedSourcesAs writes the order on screen and keeps what is not on it", () => {
  assert.deepEqual(orderPinnedSourcesAs([30, 999, 10, 20], [10, 30, 20]), [10, 999, 30, 20])
  // Pinned since the picker opened (40), and unpinned in it (10).
  assert.deepEqual(orderPinnedSourcesAs([30, 20, 40], [20, 10, 30]), [20, 30, 40])
  // Unpinned and pinned again: last in the setting, still first on screen.
  assert.deepEqual(orderPinnedSourcesAs([20, 30, 10], [10, 30, 20]), [10, 30, 20])
  assert.deepEqual(orderPinnedSourcesAs([], [10]), [])
})
