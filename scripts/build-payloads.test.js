import assert from "node:assert/strict"
import { test } from "node:test"

import { staticAssetClosure, verifyPayloadBudgets } from "#scripts/build-payloads.js"

test("a route's startup counts each static file once and leaves lazy imports for later", () => {
  const manifest = {
    index: { file: "index-new.js", imports: ["shared"], css: ["shell.css"] },
    home: {
      file: "home-new.js",
      imports: ["shared"],
      dynamicImports: ["detail"],
      css: ["shell.css", "home.css"],
    },
    shared: { file: "shared-new.js", css: ["base.css"] },
    detail: { file: "only-after-tap.js", css: ["detail.css"] },
  }
  assert.deepEqual([...staticAssetClosure(manifest, ["index", "home"])].toSorted(), [
    "base.css",
    "home-new.js",
    "home.css",
    "index-new.js",
    "shared-new.js",
    "shell.css",
  ])
})

test("the payload ceilings reject a regression in either Home or the worker install", () => {
  const caps = {
    home: { raw: 1000, gzip: 500 },
    install: { raw: 2000, gzip: 1000 },
  }
  assert.doesNotThrow(() => verifyPayloadBudgets(caps, caps))
  assert.throws(
    () =>
      verifyPayloadBudgets(
        { home: { raw: 1001, gzip: 499 }, install: { raw: 1990, gzip: 1001 } },
        caps,
      ),
    /home raw[^\n]+\ninstall gzip/,
  )
})
