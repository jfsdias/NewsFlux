import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

const {
  DEFAULT_SETTINGS_TAB,
  getVisibleSettingsTabs,
  groupSettingsTabs,
  isSettingsTabAvailable,
  resolveSettingsCompactPage,
  resolveSettingsTab,
  SETTINGS_TAB_ALIASES,
  SETTINGS_TAB_KEYS,
} = await import(new URL("settings-navigation.js", import.meta.url))

const constantNameOf = (key) =>
  Object.entries(SETTINGS_TAB_KEYS).find(([, value]) => value === key)?.[0]

test("Settings lists the same pages as visible tabs at every width without hard-coding", () => {
  const source = fs.readFileSync(path.resolve("src/components/Settings/SettingsTabs.jsx"), "utf8")
  assert.ok(source.includes("getVisibleSettingsTabs(\n    isBelowMedium,"))
  assert.ok(source.includes("groupSettingsTabs(categories)"))
  assert.ok(!source.includes("<Tabs"))
  for (const key of Object.values(SETTINGS_TAB_KEYS)) {
    assert.ok(!source.includes(`"${key}"`), `SettingsTabs must not hard-code the ${key} tab`)
  }
})

test("every visible tab has content for the compact list", () => {
  const content = fs.readFileSync(
    path.resolve("src/components/Settings/SettingsTabContent.jsx"),
    "utf8",
  )
  for (const { key } of getVisibleSettingsTabs(true, true, true)) {
    assert.ok(
      content.includes(`SETTINGS_TAB_KEYS.${constantNameOf(key)}]`),
      `${key} has no content`,
    )
  }
})

test("the Discover tab shows only in builds with Discover, at every width", () => {
  const keys = (isBelowMedium, discoverBuild) =>
    getVisibleSettingsTabs(isBelowMedium, discoverBuild).map(({ key }) => key)
  assert.ok(!keys(false, false).includes(SETTINGS_TAB_KEYS.DISCOVER))
  assert.ok(!keys(true, false).includes(SETTINGS_TAB_KEYS.DISCOVER))
  assert.ok(keys(false, true).includes(SETTINGS_TAB_KEYS.DISCOVER))
  assert.ok(keys(true, true).includes(SETTINGS_TAB_KEYS.DISCOVER))
  assert.deepEqual(getVisibleSettingsTabs(true), getVisibleSettingsTabs(true, false))
})

test("the Discover tab has content for the compact list", () => {
  const content = fs.readFileSync(
    path.resolve("src/components/Settings/SettingsTabContent.jsx"),
    "utf8",
  )
  assert.ok(content.includes("[SETTINGS_TAB_KEYS.DISCOVER]"))
})

test("Settings groups and pages follow the same order at every width", () => {
  const wide = getVisibleSettingsTabs(false, true, true)
  assert.deepEqual(
    groupSettingsTabs(wide).map(({ labelKey, tabs }) => [labelKey, tabs.map(({ key }) => key)]),
    [
      ["settings.group_appearance", ["appearance", "lists"]],
      ["settings.group_reading", ["story", "reading", "ai-summaries", "hotkeys"]],
      [
        "settings.group_sources_sync",
        ["feeds", "categories", "discover", "offline-data", "general"],
      ],
    ],
  )

  const compact = getVisibleSettingsTabs(true, false, false)
  assert.deepEqual(
    groupSettingsTabs(compact).map(({ tabs }) => tabs.map(({ key }) => key)),
    [
      ["appearance", "lists"],
      ["story", "reading"],
      ["categories", "offline-data", "general"],
    ],
  )
})

test("Settings skips a group when all of its pages are hidden", () => {
  const visible = getVisibleSettingsTabs(true, false, false).filter(
    ({ key }) => key === "categories",
  )
  assert.deepEqual(groupSettingsTabs(visible), [
    { labelKey: "settings.group_sources_sync", tabs: visible },
  ])
  assert.deepEqual(groupSettingsTabs([]), [])
})

