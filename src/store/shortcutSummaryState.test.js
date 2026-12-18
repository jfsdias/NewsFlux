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

// In-memory storage the store can read and write.
const memoryStorage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
  }
}

const session = memoryStorage()
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: session })
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: memoryStorage(),
})

const load = (file, bust = "") =>
  import(`${pathToFileURL(path.join(sourceRoot, file)).href}${bust}`)

test("the auto-open marker is persisted with the answer, so a reload does not reopen the sheet", async () => {
  const store = await load("store/shortcutSummaryState.js")
  const { opensSummaryOnShortcutReturn } = await load("utils/article-summary-consent.js")

  assert.deepEqual(store.shortcutShownState.get(), {})
  store.markShortcutResultShown(501, 2000)
  assert.deepEqual(store.shortcutShownState.get(), { 501: 2000 })
  // Written to sessionStorage, next to the answers themselves.
  assert.deepEqual(JSON.parse(session.getItem("newsflux.shortcutSummary.shown")), {
    501: 2000,
  })

  // A reload: the module loads again and reads the marker back.
  const reloaded = await load("store/shortcutSummaryState.js", "?after-reload")
  assert.deepEqual(reloaded.shortcutShownState.get(), { 501: 2000 })
  // The answer consumed by the auto-open no longer opens the sheet by itself…
  assert.equal(
    opensSummaryOnShortcutReturn({
      results: { 501: { summary: "Boats.", truncated: false, receivedAt: 2000 } },
      entryId: 501,
      tappedAt: 1000,
      shown: reloaded.shortcutShownState.get(),
    }),
    false,
  )
  // …while a newer answer for the same article still does.
  assert.equal(
    opensSummaryOnShortcutReturn({
      results: { 501: { summary: "Newer.", truncated: false, receivedAt: 3000 } },
      entryId: 501,
      tappedAt: 1000,
      shown: reloaded.shortcutShownState.get(),
    }),
    true,
  )

  // A malformed persisted marker is dropped on load.
  session.setItem("newsflux.shortcutSummary.shown", JSON.stringify({ 501: "soon", x: 1, 502: 5 }))
  const again = await load("store/shortcutSummaryState.js", "?malformed")
  assert.deepEqual(again.shortcutShownState.get(), { 502: 5 })
})
