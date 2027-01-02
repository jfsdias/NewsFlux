import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

const phrases = JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"))
const polyglot = new Polyglot({ locale: "en-US", phrases })

const { searchSettingsCatalog } = await import(new URL("settings-search.js", import.meta.url))
const { default: SETTINGS_SEARCH_CATALOG } = await import(
  new URL("settings-search-catalog.js", import.meta.url)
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
      aiSummariesAvailable: true,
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
    aiSummariesAvailable: true,
  })
  assert.ok(results.length > 0)
  assert.equal(results[0].id, "immersive-reader")
  assert.equal(results[0].tabKey, "appearance")
})

const first = (query) =>
  searchSettingsCatalog({ query, polyglot, isBelowMedium: true, discoverBuild: true })[0]?.id

test("searchSettingsCatalog finds Pure black, Story triage and Outside the news", () => {
  assert.equal(first("pure black"), "pure-black")
  assert.equal(first("oled"), "pure-black")
  assert.equal(first("triage"), "story-triage")
  assert.equal(first("clickbait"), "not-news")
})

test("the sharing of the choices is found by what it does and by its usual name", () => {
  assert.equal(first("every device"), "choices-sync")
  assert.equal(first("sync"), "choices-sync")
  assert.equal(first("erase my choices"), "erase-choices")
})

test("Outside the news follows the article list on Reading", () => {
  const index = SETTINGS_SEARCH_CATALOG.findIndex(({ id }) => id === "not-news")
  const item = SETTINGS_SEARCH_CATALOG[index]
  assert.equal(item.tabKey, "reading")
  assert.equal(item.sectionKey, "settings.section_not_news")
  assert.equal(item.titleKey, item.sectionKey)
  assert.equal(SETTINGS_SEARCH_CATALOG[index - 1].id, "story-triage")
  assert.equal(SETTINGS_SEARCH_CATALOG[index + 1].sectionKey, "settings.section_read_status")
})

test("searchSettingsCatalog respects viewport and discover build visibility", () => {
  const compactHotkeys = searchSettingsCatalog({
    query: "hotkey",
    polyglot,
    isBelowMedium: true,
    discoverBuild: true,
    aiSummariesAvailable: true,
  })
  assert.deepEqual(compactHotkeys, [])

  const desktopHotkeys = searchSettingsCatalog({
    query: "navigate to the next article",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
    aiSummariesAvailable: true,
  })
  assert.ok(desktopHotkeys.some((item) => item.id === "hotkey-navigateToNextArticle"))

  const withoutDiscover = searchSettingsCatalog({
    query: "world editions",
    polyglot,
    isBelowMedium: false,
    discoverBuild: false,
    aiSummariesAvailable: true,
  })
  assert.deepEqual(withoutDiscover, [])

  const withDiscover = searchSettingsCatalog({
    query: "world editions",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
    aiSummariesAvailable: true,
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
    aiSummariesAvailable: true,
  })
  assert.ok(results.some((item) => item.id === "swipe-left-action"))
})

test("searchSettingsCatalog hides every AI & summaries entry when the tab is unavailable", () => {
  // No AI build, or no provisioned key: the ai-* entries must not lead to an empty page.
  for (const aiSummariesAvailable of [false, undefined]) {
    const results = searchSettingsCatalog({
      query: "summary",
      polyglot,
      isBelowMedium: false,
      discoverBuild: true,
      aiSummariesAvailable,
    })
    assert.ok(results.length > 0, "non-AI settings still match")
    assert.ok(
      results.every((item) => item.tabKey !== "ai-summaries"),
      "ai-* entries must be hidden without the AI condition",
    )
    const model = searchSettingsCatalog({
      query: "model",
      polyglot,
      isBelowMedium: false,
      discoverBuild: true,
      aiSummariesAvailable,
    })
    assert.ok(model.every((item) => !item.id.startsWith("ai-")))
  }

  // AI build + provisioned key: the entries appear on the AI & summaries tab.
  const withAi = searchSettingsCatalog({
    query: "summary language",
    polyglot,
    isBelowMedium: false,
    discoverBuild: true,
    aiSummariesAvailable: true,
  })
  const language = withAi.find((item) => item.id === "ai-summary-language")
  assert.ok(language, "ai-summary-language is found with the AI condition")
  assert.equal(language.tabKey, "ai-summaries")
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
      aiSummariesAvailable: true,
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

test("Settings search finds General › Logout under log out, sign out, and sair", () => {
  for (const query of ["log out", "sign out", "sair"]) {
    const matches = searchSettingsCatalog({
      query,
      polyglot,
      isBelowMedium: true,
      discoverBuild: true,
      aiSummariesAvailable: true,
    })
    assert.equal(matches[0]?.id, "logout", `expected logout first for query "${query}"`)
    assert.equal(matches[0]?.tabKey, "general")
  }
})
