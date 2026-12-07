import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node's native test runner requires extensions. */
import { buildBriefing, groupHomeStories } from "./home-editorial-intelligence.js"
import { buildEssentialItems } from "./home-essentials.js"
import buildSourceReview from "./source-review.js"
/* eslint-enable import/extensions */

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
const ids = (groups) => groups.map((group) => group.entries.map(({ id }) => id))

test("contradictions, negations, short titles and a different subject stay separate", () => {
  for (const entries of [
    [
      a(1, "Court approves climate bill parliament vote"),
      a(2, "Court rejects climate bill parliament vote"),
    ],
    [a(1, "Senate passes harbor funding bill"), a(2, "Senate passes no harbor funding bill")],
    [a(1, "Same title"), a(2, "Same title")],
    [
      a(1, "Storm warning prompts school closure today"),
      a(2, "Storm warning prompts road closure today"),
    ],
  ]) {
    const before = structuredClone(entries)
    assert.deepEqual(groupHomeStories(entries, { duplicateOption: "url" }), [])
    assert.deepEqual(groupHomeStories(entries.toReversed(), { duplicateOption: "url" }), [])
    assert.deepEqual(entries, before)
  }
})

test("a reordered headline from another source is one story in either input order", () => {
  for (const entries of [
    [
      a(1, "Defesa civil alerta sobre enchente costeira"),
      a(2, "Alerta de enchente costeira divulgado pela defesa civil"),
    ],
    // Grouped since story calibration v1: an inflected, reordered rewrite of one event.
    [
      a(1, "Huelga ferroviaria detiene trenes regionales"),
      a(2, "Trenes regionales detenidos por huelga ferroviaria"),
    ],
  ]) {
    assert.deepEqual(ids(groupHomeStories(entries)), [[1, 2]])
    assert.deepEqual(ids(groupHomeStories(entries.toReversed())), [[1, 2]])
  }
})

test("one source groups only a nearly identical headline; beyond 24 hours nothing groups", () => {
  const title = "Major climate agreement reaches global summit"
  // A source that runs one headline twice (republished, another feed of it) shows it once.
  assert.deepEqual(ids(groupHomeStories([a(1, title), a(2, title, { feed_id: 1 })])), [[1, 2]])
  // A looser rewrite (it would link across sources) stays apart within one source.
  assert.deepEqual(
    groupHomeStories([
      a(1, title),
      a(2, "Global summit reaches major climate agreement on emissions after long talks", {
        feed_id: 1,
      }),
    ]),
    [],
  )
  assert.deepEqual(
    groupHomeStories([a(1, title), a(2, title, { published_at: "2026-01-02T12:00:00.001Z" })]),
    [],
  )
  assert.deepEqual(
    ids(groupHomeStories([a(1, title), a(2, title, { published_at: "2026-01-02T12:00:00Z" })])),
    [[1, 2]],
  )
})

test("a shared link groups as the same article only under the duplicate setting", () => {
  const entries = [
    a(1, "One", { url: "https://example.test/live" }),
    a(2, "Two", { url: "https://example.test/live" }),
  ]
  assert.deepEqual(groupHomeStories(entries), [])
  assert.deepEqual(groupHomeStories(entries, { duplicateOption: "url" }), [
    { entries, reason: "duplicate" },
  ])
  // A site's front page is not one article.
  const home = entries.map((entry) => ({ ...entry, url: "https://example.test/" }))
  assert.deepEqual(groupHomeStories(home, { duplicateOption: "url" }), [])
})

test("grouped sources stay individually reachable from the one Essentials item", () => {
  const entries = [a(1, "Identical headline about harbor storm damage")]
  entries.push(a(2, entries[0].title))
  const before = structuredClone(entries)
  const groups = groupHomeStories(entries)
  const briefing = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z"), groups })
  const items = buildEssentialItems(briefing.entries, groups)
  assert.equal(items.length, 1)
  assert.deepEqual(
    [items[0].entry, ...items[0].others].map(({ url }) => url),
    entries.map(({ url }) => url),
  )
  assert.equal(items[0].reason, "headline")
  assert.deepEqual(entries, before)
})

test("without groups (grouping off) matching URLs or hashes keep distinct sources", () => {
  const entries = [
    a(1, "Alpha harbor report", { url: "https://example.test/shared", hash: "shared" }),
    a(2, "Bravo budget report", { url: "https://example.test/shared", hash: "shared" }),
  ]
  const before = structuredClone(entries)
  const briefing = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z") })
  assert.deepEqual(
    briefing.entries.map(({ id }) => id),
    [1, 2],
  )
  assert.deepEqual(entries, before)
})

test("unavailable related coverage is not reported as zero", () => {
  const rows = buildSourceReview([a(1, "First"), a(2, "Second")], null)
  assert.ok(rows.every(({ relatedCount }) => relatedCount === null))
})

test("the existing briefing limit and source diversity do not imply access to all loaded entries", () => {
  const entries = Array.from({ length: 6 }, (_, index) => a(index + 1, `Article ${index + 1}`))
  const result = buildBriefing(entries, { now: Date.parse("2026-01-01T13:00:00Z") })
  assert.equal(result.entries.length, 5)
  assert.equal(entries.length, 6)
})
