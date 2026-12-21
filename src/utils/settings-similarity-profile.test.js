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

const { sanitizeSettings, createDefaultSettings } = await import("@/utils/settings-schema")

test("similarityProfile: choosing the server default (null) replaces a stored profile", () => {
  const current = { ...createDefaultSettings("en-US"), similarityProfile: "qwen-local" }
  const next = sanitizeSettings({ ...current, similarityProfile: null }, current)
  assert.equal(next.similarityProfile, null)
})

test("similarityProfile: a non-empty id is kept; invalid values fall back", () => {
  const current = { ...createDefaultSettings("en-US"), similarityProfile: null }
  assert.equal(
    sanitizeSettings({ ...current, similarityProfile: "qwen-local" }, current).similarityProfile,
    "qwen-local",
  )
  for (const invalid of ["", " ".repeat(3), 7, undefined, {}]) {
    const stored = { ...current, similarityProfile: "qwen-local" }
    assert.equal(
      sanitizeSettings({ ...stored, similarityProfile: invalid }, stored).similarityProfile,
      "qwen-local",
    )
  }
})
