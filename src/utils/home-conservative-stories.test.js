import assert from "node:assert/strict"
import test from "node:test"

// Node's native test runner requires extensions.
// eslint-disable-next-line import/extensions
import { buildBriefing, groupHomeStories } from "./home-editorial-intelligence.js"
// eslint-disable-next-line import/extensions
import { buildEssentialItems } from "./home-essentials.js"
// eslint-disable-next-line import/extensions
import buildSourceReview from "./source-review.js"

const a = (id, title, extra = {}) => ({
  id,
  feed_id: id,
  title,
  url: `https://example.test/${id}`,
  published_at: "2026-01-01T12:00:00Z",
  status: "unread",
  starred: id === 2,
  ...extra,
})

test("title similarity, contradiction and shared URL do not verify event identity", () => {
  for (const entries of [
    [
      a(1, "Court approves climate bill parliament vote"),
      a(2, "Court rejects climate bill parliament vote"),
    ],
    [
      a(1, "Defesa civil alerta sobre enchente costeira"),
      a(2, "Alerta de enchente costeira divulgado pela defesa civil"),
    ],
    [
      a(1, "Huelga ferroviaria detiene trenes regionales"),
      a(2, "Trenes regionales detenidos por huelga ferroviaria"),
    ],
    [a(1, "Same title"), a(2, "Same title")],
    [
      a(1, "One", { url: "https://example.test/live" }),
      a(2, "Two", { url: "https://example.test/live" }),
    ],
  ]) {
    const before = structuredClone(entries)
    assert.deepEqual(groupHomeStories(entries), [])
    assert.deepEqual(groupHomeStories(entries.toReversed()), [])
    assert.deepEqual(entries, before)
  }
})

test("different sources with identical titles and distinct URLs remain individually accessible", () => {
  const entries = [a(1, "Identical title"), a(2, "Identical title")]
  const before = structuredClone(entries)
  const briefing = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z") })
  const items = buildEssentialItems(briefing.entries, groupHomeStories(entries))
  assert.deepEqual(
    items.map(({ entry }) => entry.id),
    [1, 2],
  )
  assert.deepEqual(
    items.map(({ entry }) => entry.url),
    entries.map(({ url }) => url),
  )
  assert.deepEqual(entries, before)
})

test("unavailable related coverage is not reported as zero", () => {
  const rows = buildSourceReview([a(1, "First"), a(2, "Second")], null)
  assert.ok(rows.every(({ relatedCount }) => relatedCount === null))
})

test("matching URLs or hashes alone do not suppress distinct sources in the briefing", () => {
  const entries = [
    a(1, "First", { url: "https://example.test/shared", hash: "shared" }),
    a(2, "Second", { url: "https://example.test/shared", hash: "shared" }),
  ]
  const before = structuredClone(entries)
  const briefing = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z") })
  assert.deepEqual(
    briefing.entries.map(({ id }) => id),
    [1, 2],
  )
  assert.deepEqual(entries, before)
})

test("the existing briefing limit and source diversity do not imply access to all loaded entries", () => {
  const entries = Array.from({ length: 6 }, (_, index) => a(index + 1, `Article ${index + 1}`))
  const result = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z") })
  assert.equal(result.entries.length, 5)
  assert.equal(entries.length, 6)
})
