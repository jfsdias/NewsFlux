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
