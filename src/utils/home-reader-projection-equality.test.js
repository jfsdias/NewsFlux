import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions
import equal from "./home-reader-projection-equality.js"

test("reader projections compare all published fields and preserve order and types", () => {
  const original = {
    requestKey: "home",
    sessionRevision: 1,
    highlightIds: [1, 2],
    recentIds: [3, 4],
  }
  assert.equal(equal(original, structuredClone(original)), true)
  assert.equal(equal(null, null), true)
  assert.equal(equal(original, null), false)
  for (const change of [
    { requestKey: "other" },
    { sessionRevision: 2 },
    { highlightIds: [2, 1] },
    { highlightIds: [1, 2, 3] },
    { recentIds: [4, 3] },
    { recentIds: [3, "4"] },
    { recentIds: null },
  ]) {
    assert.equal(equal(original, { ...original, ...change }), false)
  }
})
