import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// The stored-settings decode in settingsState: a stored `language` that was never picked in the
// selector (every pre-i18n build wrote en-US without a choice) follows the device language, while
// a chosen one (languageChosen: true) is always kept. Imports treat a backup language without
// languageChosen as chosen.
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

// @nanostores/persistent reads and writes storage through property access as well as
// getItem/setItem, so the mock supports both.
const localStorageMock = {
  getItem: (key) => (Object.hasOwn(localStorageMock, key) ? localStorageMock[key] : null),
  setItem: (key, value) => {
    localStorageMock[key] = String(value)
  },
  removeItem: (key) => {
    delete localStorageMock[key]
  },
}
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorageMock })

const setBrowserLanguage = (language) => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language } })
}

const load = (file) => import(pathToFileURL(path.join(sourceRoot, file)).href)
// A query suffix loads a fresh module instance, so the stored-settings decode runs again with
// whatever localStorage and navigator hold at that point.
const loadFresh = (file, tag) => import(`${pathToFileURL(path.join(sourceRoot, file)).href}?${tag}`)

// A pt-BR device with pre-i18n stored settings: en-US, never chosen.
setBrowserLanguage("pt-BR")
localStorageMock.setItem("settings", JSON.stringify({ language: "en-US" }))
const { settingsState, updateSettings } = await load("store/settingsState.js")
const { applySettingsBackup, buildSettingsBackup, parseSettingsBackup } = await load(
  "utils/settings-transfer.js",
)

test("stored en-US without a choice follows a pt-BR device at decode", () => {
  assert.equal(settingsState.get().language, "pt-BR")
  assert.equal(settingsState.get().languageChosen, false)
})

test("choosing a language in the selector stores languageChosen and survives the next decode", async () => {
  // Exactly what the Appearance language selector sends on change.
  updateSettings({ language: "en-US", languageChosen: true })
  const stored = JSON.parse(localStorageMock.settings)
  assert.equal(stored.language, "en-US")
  assert.equal(stored.languageChosen, true)

  const { settingsState: reloaded } = await loadFresh("store/settingsState.js", "chosen-en")
  assert.equal(reloaded.get().language, "en-US")
  assert.equal(reloaded.get().languageChosen, true)
})

test("a chosen pt-BR survives an en-US device", async () => {
  setBrowserLanguage("en-US")
  localStorageMock.setItem("settings", JSON.stringify({ language: "pt-BR", languageChosen: true }))
  const { settingsState: reloaded } = await loadFresh("store/settingsState.js", "en-device-pt")
  assert.equal(reloaded.get().language, "pt-BR")
  assert.equal(reloaded.get().languageChosen, true)
  setBrowserLanguage("pt-BR")
})

test("no stored settings on a pt-BR device defaults to pt-BR, unchosen", async () => {
  localStorageMock.removeItem("settings")
  const { settingsState: reloaded } = await loadFresh("store/settingsState.js", "pt-no-stored")
  assert.equal(reloaded.get().language, "pt-BR")
  assert.equal(reloaded.get().languageChosen, false)
  localStorageMock.setItem("settings", JSON.stringify({ language: "en-US" }))
})

const backupWithSettings = (settings, schemaVersion = 3) =>
  JSON.stringify({
    format: "reactflux-settings",
    schemaVersion,
    data: {
      settings,
      hotkeys: {},
      ...(schemaVersion >= 3 ? { hotkeysRepresentation: "physical" } : {}),
      sidebar: { expandedCategories: [] },
    },
  })

test("an imported backup with a language but no languageChosen keeps it, marked chosen", () => {
  const snapshot = parseSettingsBackup(backupWithSettings({ language: "en-US" }))
  assert.equal(snapshot.settings.language, "en-US")
  assert.equal(snapshot.settings.languageChosen, true)

  // The pt-BR device above still ends up with the imported en-US, and exports the flag.
  applySettingsBackup(snapshot)
  assert.equal(settingsState.get().language, "en-US")
  assert.equal(settingsState.get().languageChosen, true)
  const exported = JSON.parse(buildSettingsBackup()).data.settings
  assert.equal(exported.language, "en-US")
  assert.equal(exported.languageChosen, true)
})

test("a legacy (schema v1) backup's language also counts as chosen", () => {
  const snapshot = parseSettingsBackup(backupWithSettings({ language: "pt-BR" }, 1))
  assert.equal(snapshot.settings.language, "pt-BR")
  assert.equal(snapshot.settings.languageChosen, true)
})

test("an imported backup's explicit languageChosen is respected", () => {
  const chosen = parseSettingsBackup(
    backupWithSettings({ language: "pt-BR", languageChosen: true }),
  )
  assert.equal(chosen.settings.language, "pt-BR")
  assert.equal(chosen.settings.languageChosen, true)

  const unchosen = parseSettingsBackup(
    backupWithSettings({ language: "pt-BR", languageChosen: false }),
  )
  assert.equal(unchosen.settings.language, "pt-BR")
  assert.equal(unchosen.settings.languageChosen, false)

  const noLanguage = parseSettingsBackup(backupWithSettings({ themeMode: "dark" }))
  assert.equal(noLanguage.settings.languageChosen, false)
})

test("a backup from before the new rail keeps a chosen set and drops the old default", () => {
  const seven = ["search", "date", "sort", "select", "older", "refresh", "mark-all"]
  const read = (settings) => parseSettingsBackup(backupWithSettings(settings)).settings.listTools
  assert.deepEqual(read({ listRailButtons: seven }), ["search", "mark-all"])
  assert.deepEqual(read({ listRailButtons: ["sort", "search"] }), ["sort", "search"])
  assert.deepEqual(read({ listRailButtons: [] }), [])
  assert.deepEqual(read({}), ["search", "mark-all"])
  assert.deepEqual(read({ listRailButtons: ["sort"], listTools: seven }), seven)

  applySettingsBackup(parseSettingsBackup(backupWithSettings({ listRailButtons: ["sort"] })))
  const { data } = JSON.parse(buildSettingsBackup())
  assert.deepEqual(data.settings.listTools, ["sort"])
  assert.equal("listRailButtons" in data.settings, false)
})
