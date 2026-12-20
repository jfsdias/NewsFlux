import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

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

// persistentAtom reads and writes properties on the storage object directly (storageEngine[name]),
// so the mock is the backing object itself, with the Storage methods attached.
const localStorageMock = {}
localStorageMock.getItem = (key) => (key in localStorageMock ? localStorageMock[key] : null)
localStorageMock.setItem = (key, value) => {
  localStorageMock[key] = String(value)
}
localStorageMock.removeItem = (key) => {
  delete localStorageMock[key]
}
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorageMock })

const load = (file, suffix = "") => import(pathToFileURL(path.join(sourceRoot, file)).href + suffix)
const { DEFAULT_TRANSLATION_LANGUAGE, TRANSLATION_LANGUAGES } = await load(
  "utils/ai-task-contract.js",
)
const { setTranslationLanguage, translationLanguageState } = await load(
  "store/translationLanguageState.js",
)

const STORAGE_KEY = "translation-language-v1"
const reset = () => {
  delete localStorage[STORAGE_KEY]
  translationLanguageState.set(DEFAULT_TRANSLATION_LANGUAGE)
}

test("setTranslationLanguage ignores a language outside TRANSLATION_LANGUAGES", () => {
  reset()
  setTranslationLanguage("pt-BR")
  assert.equal(translationLanguageState.get(), "pt-BR")
  setTranslationLanguage("klingon")
  assert.equal(translationLanguageState.get(), "pt-BR")
  assert.equal(localStorage[STORAGE_KEY], JSON.stringify("pt-BR"))
  reset()
})

test("the chosen language persists in localStorage and is read back by a fresh session", async () => {
  reset()
  setTranslationLanguage("fr")
  assert.equal(localStorage[STORAGE_KEY], JSON.stringify("fr"))
  // A new module instance stands in for a new browser session: it reads the stored value on load.
  const fresh = await load("store/translationLanguageState.js", "?session=after-restart")
  assert.equal(fresh.translationLanguageState.get(), "fr")
  fresh.setTranslationLanguage("de")
  assert.equal(localStorage[STORAGE_KEY], JSON.stringify("de"))
  const another = await load("store/translationLanguageState.js", "?session=again")
  assert.equal(another.translationLanguageState.get(), "de")
  reset()
})

test("a stored value outside TRANSLATION_LANGUAGES falls back to the default on read", async () => {
  const invalidStored = [
    ["unknown language", JSON.stringify("klingon")],
    ["corrupt json", "{not json"],
    ["wrong type", JSON.stringify(42)],
  ]
  for (const [index, [label, stored]] of invalidStored.entries()) {
    localStorage[STORAGE_KEY] = stored
    const fresh = await load("store/translationLanguageState.js", `?session=invalid-${index}`)
    assert.equal(fresh.translationLanguageState.get(), DEFAULT_TRANSLATION_LANGUAGE, label)
  }
  // A valid stored language survives the same path.
  localStorage[STORAGE_KEY] = JSON.stringify(TRANSLATION_LANGUAGES[1])
  const fresh = await load("store/translationLanguageState.js", "?session=valid")
  assert.equal(fresh.translationLanguageState.get(), TRANSLATION_LANGUAGES[1])
  reset()
})
