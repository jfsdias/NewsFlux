/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  EMPTY_HOME_PREFERENCES,
  getHomePreferences,
  hasHomePreferences,
  listHomePreferences,
  sanitizeHomePreferenceStorage,
  setHomePreferences,
  withHomePreference,
} from "./home-preferences.js"

const EMPTY_STORAGE = { version: 1, accounts: [] }
const account = (key, sources, categories = {}) => ({ key, preferences: { sources, categories } })

test("storage that cannot be read is empty, never an error", () => {
  for (const value of [
    null,
    undefined,
    "text",
    [],
    {},
    { version: 2, accounts: [account("a", { 1: 1 })] },
    { version: 1, accounts: {} },
    { version: 1, accounts: [null, 4, "a", {}, { key: "a" }, { key: "", preferences: {} }] },
  ]) {
    assert.deepEqual(sanitizeHomePreferenceStorage(value), EMPTY_STORAGE)
  }
})

test("only whole ids with more or less are kept", () => {
  const { accounts } = sanitizeHomePreferenceStorage({
    version: 1,
    accounts: [
      account(
        "a",
        { 1: 1, 2: -1, 3: 0, 4: 2, 5: "1", 6: null, 0: 1, "-7": 1, 1.5: 1, x: 1, "": 1 },
        { 9: -1, __proto__: { 10: 1 }, constructor: 1 },
      ),
      // Nothing readable in this one: a list is not a set of choices.
      account("b", [1, -1], "text"),
    ],
  })
  assert.deepEqual(accounts, [account("a", { 1: 1, 2: -1 }, { 9: -1 })])
})

test("the first of two records of one account counts, and an empty one is dropped", () => {
  assert.deepEqual(
    sanitizeHomePreferenceStorage({
      version: 1,
      accounts: [account("a", {}), account("a", { 1: 1 }), account("a", { 2: 1 })],
    }).accounts,
    [account("a", { 1: 1 })],
  )
})

test("each account reads and changes its own choices", () => {
  const first = setHomePreferences(EMPTY_STORAGE, "a", { sources: { 1: 1 }, categories: {} })
  const both = setHomePreferences(first, "b", { sources: { 1: -1 }, categories: { 2: 1 } })
  assert.deepEqual(getHomePreferences(both, "a").sources, { 1: 1 })
  assert.deepEqual(getHomePreferences(both, "b").sources, { 1: -1 })
  assert.equal(getHomePreferences(both, "c"), EMPTY_HOME_PREFERENCES)
  assert.equal(getHomePreferences(both, ""), EMPTY_HOME_PREFERENCES)

  const cleared = setHomePreferences(both, "a", EMPTY_HOME_PREFERENCES)
  assert.deepEqual(cleared.accounts, [account("b", { 1: -1 }, { 2: 1 })])
})

test("reading twice gives the same object, so Essentials is not ranked again for nothing", () => {
  const storage = setHomePreferences(EMPTY_STORAGE, "a", { sources: { 1: 1 }, categories: {} })
  assert.equal(getHomePreferences(storage, "a"), getHomePreferences(storage, "a"))
})

test("a choice is set, turned around and taken away without touching the others", () => {
  const more = withHomePreference(EMPTY_HOME_PREFERENCES, "sources", "1", 1)
  const both = withHomePreference(more, "categories", "1", -1)
  assert.deepEqual(both, { sources: { 1: 1 }, categories: { 1: -1 } })
  assert.deepEqual(withHomePreference(both, "sources", "1", -1), {
    sources: { 1: -1 },
    categories: { 1: -1 },
  })
  const without = withHomePreference(both, "sources", "1", 0)
  assert.deepEqual(without, { sources: {}, categories: { 1: -1 } })
  assert.equal(hasHomePreferences(without), true)
  assert.equal(hasHomePreferences(withHomePreference(without, "categories", "1", 0)), false)
  assert.deepEqual(EMPTY_HOME_PREFERENCES, { sources: {}, categories: {} })
})

test("the rows follow the catalog, sources first, and skip what no longer exists", () => {
  const rows = listHomePreferences(
    { sources: { 1: -1, 3: 1, 99: 1 }, categories: { 3: 1 } },
    {
      sources: [
        { id: 3, title: "Alfa" },
        { id: 2, title: "Beta" },
        { id: 1, title: "Gama" },
      ],
      categories: [{ id: 3, title: "Mundo" }],
    },
  )
  assert.deepEqual(rows, [
    { kind: "sources", id: "3", name: "Alfa", value: 1 },
    { kind: "sources", id: "1", name: "Gama", value: -1 },
    { kind: "categories", id: "3", name: "Mundo", value: 1 },
  ])
})
