import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

import { homeGroups, isInsideRepo, scorePairs, sweep } from "./story-calibration-local.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

test("the local calibration script refuses input inside the repository", () => {
  assert.equal(isInsideRepo(path.join(ROOT, "entries.json"), ROOT), true)
  assert.equal(isInsideRepo(path.join(ROOT, "src", "x.json"), ROOT), true)
  assert.equal(isInsideRepo(ROOT, ROOT), true)
  assert.equal(isInsideRepo(path.join(path.dirname(ROOT), "story-check", "e.json"), ROOT), false)
  assert.equal(isInsideRepo(`${ROOT}-other/e.json`, ROOT), false)
})

test("the local calibration script never writes files", () => {
  const source = readFileSync(new URL("story-calibration-local.js", import.meta.url), "utf8")
  assert.doesNotMatch(source, /writeFile|appendFile|createWriteStream|mkdir|fetch\(/u)
})

test("the local calibration script scores comparable pairs and sweeps thresholds", () => {
  const at = "2026-03-02T09:00:00Z"
  const entries = [
    { id: 1, feed_id: 1, published_at: at, title: "Alpha Tech recalls 5,000 routers", story: "a" },
    {
      id: 2,
      feed_id: 2,
      published_at: at,
      title: "Alpha Tech router recall: 5,000 units",
      story: "a",
    },
    {
      id: 3,
      feed_id: 2,
      published_at: at,
      title: "Beta Foods opens new plant in Easton",
      story: "b",
    },
    { id: 4, feed_id: 1, published_at: at, title: "Alpha Tech recall widens", story: "c" },
  ]
  const pairs = scorePairs(entries)
  // Same source (1 and 4, 2 and 3) is never comparable.
  assert.equal(pairs.length, 4)
  const rows = sweep(pairs)
  assert.equal(rows.length, 9)
  for (const { precision, recall } of rows) {
    assert.ok(precision >= 0 && precision <= 1)
    assert.ok(recall >= 0 && recall <= 1)
  }
})

test("the local calibration script lists the groups Home would form", () => {
  const at = "2026-03-02T09:00:00Z"
  const entries = [
    { id: 1, feed_id: 1, published_at: at, title: "Alpha Tech recalls 5,000 routers" },
    { id: 2, feed_id: 2, published_at: at, title: "Alpha Tech recalls 5,000 routers" },
    { id: 3, feed_id: 3, published_at: at, title: "Beta Foods opens new plant in Easton" },
  ]
  assert.deepEqual(
    homeGroups(entries).map((members) => members.map(({ id }) => id)),
    [[1, 2]],
  )
})
