import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

const { getVisibleSettingsTabs, SETTINGS_TAB_KEYS } = await import(
  new URL("settings-navigation.js", import.meta.url)
)

test("compact Settings lists the same tabs as the tabbed Settings below the medium width", () => {
  const source = fs.readFileSync(
    path.resolve("src/components/Settings/SettingsCompact.jsx"),
    "utf8",
  )
  assert.ok(source.includes("getVisibleSettingsTabs(true)"))
  for (const key of Object.values(SETTINGS_TAB_KEYS)) {
    assert.ok(!source.includes(`"${key}"`), `SettingsCompact must not hard-code the ${key} tab`)
  }
})

test("every visible tab has content for the compact list", () => {
  const content = fs.readFileSync(
    path.resolve("src/components/Settings/SettingsTabContent.jsx"),
    "utf8",
  )
  for (const { key } of getVisibleSettingsTabs(true)) {
    assert.ok(content.includes(`SETTINGS_TAB_KEYS.${key.toUpperCase()}]`), `${key} has no content`)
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
