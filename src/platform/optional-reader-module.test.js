import assert from "node:assert/strict"
import { test } from "node:test"

import { createReaderModuleLoader, ReaderConnectionRequired } from "./optional-reader-module.js" // eslint-disable-line import/extensions

test("an unused feature can reconnect without a failed dynamic import", async () => {
  let offline = true
  let calls = 0
  const load = createReaderModuleLoader({
    mustCheckCache: () => offline,
    hasCachedFiles: async () => false,
  })
  const loadModule = async () => {
    calls += 1
    return { default: "feature" }
  }
  await assert.rejects(load("player", loadModule), ReaderConnectionRequired)
  assert.equal(calls, 0)
  offline = false
  const loaded = await load("player", loadModule)
  offline = true
  assert.equal(await load("player", loadModule), loaded)
  assert.equal(calls, 1)
})

const loadFeature = async () => ({ default: "feature" })

test("a cached web feature or a bundled feature opens without a connection", async () => {
  const web = createReaderModuleLoader({
    mustCheckCache: () => true,
    hasCachedFiles: async () => true,
  })
  assert.deepEqual(await web("highlight", loadFeature), await loadFeature())

  const native = createReaderModuleLoader({
    mustCheckCache: () => false,
    hasCachedFiles: async () => assert.fail("native features come from the bundle"),
  })
  assert.deepEqual(await native("highlight", loadFeature), await loadFeature())
})
