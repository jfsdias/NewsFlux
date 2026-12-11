import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// Discover's device settings (ADR 0004) as the settings schema sanitises them: the same path a
// settings backup export and import go through, so blocked sources travel in the backup.
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromAlias = specifier.startsWith("@/")
    const relative =
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    if (fromAlias || relative) {
      const target = fromAlias
        ? path.resolve(sourceRoot, specifier.slice(2))
        : path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      for (const candidate of [`${target}.js`, `${target}.jsx`]) {
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href)
        }
      }
    }
    return nextResolve(specifier)
  },
})

const { createDefaultSettings, sanitizeSettings } = await import("@/utils/settings-schema")

test("Discover defaults: on, both regions, US edition, every topic, no blocks, no auto refresh", () => {
  const settings = createDefaultSettings()
  assert.equal(settings.discoverEnabled, true)
  assert.deepEqual(settings.discoverRegions, ["BR", "WORLD"])
  assert.deepEqual(settings.discoverWorldEditions, ["US"])
  assert.equal(settings.discoverTopics.length, 9)
  assert.deepEqual(settings.discoverBlockedSources, [])
  assert.equal(settings.discoverFollowCategoryId, null)
  assert.equal(settings.discoverAutoRefresh, false)
  assert.equal(settings.discoverRefreshMinutes, 60)
})

test("blocked sources survive a settings backup round trip, cleaned", () => {
  const exported = sanitizeSettings({
    ...createDefaultSettings(),
    discoverBlockedSources: [
      { host: "https://www.Blocked-Gazette.test/x", name: "Blocked Gazette" },
      { host: "not a host", name: "Bad" },
    ],
    discoverFollowCategoryId: 7,
    discoverAutoRefresh: true,
    discoverRefreshMinutes: 120,
  })
  const backupFile = JSON.stringify(exported)
  const imported = sanitizeSettings(JSON.parse(backupFile))
  assert.deepEqual(imported.discoverBlockedSources, [
    { host: "blocked-gazette.test", name: "Blocked Gazette" },
  ])
  assert.equal(imported.discoverFollowCategoryId, 7)
  assert.equal(imported.discoverAutoRefresh, true)
  assert.equal(imported.discoverRefreshMinutes, 120)
})

test("unusable Discover values fall back to the defaults", () => {
  const settings = sanitizeSettings({
    ...createDefaultSettings(),
    discoverBlockedSources: "nope",
    discoverFollowCategoryId: "12",
    discoverRefreshMinutes: 7,
    discoverRegions: ["MARS"],
  })
  assert.deepEqual(settings.discoverBlockedSources, [])
  assert.equal(settings.discoverFollowCategoryId, null)
  assert.equal(settings.discoverRefreshMinutes, 30)
  assert.deepEqual(settings.discoverRegions, ["BR", "WORLD"])
})
