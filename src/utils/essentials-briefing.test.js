/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  briefingSnapshotKey,
  clearBriefingCache,
  peekCachedBriefing,
  resolveBriefingCitations,
  selectBriefingEntries,
  storeCachedBriefing,
} from "./essentials-briefing.js"

const item = (id, number, hash = `h${id}`) => ({
  entry: { id, hash, title: `Story ${id}` },
  number,
})

test("a briefing cites at most eight Essentials, in order, and needs at least two", () => {
  const items = Array.from({ length: 10 }, (_, index) => item(index + 1, index + 1))
  assert.deepEqual(
    selectBriefingEntries(items).map((entry) => entry.id),
    [1, 2, 3, 4, 5, 6, 7, 8],
  )
  assert.deepEqual(selectBriefingEntries([item(1, 1)]), [])
  assert.deepEqual(selectBriefingEntries([item(1, 1), item(1, 2)]), [])
  assert.deepEqual(selectBriefingEntries([item("x", 1), item(2, 2)]), [])
  assert.deepEqual(selectBriefingEntries(), [])
})

test("the snapshot key changes with the stories, their versions, the session and the choice", () => {
  const entries = selectBriefingEntries([item(1, 1), item(2, 2)])
  const base = {
    authSessionKey: "session",
    sessionRevision: 3,
    entries,
    settings: { aiSummaryModel: "auto", aiSummaryLanguage: "pt-BR" },
  }
  const key = briefingSnapshotKey(base)
  assert.ok(key)
  for (const changed of [
    { ...base, sessionRevision: 4 },
    { ...base, authSessionKey: "other" },
    { ...base, entries: selectBriefingEntries([item(2, 1), item(1, 2)]) },
    { ...base, entries: selectBriefingEntries([item(1, 1, "new"), item(2, 2)]) },
    { ...base, settings: { aiSummaryModel: "auto", aiSummaryLanguage: "original" } },
    { ...base, settings: { aiSummaryModel: "s5-free", aiSummaryLanguage: "pt-BR" } },
    { ...base, settings: { ...base.settings, aiSummaryFallbackEnabled: true } },
    { ...base, settings: { ...base.settings, aiSummaryFallbackModel: "other" } },
  ]) {
    assert.notEqual(briefingSnapshotKey(changed), key)
  }
  assert.equal(briefingSnapshotKey({ ...base, authSessionKey: null }), null)
  assert.equal(briefingSnapshotKey({ ...base, entries: [] }), null)
})

test("only a generated briefing is cached, in memory, per snapshot", () => {
  clearBriefingCache()
  storeCachedBriefing("k1", { briefing: { status: "unavailable" } })
  assert.equal(peekCachedBriefing("k1"), null)
  storeCachedBriefing("k1", { briefing: { status: "partial" } })
  assert.equal(peekCachedBriefing("k1").briefing.status, "partial")
  for (let index = 0; index < 12; index += 1) {
    storeCachedBriefing(`k${index + 2}`, { briefing: { status: "partial" } })
  }
  assert.equal(peekCachedBriefing("k1"), null)
  assert.equal(peekCachedBriefing(null), null)
  clearBriefingCache()
})

test("citations map entry IDs to the numbered Essentials and drop unknown ones", () => {
  const items = [item(11, 1), item(12, 2), item(13, 3)]
  const resolved = resolveBriefingCitations(
    [
      { text: "A", entry_ids: [13, 11] },
      { text: "B", entry_ids: [99, 12] },
    ],
    items,
  )
  assert.deepEqual(
    resolved.map((bullet) => [bullet.text, bullet.citations.map((citation) => citation.number)]),
    [
      ["A", [1, 3]],
      ["B", [2]],
    ],
  )
})
