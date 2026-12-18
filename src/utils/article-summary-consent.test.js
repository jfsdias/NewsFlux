import assert from "node:assert/strict"
import test from "node:test"

import { startsSummaryOnOpen, withoutAutomaticSummaryConsent } from "./article-summary-consent.js" // eslint-disable-line import/extensions

test("imported settings never carry automatic-summary consent", () => {
  const imported = withoutAutomaticSummaryConsent({
    aiSummaryAutoOnOpen: true,
    aiSummaryAutoConsent: true,
    other: 1,
  })
  assert.equal(imported.aiSummaryAutoOnOpen, false)
  assert.equal(imported.aiSummaryAutoConsent, false)
  assert.equal(imported.other, 1)
})

test("a tap on Summarize sends at once; nothing starts without one", () => {
  const ready = { canSummarize: true, engine: "server", status: "idle" }
  assert.equal(startsSummaryOnOpen(ready), true)
  assert.equal(startsSummaryOnOpen({ ...ready, status: "error" }), true)
  // Already on screen or on its way: no second request.
  for (const status of ["loading", "complete", "partial", "shortcut_waiting"]) {
    assert.equal(startsSummaryOnOpen({ ...ready, status }), false, status)
  }
  // Cannot summarize here (AI off, no key, another article): nothing is sent.
  assert.equal(startsSummaryOnOpen({ ...ready, canSummarize: false }), false)
  assert.equal(startsSummaryOnOpen({}), false)
  // A Shortcut opens only from inside a tap.
  assert.equal(startsSummaryOnOpen({ ...ready, engine: "shortcut" }), false)
  assert.equal(startsSummaryOnOpen({ ...ready, engine: "shortcut", insideTap: true }), true)
})
