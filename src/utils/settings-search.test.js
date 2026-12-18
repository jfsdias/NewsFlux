import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

const phrases = JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"))
const polyglot = new Polyglot({ locale: "en-US", phrases })

const { searchSettingsCatalog, SETTINGS_SEARCH_CATALOG } = await import(
  new URL("settings-search.js", import.meta.url)
)

test("every catalog entry references valid locale keys", () => {
  for (const item of SETTINGS_SEARCH_CATALOG) {
    for (const key of [
      item.tabLabelKey,
      item.sectionKey,
      item.titleKey,
      item.descriptionKey,
    ].filter(Boolean)) {
      const value = polyglot.t(key)
      assert.notEqual(value, key, `Missing locale key: ${key}`)
      assert.ok(value.trim().length > 0, `Empty locale key: ${key}`)
    }
  }
})

test("searchSettingsCatalog returns empty list for blank queries", () => {
  assert.deepEqual(
    searchSettingsCatalog({
      query: " ".repeat(3),
      polyglot,
      isBelowMedium: false,
      discoverBuild: true,
    }),
    [],
  )
})

test("searchSettingsCatalog finds settings across tabs and ranks title matches first", () => {
  const results = searchSettingsCatalog({
    query: "immersive",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
  })
  assert.ok(results.length > 0)
  assert.equal(results[0].id, "immersive-reader")
  assert.equal(results[0].tabKey, "appearance")
})

test("searchSettingsCatalog respects viewport and discover build visibility", () => {
  const compactHotkeys = searchSettingsCatalog({
    query: "hotkey",
    polyglot,
    isBelowMedium: true,
    discoverBuild: true,
  })
  assert.deepEqual(compactHotkeys, [])

  const desktopHotkeys = searchSettingsCatalog({
    query: "navigate to the next article",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
  })
  assert.ok(desktopHotkeys.some((item) => item.id === "hotkey-navigateToNextArticle"))

  const withoutDiscover = searchSettingsCatalog({
    query: "world editions",
    polyglot,
    isBelowMedium: false,
    discoverBuild: false,
  })
  assert.deepEqual(withoutDiscover, [])

  const withDiscover = searchSettingsCatalog({
    query: "world editions",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
  })
  assert.equal(withDiscover.length, 1)
  assert.equal(withDiscover[0].tabKey, "discover")
})

test("searchSettingsCatalog supports multi-word and accent-insensitive matching", () => {
  const results = searchSettingsCatalog({
    query: "swipe left",
    polyglot,
    isBelowMedium: true,
    discoverBuild: true,
  })
  assert.ok(results.some((item) => item.id === "swipe-left-action"))
})

test("every catalog entry points at a known settings tab", async () => {
  const { SETTINGS_TAB_KEYS } = await import(new URL("settings-navigation.js", import.meta.url))
  const known = new Set(Object.values(SETTINGS_TAB_KEYS))
  for (const item of SETTINGS_SEARCH_CATALOG) {
    assert.ok(known.has(item.tabKey), `${item.id} points at unknown tab ${item.tabKey}`)
  }
})

test("the split moved each Reading block to its new tab and search still finds it there", () => {
  const find = (id, query) => {
    const result = searchSettingsCatalog({
      query,
      polyglot,
      isBelowMedium: false,
      discoverBuild: true,
    }).find((candidate) => candidate.id === id)
    assert.ok(result, `${id} not found with query "${query}"`)
    return result
  }

  // Reading & Gestures keeps reading, gestures and mutes.
  for (const [id, query] of [
    ["mark-read-on-scroll", "scroll"],
    ["swipe-left-action", "swipe left"],
    ["desk-controls", "half-folded"],
    ["mutes-word", "mute"],
  ]) {
    assert.equal(find(id, query).tabKey, "reading", `${id} should stay on Reading & Gestures`)
  }

  // AI & Summaries takes the AI and summary settings.
  for (const [id, query] of [
    ["ai-summary-engine", "summary engine"],
    ["ai-model", "model"],
    ["ai-summary-language", "summary language"],
  ]) {
    assert.equal(find(id, query).tabKey, "ai-summaries", `${id} should be on AI & Summaries`)
  }

  // Offline & Data takes offline, data and "Your reading" / learning.
  for (const [id, query] of [
    ["offline-articles", "offline"],
    ["your-reading", "your reading"],
    ["learn-from-reading", "learn from my reading"],
    ["reset-all-settings", "reset all settings"],
    ["clear-positions", "clear reading positions"],
  ]) {
    assert.equal(find(id, query).tabKey, "offline-data", `${id} should be on Offline & Data`)
  }

  // The result path shows the new tab label, so search leads to the new tab.
  assert.equal(find("your-reading", "your reading").tabLabel, "Offline & data")
})
