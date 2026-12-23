/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Same resolver as auth-apikey.test.js: "@/" maps to src/, and the validator subpath needs its
// extension under plain Node ESM (src/utils/auth.js imports "validator/lib/isURL").
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, specifier.slice(2))
      if (!path.extname(target) && existsSync(`${target}.js`)) {
        return nextResolve(pathToFileURL(`${target}.js`).href, context)
      }
      return nextResolve(pathToFileURL(target).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { isAiSummariesTabAvailable, isServerAiReady } = await import(
  new URL("ai-summaries-tab.js", import.meta.url)
)

const withAiBuildEnv = (value, fn) => {
  const original = globalThis.process?.env?.VITE_ARTICLE_INTELLIGENCE_ENABLED
  if (value === undefined) {
    delete globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED
  } else {
    globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED = value
  }
  try {
    return fn()
  } finally {
    if (original === undefined) {
      delete globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED
    } else {
      globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED = original
    }
  }
}

test("the AI & summaries tab rule needs the AI build and a provisioned API key", () => {
  const provisioned = { server: "https://miniflux.example", token: "key", apiKeyId: 9 }
  const withoutKeyId = { server: "https://miniflux.example", token: "key", apiKeyId: null }
  const withoutToken = { server: "https://miniflux.example", token: "", apiKeyId: 9 }

  withAiBuildEnv("1", () => {
    // AI build + provisioned key: the tab is available.
    assert.equal(isAiSummariesTabAvailable(provisioned), true)
    // AI build without a provisioned key: hidden.
    assert.equal(isAiSummariesTabAvailable(withoutKeyId), false)
    assert.equal(isAiSummariesTabAvailable(withoutToken), false)
    assert.equal(isAiSummariesTabAvailable({}), false)
    assert.equal(isAiSummariesTabAvailable(), false)
  })

  // No AI build: hidden even with a provisioned key.
  withAiBuildEnv(undefined, () => {
    assert.equal(isAiSummariesTabAvailable(provisioned), false)
  })
  withAiBuildEnv("true", () => {
    assert.equal(isAiSummariesTabAvailable(provisioned), false)
  })
})

test("the phone app always has the tab, also while neither the phone nor a server can write", () => {
  withAiBuildEnv("1", () => {
    const withoutKeyId = { server: "https://miniflux.example", token: "key", apiKeyId: null }
    assert.equal(isServerAiReady(withoutKeyId), false)
    assert.equal(isAiSummariesTabAvailable(withoutKeyId, true), true)
  })
})
