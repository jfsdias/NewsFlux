import assert from "node:assert/strict"
import { test } from "node:test"

import {
  createFileCheck,
  createReaderModuleLoader,
  ReaderConnectionRequired,
} from "./optional-reader-module.js" // eslint-disable-line import/extensions

test("an unused feature can reconnect without a failed dynamic import", async () => {
  let offline = true
  let calls = 0
  const load = createReaderModuleLoader({
    mustCheckFiles: () => offline,
    hasFiles: async () => false,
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
    mustCheckFiles: () => true,
    hasFiles: async () => true,
  })
  assert.deepEqual(await web("highlight", loadFeature), await loadFeature())

  const native = createReaderModuleLoader({
    mustCheckFiles: () => false,
    hasFiles: async () => assert.fail("native features come from the bundle"),
  })
  assert.deepEqual(await native("highlight", loadFeature), await loadFeature())
})

test("a feature's files count as here only when cached or answered by the network", async () => {
  const asked = []
  let isReachable = false
  const hasFiles = createFileCheck({
    base: "/",
    caches: { match: async (url) => (url === "/assets/kept.js" ? new Response("") : undefined) },
    fetch: async (url) => {
      asked.push(url)
      if (url === "/reader-assets.json") {
        return Response.json({ kept: ["assets/kept.js"], far: ["assets/kept.js", "assets/far.js"] })
      }
      if (!isReachable) {
        throw new TypeError("Failed to fetch")
      }
      return new Response("", { status: 404 })
    },
  })
  assert.equal(await hasFiles("kept"), true)
  assert.equal(await hasFiles("far"), false)
  isReachable = true
  // The import says what is wrong with a file the server no longer has.
  assert.equal(await hasFiles("far"), true)
  assert.deepEqual(asked, ["/reader-assets.json", "/assets/far.js", "/assets/far.js"])
})

test("without the list of files, the import is the one to answer", async () => {
  const hasFiles = createFileCheck({
    base: "/",
    fetch: async () => new Response("<!doctype html>"),
  })
  assert.equal(await hasFiles("player"), true)
})
