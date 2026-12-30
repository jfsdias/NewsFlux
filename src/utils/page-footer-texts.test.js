import assert from "node:assert/strict"
import { test } from "node:test"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { longestOfEachFolder } from "./page-footer-texts.js"
/* eslint-enable import/extensions */

test("folders that differ only by digits keep the longest text, not the last", () => {
  assert.deepEqual(
    longestOfEachFolder(["News 100 · 1 / 2", "News 100 · 2 / 2", "News 1 · 1 / 1"]),
    ["News 100 · 2 / 2"],
  )
})

test("each folder keeps one text, its longest", () => {
  assert.deepEqual(longestOfEachFolder(["Cities · 9 / 10", "Cities · 10 / 10", "World · 1 / 1"]), [
    "Cities · 10 / 10",
    "World · 1 / 1",
  ])
})