test("the AI & summaries tab shows only when the AI condition holds, at every width", () => {
  for (const isBelowMedium of [false, true]) {
    // Condition true (AI build + provisioned key): the tab is visible.
    assert.ok(
      getVisibleSettingsTabs(isBelowMedium, true, true).some(
        ({ key }) => key === SETTINGS_TAB_KEYS.AI_SUMMARIES,
      ),
    )
    assert.ok(isSettingsTabAvailable(SETTINGS_TAB_KEYS.AI_SUMMARIES, isBelowMedium, true))
    assert.equal(
      resolveSettingsTab(SETTINGS_TAB_KEYS.AI_SUMMARIES, isBelowMedium, true),
      SETTINGS_TAB_KEYS.AI_SUMMARIES,
    )
    // Condition false (no AI build, or no provisioned key): the tab is hidden and a direct
    // link to it falls back to the default tab.
    assert.ok(
      !getVisibleSettingsTabs(isBelowMedium, true, false).some(
        ({ key }) => key === SETTINGS_TAB_KEYS.AI_SUMMARIES,
      ),
    )
    assert.ok(!isSettingsTabAvailable(SETTINGS_TAB_KEYS.AI_SUMMARIES, isBelowMedium, false))
    assert.equal(
      resolveSettingsTab(SETTINGS_TAB_KEYS.AI_SUMMARIES, isBelowMedium, false),
      DEFAULT_SETTINGS_TAB,
    )
  }
})

test("the old reading tab key redirects to the new main tab (Reading & Gestures)", () => {
  assert.equal(SETTINGS_TAB_ALIASES.reading, SETTINGS_TAB_KEYS.READING)
  for (const isBelowMedium of [false, true]) {
    assert.equal(resolveSettingsTab("reading", isBelowMedium), SETTINGS_TAB_KEYS.READING)
    assert.ok(isSettingsTabAvailable("reading", isBelowMedium))
  }
})

test("unknown tabs fall back to the first page, Look and bars", () => {
  assert.equal(DEFAULT_SETTINGS_TAB, SETTINGS_TAB_KEYS.APPEARANCE)
  assert.equal(resolveSettingsTab("no-such-tab", false), SETTINGS_TAB_KEYS.APPEARANCE)
  assert.equal(resolveSettingsTab("hotkeys", true), SETTINGS_TAB_KEYS.APPEARANCE)
})

test("a compact page that is no longer available resolves to the list, never to a stale page", () => {
  // The list itself (null) stays the list.
  assert.equal(resolveSettingsCompactPage(null, true, true, true), null)
  assert.equal(resolveSettingsCompactPage(undefined, false, true, false), null)
  // Available pages stay, at both widths.
  assert.equal(resolveSettingsCompactPage("reading", true, true, false), "reading")
  assert.equal(resolveSettingsCompactPage("reading", false, true, false), "reading")
  assert.equal(
    resolveSettingsCompactPage(SETTINGS_TAB_KEYS.AI_SUMMARIES, true, true, true),
    SETTINGS_TAB_KEYS.AI_SUMMARIES,
  )
  // AI & Summaries without the AI condition (no AI build, or the API key was removed): the
  // list, so the caller clears the selection instead of keeping a page that no longer exists.
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.AI_SUMMARIES, true, true, false), null)
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.AI_SUMMARIES, false, true, false), null)
  // Tabs hidden below the medium width, and the Discover tab without the build flag, too.
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.FEEDS, true, true, true), null)
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.FEEDS, false, true, true), "feeds")
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.DISCOVER, true, false, true), null)
  assert.equal(resolveSettingsCompactPage(SETTINGS_TAB_KEYS.DISCOVER, true, true, true), "discover")
  // Unknown pages resolve to the list.
  assert.equal(resolveSettingsCompactPage("no-such-tab", true, true, true), null)
})

test("SettingsTabs resolves the page and clears a stale selection through the controller", () => {
  const source = fs.readFileSync(path.resolve("src/components/Settings/SettingsTabs.jsx"), "utf8")
  assert.ok(
    source.includes("resolveSettingsCompactPage("),
    "SettingsTabs must resolve the requested page against the visible tabs",
  )
  assert.ok(
    source.includes("page !== resolvedPage") &&
      source.includes("onCompactPageChange?.(resolvedPage)"),
    "a page that is no longer available must be cleared via onCompactPageChange, so the list shows, " +
      "restoring the key does not reopen the page, and Escape closes Settings in one press",
  )
})
