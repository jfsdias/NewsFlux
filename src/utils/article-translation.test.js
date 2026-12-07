/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildTranslationView,
  clearTranslationCache,
  dropCachedTranslation,
  mergeTranslatedChunk,
  nextMissingChunk,
  peekCachedTranslation,
  storeCachedTranslation,
  TRANSLATION_CHUNKS_PER_TAP,
  translationCacheKey,
} from "./article-translation.js"

const block = (id, changes = {}) => ({
  id,
  kind: "paragraph",
  level: null,
  list: null,
  continues: false,
  text: `Text ${id}`,
  ...changes,
})
const result = (chunkIndex, blocks, changes = {}) => ({
  chunk_index: chunkIndex,
  chunk_count: 2,
  blocks,
  provenance: { content_fingerprint: "a".repeat(64) },
  ...changes,
})

test("chunks are merged in order and only from the same article snapshot", () => {
  assert.equal(nextMissingChunk(null), 0)
  const first = mergeTranslatedChunk(null, result(0, [block("b1")]))
  assert.equal(nextMissingChunk(first), 1)
  const both = mergeTranslatedChunk(first, result(1, [block("b2")]))
  assert.equal(nextMissingChunk(both), null)
  assert.equal(mergeTranslatedChunk(first, result(1, [block("b2")], { chunk_count: 3 })), null)
  assert.equal(
    mergeTranslatedChunk(
      first,
      result(1, [block("b2")], { provenance: { content_fingerprint: "b".repeat(64) } }),
    ),
    null,
  )
})

test("pieces rejoin, list items group, headings stay below the title and code stays verbatim", () => {
  const progress = {
    chunkCount: 2,
    chunks: [
      [
        block("b1", { kind: "heading", level: 1, text: "Title-level heading" }),
        block("b2", { continues: true, text: "First half." }),
        block("b3", { text: "Second half." }),
        block("b4", { kind: "list_item", list: "unordered", text: "One" }),
      ],
      [
        block("b5", { kind: "list_item", list: "unordered", text: "Two" }),
        block("b6", { kind: "list_item", list: "ordered", text: "First step" }),
        block("b7", { kind: "code", continues: true, text: "a = 1" }),
        block("b8", { kind: "code", text: "b = 2" }),
        block("b9", { kind: "quote", text: "Quoted." }),
      ],
    ],
  }
  const view = buildTranslationView(progress)
  assert.equal(view.complete, true)
  assert.deepEqual(
    view.nodes.map((node) => [node.type, node.level ?? null, node.text ?? null]),
    [
      ["heading", 2, "Title-level heading"],
      ["paragraph", null, "First half. Second half."],
      ["list", null, null],
      ["list", null, null],
      ["code", null, "a = 1\nb = 2"],
      ["quote", null, "Quoted."],
    ],
  )
  assert.deepEqual(
    view.nodes[2].items.map((entry) => entry.text),
    ["One", "Two"],
  )
  assert.equal(view.nodes[2].ordered, false)
  assert.equal(view.nodes[3].ordered, true)
})

test("a missing chunk shows only what came before it, marked incomplete", () => {
  const view = buildTranslationView({ chunkCount: 3, chunks: [[block("b1")], null, [block("b3")]] })
  assert.equal(view.complete, false)
  assert.deepEqual(
    view.nodes.map((node) => node.text),
    ["Text b1"],
  )
  assert.deepEqual(buildTranslationView(null), { nodes: [], complete: false })
})

test("translations are cached in memory per session, article version, language and model", () => {
  clearTranslationCache()
  const base = {
    authSessionKey: "session",
    sessionRevision: 2,
    entryId: 42,
    entryVersion: "hash",
    targetLanguage: "en",
    modelPreference: "auto",
  }
  const key = translationCacheKey(base)
  assert.ok(key)
  for (const changed of [
    { ...base, targetLanguage: "de" },
    { ...base, entryVersion: "other" },
    { ...base, sessionRevision: 3 },
    { ...base, modelPreference: "s5-free" },
  ]) {
    assert.notEqual(translationCacheKey(changed), key)
  }
  assert.equal(translationCacheKey({ ...base, entryId: 0 }), null)
  storeCachedTranslation(key, { chunks: [] })
  assert.equal(peekCachedTranslation(key), null)
  storeCachedTranslation(key, { chunkCount: 1, chunks: [[block("b1")]] })
  assert.equal(peekCachedTranslation(key).chunkCount, 1)
  clearTranslationCache()
})

test("a stale article drops its cached chunks, so Try again starts from the new version", () => {
  clearTranslationCache()
  const key = translationCacheKey({
    authSessionKey: "session",
    sessionRevision: 1,
    entryId: 7,
    entryVersion: "hash",
    targetLanguage: "en",
    modelPreference: "auto",
  })
  const cached = mergeTranslatedChunk(null, result(0, [block("b1")]))
  storeCachedTranslation(key, cached)
  assert.equal(nextMissingChunk(peekCachedTranslation(key)), 1)
  // The next chunk comes from another snapshot of the same article: never merged.
  const newer = result(1, [block("b2")], { provenance: { content_fingerprint: "c".repeat(64) } })
  assert.equal(mergeTranslatedChunk(peekCachedTranslation(key), newer), null)
  dropCachedTranslation(key)
  assert.equal(peekCachedTranslation(key), null)
  assert.equal(nextMissingChunk(peekCachedTranslation(key)), 0)
  dropCachedTranslation(null)
  clearTranslationCache()
})

test("one tap translates a bounded number of chunks", () => {
  assert.ok(Number.isInteger(TRANSLATION_CHUNKS_PER_TAP))
  assert.ok(TRANSLATION_CHUNKS_PER_TAP > 0 && TRANSLATION_CHUNKS_PER_TAP <= 24)
})
