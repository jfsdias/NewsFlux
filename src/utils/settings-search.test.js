import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"

import Polyglot from "node-polyglot"

const phrases = JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"))
const polyglot = new Polyglot({ locale: "en-US", phrases })

const { searchSettingsCatalog: search } = await import(
  new URL("settings-search.js", import.meta.url)
)
const { default: SETTINGS_SEARCH_CATALOG } = await import(
  new URL("settings-search-catalog.js", import.meta.url)
)

const context = {
  settings: {
    articleListLayout: "list",
    discoverEnabled: true,
    discoverRegions: ["WORLD"],
    enableSwipeGesture: true,
    immersiveReader: true,
  },
  serverAiReady: true,
}
const searchSettingsCatalog = (params) => search({ context, ...params })

test("every catalog entry references valid locale keys", () => {
  for (const item of SETTINGS_SEARCH_CATALOG) {
    for (const key of [item.sectionKey, item.titleKey, item.descriptionKey].filter(Boolean)) {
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
  assert.equal(results[0].tabKey, "story")
})

const first = (query) =>
  searchSettingsCatalog({ query, polyglot, isBelowMedium: true, discoverBuild: true })[0]?.id

test("searchSettingsCatalog finds Pure black, Story triage and Outside the news", () => {
  assert.equal(first("pure black"), "pure-black")
  assert.equal(first("oled"), "pure-black")
  assert.equal(first("triage"), "story-triage")
  assert.equal(first("clickbait"), "not-news-clickbait")
  assert.ok(
    searchSettingsCatalog({ query: "clickbait", polyglot, isBelowMedium: true }).some(
      ({ id }) => id === "not-news",
    ),
  )
})

test("the sharing of the choices is found by what it does and by its usual name", () => {
  assert.equal(first("every device"), "choices-sync")
  assert.equal(first("sync"), "choices-sync")
  assert.equal(first("erase my choices"), "erase-choices")
})

test("Outside the news stays on Reading while Story triage belongs to Lists", () => {
  const item = SETTINGS_SEARCH_CATALOG.find(({ id }) => id === "not-news")
  assert.equal(item.tabKey, "reading")
  assert.equal(item.sectionKey, "settings.section_not_news")
  assert.equal(item.titleKey, item.sectionKey)
  assert.equal(SETTINGS_SEARCH_CATALOG.find(({ id }) => id === "story-triage").tabKey, "lists")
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

const settingsDir = path.resolve("src/components/Settings")
const content = readFileSync(path.resolve(settingsDir, "SettingsTabContent.jsx"), "utf8")
const { getVisibleSettingsTabs, SETTINGS_TAB_KEYS } = await import(
  new URL("settings-navigation.js", import.meta.url)
)

const pageSource = (name, seen = new Set()) => {
  const filePath = path.resolve(settingsDir, `${name}.jsx`)
  if (!existsSync(filePath) || seen.has(filePath)) {
    return ""
  }
  seen.add(filePath)
  const source = readFileSync(filePath, "utf8")
  return [
    source,
    ...[...source.matchAll(/from "\.\/([A-Za-z]+)"/gu)].map(([, child]) => pageSource(child, seen)),
  ].join("\n")
}

test("every catalogue entry points to a visible page that contains its title", () => {
  const sources = new Map(
    [...content.matchAll(/SETTINGS_TAB_KEYS\.([A-Z_]+)\]: \{ Component: ([A-Za-z]+)/gu)].map(
      ([, key, component]) => [SETTINGS_TAB_KEYS[key], pageSource(component)],
    ),
  )
  const visible = new Set(getVisibleSettingsTabs(false, true, true).map(({ key }) => key))
  for (const { id, tabKey, titleKey } of SETTINGS_SEARCH_CATALOG) {
    assert.ok(visible.has(tabKey), `${id} points at unavailable page ${tabKey}`)
    let title = titleKey
    if (titleKey.startsWith("hotkeys.")) {
      title = titleKey.split(".").at(-1)
    } else if (titleKey.startsWith("not_news.kinds.")) {
      title = "not_news.kinds."
    } else if (titleKey.startsWith("phone.widget_")) {
      title = "phone.widget_"
    } else if (titleKey.startsWith("phone.trouble.")) {
      title = titleKey.replace("phone.trouble.", "")
    } else if (titleKey.startsWith("phone.") && !["phone.ai_label"].includes(titleKey)) {
      title = titleKey.replace("phone.", "")
    } else if (titleKey.startsWith("article_intelligence.litellm_")) {
      title = titleKey.replace("article_intelligence.litellm_", "")
    }
    assert.ok(sources.get(tabKey)?.includes(title), `${id} is missing from ${tabKey}`)
  }
})

test("each titled control on the moved pages has an entry on that page", () => {
  for (const [component, page] of [
    ["Appearance", "appearance"],
    ["ListsPage", "lists"],
    ["PanoramaFolders", "lists"],
    ["StoryPage", "story"],
    ["Reading", "reading"],
    ["NotNewsLearning", "reading"],
    ["General", "general"],
  ]) {
    const source = readFileSync(path.resolve(settingsDir, `${component}.jsx`), "utf8")
    const titles = [...source.matchAll(/title=\{polyglot\.t\("([^"]+)"\)\}/gu)]
    for (const [, key] of titles) {
      if (source.includes(`<SettingSection title={polyglot.t("${key}")}`)) {
        continue
      }
      assert.ok(
        SETTINGS_SEARCH_CATALOG.some(({ titleKey, tabKey }) => titleKey === key && tabKey === page),
        `${key} is missing from search on ${page}`,
      )
    }
  }
  assert.ok(
    SETTINGS_SEARCH_CATALOG.some(
      ({ id, tabKey }) => id === "panorama-folders" && tabKey === "lists",
    ),
  )
  assert.ok(
    SETTINGS_SEARCH_CATALOG.some(
      ({ id, tabKey, titleKey }) =>
        id === "learn-not-news" &&
        tabKey === "reading" &&
        titleKey === "settings.learn_not_news_label",
    ),
  )
  assert.ok(
    SETTINGS_SEARCH_CATALOG.some(
      ({ id, tabKey, titleKey }) =>
        id === "similarity-profile" &&
        tabKey === "ai-summaries" &&
        titleKey === "similarity_profile.label",
    ),
  )
})

test("conditional list, story, reading and AI settings are searchable only while drawn", () => {
  for (const [id, key, on, off] of [
    ["panorama-folders", "groupHomeStories", true, false],
    ["triage-review-keep-candidates", "feedTriage", true, false],
    ["wide-mode", "immersiveReader", true, false],
    ["cover-display-mode", "articleListLayout", "column", "editorial"],
  ]) {
    const entry = SETTINGS_SEARCH_CATALOG.find((item) => item.id === id)
    const params = {
      query: polyglot.t(entry.titleKey),
      polyglot,
      isBelowMedium: false,
    }
    const find = (value) =>
      search({
        ...params,
        context: { settings: { homePanorama: true, [key]: value } },
      }).some((candidate) => candidate.id === id)
    assert.equal(find(on), true, id)
    assert.equal(find(off), false, id)
  }

  // NotNewsLearning's Forget button and SimilarityProfileSetting are drawn only when their condition holds.
  assert.equal(
    search({
      query: "corrections to learn from",
      polyglot,
      isBelowMedium: false,
      context: { notNewsCorrectionCount: 3 },
    }).find((candidate) => candidate.id === "learned-not-news")?.title,
    "3 corrections to learn from",
  )
  assert.deepEqual(
    search({
      query: "corrections to learn from",
      polyglot,
      isBelowMedium: false,
      context: { notNewsCorrectionCount: 0 },
    }).filter((candidate) => candidate.id === "learned-not-news"),
    [],
  )
  assert.equal(
    search({
      query: "similarity model",
      polyglot,
      isBelowMedium: false,
      aiSummariesAvailable: true,
      context: { serverAiReady: true, storyCandidateRanking: true },
    }).some((candidate) => candidate.id === "similarity-profile"),
    true,
  )
  assert.equal(
    search({
      query: "similarity model",
      polyglot,
      isBelowMedium: false,
      aiSummariesAvailable: true,
      context: { serverAiReady: true, storyCandidateRanking: false },
    }).some((candidate) => candidate.id === "similarity-profile"),
    false,
  )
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

const portuguese = new Polyglot({
  locale: "pt-BR",
  phrases: JSON.parse(readFileSync(new URL("../locales/pt-BR.json", import.meta.url), "utf8")),
})

for (const [query, language, pages] of [
  ["Appearance", polyglot, ["appearance", "lists"]],
  ["Aparência", portuguese, ["appearance", "lists"]],
  ["General", polyglot, ["general"]],
  ["Geral", portuguese, ["general"]],
]) {
  test(`searching ${query}, a group's or an old page's name, finds its settings`, () => {
    const results = searchSettingsCatalog({ query, polyglot: language, isBelowMedium: false })
    const found = new Set(results.map(({ tabKey }) => tabKey))
    for (const page of pages) {
      assert.ok(found.has(page), `${query} finds nothing on ${page}`)
    }
  })
}
