/* eslint-disable import/extensions -- Node ESM tests require file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import { affinityScore, readTitlesForLearning, recordReadToEnd } from "./affinity.js"
test("requires two titles per term and explicit learning", () => {
  assert.equal(affinityScore("solar energy", {}), 0)
  assert.equal(affinityScore("solar energy", { starredTitles: ["solar wind", "solar panel"] }), 0.5)
  let value
  const storage = {
    getItem: () => value,
    setItem: (_, v) => {
      value = v
    },
  }
  recordReadToEnd("solar", false, storage)
  assert.equal(value, undefined)
  recordReadToEnd("solar", true, storage)
  assert.deepEqual(readTitlesForLearning(false, storage), [])
  assert.deepEqual(readTitlesForLearning(true, storage), ["solar"])
})
