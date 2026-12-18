import assert from "node:assert/strict"
import test from "node:test"

import {
  opensSummaryOnShortcutReturn,
  startsSummaryOnOpen,
  withoutAutomaticSummaryConsent,
} from "./article-summary-consent.js" // eslint-disable-line import/extensions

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

test("a Shortcut answer opens the sheet by itself only for its own article, after a tap this session", () => {
  const tappedAt = 1000
  const results = {
    501: { summary: "Boats.", truncated: false, receivedAt: 2000 },
    502: { summary: "Bakery.", truncated: false, receivedAt: 3000 },
  }
  // The answer for this article, arrived after the tap: the sheet opens by itself.
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt }), true)
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 502, tappedAt }), true)
  // No answer for this article (another article's answer never opens it).
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 503, tappedAt }), false)
  assert.equal(opensSummaryOnShortcutReturn({ results: {}, entryId: 501, tappedAt }), false)
  assert.equal(opensSummaryOnShortcutReturn({ results: null, entryId: 501, tappedAt }), false)
  // No tap in this session (the answer may be old, or from another tab's session).
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt: null }), false)
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt: Number.NaN }), false)
  // An answer that arrived before the tap is not shown by itself.
  assert.equal(
    opensSummaryOnShortcutReturn({
      results: { 501: { ...results[501], receivedAt: 500 } },
      entryId: 501,
      tappedAt,
    }),
    false,
  )
  // A malformed answer or article id never opens anything.
  assert.equal(
    opensSummaryOnShortcutReturn({
      results: { 501: { summary: "x" } },
      entryId: 501,
      tappedAt,
    }),
    false,
  )
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 0, tappedAt }), false)
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: Number.NaN, tappedAt }), false)
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: "501", tappedAt }), false)
  assert.equal(opensSummaryOnShortcutReturn({}), false)
})

test("an answer opens the sheet by itself at most once, even after a reload", () => {
  const tappedAt = 1000
  const results = {
    501: { summary: "Boats.", truncated: false, receivedAt: 2000 },
    502: { summary: "Bakery.", truncated: false, receivedAt: 3000 },
  }
  // The sheet already opened by itself for that answer (the marker persists with the answer, so
  // a reload starts with it): not again.
  assert.equal(
    opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt, shown: { 501: 2000 } }),
    false,
  )
  assert.equal(
    opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt, shown: { 501: 5000 } }),
    false,
  )
  // A newer answer for the same article (received after the marker) still opens once.
  assert.equal(
    opensSummaryOnShortcutReturn({
      results: { 501: { summary: "Newer.", truncated: false, receivedAt: 4000 } },
      entryId: 501,
      tappedAt,
      shown: { 501: 2000 },
    }),
    true,
  )
  // The marker of another article does not consume this one.
  assert.equal(
    opensSummaryOnShortcutReturn({ results, entryId: 502, tappedAt, shown: { 501: 9000 } }),
    true,
  )
  // No marker: the first auto-open.
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt, shown: {} }), true)
  assert.equal(opensSummaryOnShortcutReturn({ results, entryId: 501, tappedAt, shown: null }), true)
  // A malformed marker never blocks.
  assert.equal(
    opensSummaryOnShortcutReturn({
      results,
      entryId: 501,
      tappedAt,
      shown: { 501: "soon" },
    }),
    true,
  )
})
