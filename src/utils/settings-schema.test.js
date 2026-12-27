import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

// Resolve the schema's Vite aliases and extensionless imports in Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`../${specifier.slice(2)}.js`, import.meta.url).href)
    }
    if (specifier.startsWith(".") && !specifier.endsWith(".js")) {
      return nextResolve(`${specifier}.js`)
    }
    return nextResolve(specifier)
  },
})

const { createDefaultSettings, decodeSettings, encodeSettings, sanitizeSettings } =
  await import("@/utils/settings-schema")

test("Home weight defaults on independently of learning consent and persists when switched off", () => {
  assert.equal(createDefaultSettings().homeLearnedWeight, true)
  assert.equal(createDefaultSettings().learnFromReading, false)
  assert.equal(decodeSettings("{}").homeLearnedWeight, true)
  assert.equal(sanitizeSettings({ homeLearnedWeight: "false" }).homeLearnedWeight, true)
  const restored = decodeSettings(
    encodeSettings({ homeLearnedWeight: false, learnFromReading: true }),
  )
  assert.equal(restored.homeLearnedWeight, false)
  assert.equal(restored.learnFromReading, true)
})
