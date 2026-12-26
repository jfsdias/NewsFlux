import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { composeHomeSections } from "./home-composition.js"
import {
  describeHomeCoverage,
  HOME_COVERAGE_PAIR_BUDGET,
  pairEvidenceKinds,
  splitHomeCoverage,
} from "./home-coverage.js"
import { groupHomeStories } from "./home-editorial-intelligence.js"
/* eslint-enable import/extensions */

const entry = (id, feedId, title, extra = {}) => ({
  id,
  feed_id: feedId,
  feed: { id: feedId, title: `Feed ${feedId}` },
  title,
  published_at: "2026-01-01T00:00:00Z",
  status: "unread",
  ...extra,
})

// The resolver Home passes (useHomeSourceNames), reduced to its name.
const resolveSource = (item) => ({
  feed: item.feed,
  name: item.feed?.title || String(item.feed_id),
})

const flat = (value) => value.flatMap((group) => group.entries)
const idsOf = (split) => split.map((group) => group.entries.map((item) => item.id))
const byIdAsc = (left, right) => left - right

const HARBOR = "Harbor storm closes main port terminal"

test("coverage-counts-distinct-sources-and-all-articles", () => {
  // Two copies of one article from the same source plus another source's report of the same
  // event: three articles, but only two distinct feeds. The apparent "N more" would say three.
  const a = entry(1, 10, HARBOR, { url: "https://news.example.com/harbor" })
  const copy = entry(2, 10, HARBOR, { url: "https://news.example.com/harbor" })
  const other = entry(3, 11, `${HARBOR} tonight`, { url: "https://other.example.com/harbor" })
  const [group] = groupHomeStories([a, copy, other], { duplicateOption: "url" })
  const coverage = describeHomeCoverage(group, { representativeId: 1, resolveSource })
  assert.equal(coverage.articleCount, 3)
  assert.equal(coverage.sourceCount, 2)
  assert.ok(coverage.sourceCount < coverage.articleCount)
  assert.deepEqual(
    coverage.members.map((member) => member.entryId),
    [1, 2, 3],
  )
  assert.deepEqual(
    coverage.members.map((member) => member.sourceId),
    [10, 10, 11],
  )
  assert.deepEqual(
    coverage.members.map((member) => member.sourceLabel),
    ["Feed 10", "Feed 10", "Feed 11"],
  )
  assert.deepEqual(
    coverage.members.map((member) => member.publishedAt),
    ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"],
  )
})

test("coverage-mixed-duplicate-and-headline-evidence", () => {
  // One article syndicated to two sources (duplicate evidence) plus a third source's own report
  // of the same event (headline evidence): the members carry both kinds.
  const a = entry(1, 10, HARBOR, { url: "https://wire.example.com/harbor" })
  const syndicated = entry(2, 11, HARBOR, { url: "https://wire.example.com/harbor" })
  const report = entry(3, 12, `${HARBOR} tonight`, { url: "https://daily.example.com/harbor" })
  const [group] = groupHomeStories([a, syndicated, report], { duplicateOption: "url" })
  assert.equal(group.reason, "headline")
  const coverage = describeHomeCoverage(group, { representativeId: 1, resolveSource })
  assert.equal(coverage.evidence, "mixed")
  const evidenceById = new Map(coverage.members.map((member) => [member.entryId, member.evidence]))
  assert.equal(evidenceById.get(1), "headline") // the representative: the reason the group carries
  assert.equal(evidenceById.get(2), "duplicate") // the same article as the representative
  assert.equal(evidenceById.get(3), "headline") // the same event under its own headline
})

test("coverage-reason-across-all-member-pairs", () => {
  // Copies: every relation in the group is a duplicate (one link syndicated to three sources).
  const wire = "https://wire.example.com/harbor"
  const d1 = entry(1, 10, HARBOR, { url: wire })
  const d2 = entry(2, 11, HARBOR, { url: wire })
  const d3 = entry(3, 12, HARBOR, { url: wire })
  const [copiesGroup] = groupHomeStories([d1, d2, d3], { duplicateOption: "url" })
  assert.equal(copiesGroup.reason, "duplicate")
  assert.equal(
    describeHomeCoverage(copiesGroup, { representativeId: 1, resolveSource }).evidence,
    "duplicate",
  )

  // Headline-only: every relation is a similar headline, no shared link anywhere.
  const h1 = entry(4, 10, HARBOR, { url: "https://a.example.com/harbor" })
  const h2 = entry(5, 11, `${HARBOR} tonight`, { url: "https://b.example.com/harbor" })
  const h3 = entry(6, 12, `${HARBOR} tonight`, { url: "https://c.example.com/harbor" })
  const [headlineGroup] = groupHomeStories([h1, h2, h3], { duplicateOption: "url" })
  assert.equal(headlineGroup.reason, "headline")
  assert.equal(
    describeHomeCoverage(headlineGroup, { representativeId: 4, resolveSource }).evidence,
    "headline",
  )

  // Mixed across pairs: A matches B and C by headline, while B and C share a duplicate URL. The
  // matcher's reason is "headline" (not every member shares one link), but the group's evidence
  // must be "mixed" because the B-C relation is a duplicate.
  const a = entry(7, 10, HARBOR, { url: "https://a.example.com/harbor" })
  const b = entry(8, 11, `${HARBOR} tonight`, { url: wire })
  const c = entry(9, 12, `${HARBOR} tonight`, { url: wire })
  const [mixedGroup] = groupHomeStories([a, b, c], { duplicateOption: "url" })
  assert.equal(mixedGroup.reason, "headline")
  const mixed = describeHomeCoverage(mixedGroup, { representativeId: 7, resolveSource })
  assert.equal(mixed.evidence, "mixed")
})

test("coverage-split-recomputes-remaining-group-reason", () => {
  // The mixed-across-pairs group of the test above: A links to B and C by headline, B and C are
  // copies of each other. Splitting A out leaves B+C, whose every relation is a duplicate.
  const wire = "https://wire.example.com/harbor"
  const a = entry(1, 10, HARBOR, { url: "https://a.example.com/harbor" })
  const b = entry(2, 11, `${HARBOR} tonight`, { url: wire })
  const c = entry(3, 12, `${HARBOR} tonight`, { url: wire })
  const groups = groupHomeStories([a, b, c], { duplicateOption: "url" })
  assert.equal(groups[0].reason, "headline")
  const split = splitHomeCoverage(groups, new Set([1]), { duplicateOption: "url" })
  assert.deepEqual(idsOf(split), [[2, 3], [1]])
  assert.equal(split[0].reason, "duplicate") // recomputed from the remaining members alone
  assert.equal(split[1].reason, null)
  // The counts describe the remaining members only, and their evidence is copies.
  const coverage = describeHomeCoverage(split[0], {
    representativeId: 2,
    resolveSource,
    duplicateOption: "url",
  })
  assert.equal(coverage.articleCount, 2)
  assert.equal(coverage.sourceCount, 2)
  assert.equal(coverage.evidence, "duplicate")

  // Splitting a member out of an all-headline group keeps the headline reason.
  const h1 = entry(4, 10, HARBOR, { url: "https://a.example.com/1" })
  const h2 = entry(5, 11, `${HARBOR} tonight`, { url: "https://b.example.com/2" })
  const h3 = entry(6, 12, `${HARBOR} tonight`, { url: "https://c.example.com/3" })
  const headlineGroups = groupHomeStories([h1, h2, h3], { duplicateOption: "url" })
  const headlineSplit = splitHomeCoverage(headlineGroups, new Set([4]), { duplicateOption: "url" })
  assert.deepEqual(idsOf(headlineSplit), [[5, 6], [4]])
  assert.equal(headlineSplit[0].reason, "headline")
  assert.equal(headlineSplit[1].reason, null)
})

test("coverage-split-undo-preserves-entry-identity", () => {
  const groups = [
    { entries: [entry(1, 10, "Alpha one"), entry(2, 11, "Alpha one again")], reason: "headline" },
    {
      entries: [
        entry(3, 12, "Bravo two"),
        entry(4, 12, "Bravo two copy"),
        entry(5, 13, "Bravo two elsewhere"),
      ],
      reason: "duplicate",
    },
  ]
  const original = structuredClone(groups)
  const splitOnce = splitHomeCoverage(groups, new Set([2, 4]))
  // Splitting again with an empty set changes nothing, and splitting the original with an empty
  // set deep-equals the original: the undo of a split session loses nothing.
  const undo = splitHomeCoverage(splitOnce, new Set())
  assert.deepEqual(undo, splitOnce)
  assert.deepEqual(splitHomeCoverage(groups, new Set()), original)
  // Every entry object appears exactly once, and they are the very same references.
  assert.deepEqual(
    flat(undo)
      .map((item) => item.id)
      .toSorted(byIdAsc),
    [1, 2, 3, 4, 5],
  )
  for (const item of flat(undo)) {
    assert.ok(flat(groups).includes(item))
  }
  assert.deepEqual(groups, original)
})

test("coverage-split-never-loses-or-duplicates-entries", () => {
  // Property-style loop over random exclusion sets with a fixed seed.
  let seed = 20_260_120
  const rnd = () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return seed / 4_294_967_296
  }
  for (let round = 0; round < 200; round += 1) {
    const groups = []
    let nextId = 1
    const groupCount = 1 + Math.floor(rnd() * 4)
    for (let index = 0; index < groupCount; index += 1) {
      const size = 1 + Math.floor(rnd() * 4)
      const entries = Array.from({ length: size }, () =>
        entry(nextId, 100 + index, `Story ${index} article ${nextId++}`),
      )
      groups.push({ entries, reason: rnd() < 0.5 ? "duplicate" : "headline" })
    }
    const allIds = groups.flatMap((group) => group.entries.map((item) => item.id))
    const excluded = new Set(allIds.filter(() => rnd() < 0.4))
    const before = structuredClone(groups)
    const split = splitHomeCoverage(groups, excluded)
    // No entry is ever lost or duplicated.
    assert.deepEqual(
      split.flatMap((group) => group.entries.map((item) => item.id)).toSorted(byIdAsc),
      [...allIds].toSorted(byIdAsc),
    )
    // The input is never mutated.
    assert.deepEqual(groups, before)
    // Every excluded entry becomes its own single-entry group; kept groups keep no excluded entry.
    const singleIds = new Set(
      split
        .filter((group) => group.entries.length === 1)
        .flatMap((group) => group.entries.map((item) => item.id)),
    )
    for (const id of excluded) {
      assert.ok(singleIds.has(id), `excluded entry ${id} is a single`)
    }
    for (const group of split) {
      if (group.entries.length >= 2) {
        assert.ok(group.entries.every((item) => !excluded.has(item.id)))
      }
    }
  }
})

test("coverage-split-leaves-singletons-when-group-shrinks-to-one", () => {
  const a = entry(1, 10, "Alpha one")
  const b = entry(2, 11, "Alpha one again")
  const c = entry(3, 12, "Alpha one elsewhere")
  const groups = [{ entries: [a, b, c], reason: "headline" }]
  // Excluding two members leaves one: the remainder is a single too, each excluded entry its own
  // single right after the group it left.
  assert.deepEqual(idsOf(splitHomeCoverage(groups, new Set([2, 3]))), [[1], [2], [3]])
  // Excluding one member keeps a group of two, with the reason it carried.
  const splitTwo = splitHomeCoverage(groups, new Set([2]))
  assert.deepEqual(idsOf(splitTwo), [[1, 3], [2]])
  assert.equal(splitTwo[0].reason, "headline")
  assert.equal(splitTwo[1].reason, null)
  // Excluding every member leaves only singles, in the group's order.
  assert.deepEqual(idsOf(splitHomeCoverage(groups, new Set([1, 2, 3]))), [[1], [2], [3]])
  // A group without exclusions passes through untouched.
  assert.deepEqual(splitHomeCoverage(groups, new Set()), groups)
})

test("coverage-member-order-stable", () => {
  const a = entry(1, 10, HARBOR, { url: "https://x.example.com/a" })
  const b = entry(2, 11, HARBOR, { url: "https://x.example.com/a" })
  const c = entry(3, 12, `${HARBOR} tonight`, { url: "https://y.example.com/c" })
  // The grouping is input-order independent: the group lists its members oldest first, then by id.
  const [group] = groupHomeStories([c, b, a], { duplicateOption: "url" })
  assert.deepEqual(
    group.entries.map((item) => item.id),
    [1, 2, 3],
  )
  // The representative comes first, the rest keep the group's order — across calls too.
  const first = describeHomeCoverage(group, { representativeId: 3, resolveSource })
  const second = describeHomeCoverage(group, { representativeId: 3, resolveSource })
  assert.deepEqual(first, second)
  assert.deepEqual(
    first.members.map((member) => member.entryId),
    [3, 1, 2],
  )
  assert.deepEqual(
    first.members.map((member) => member.isRepresentative),
    [true, false, false],
  )
  // A representative not in the group changes nothing: the group's own order is kept.
  const plain = describeHomeCoverage(group, { representativeId: 99, resolveSource })
  assert.deepEqual(
    plain.members.map((member) => member.entryId),
    [1, 2, 3],
  )
  assert.ok(plain.members.every((member) => !member.isRepresentative))
})

test("coverage-does-not-mutate-input", () => {
  const a = entry(1, 10, HARBOR, { url: "https://x.example.com/a" })
  const b = entry(2, 10, HARBOR, { url: "https://x.example.com/a" })
  const c = entry(3, 11, `${HARBOR} tonight`, { url: "https://y.example.com/c" })
  const groups = groupHomeStories([a, b, c], { duplicateOption: "url" })
  const group = groups[0]
  const groupSnapshot = structuredClone(group)
  const groupsSnapshot = structuredClone(groups)
  const coverage = describeHomeCoverage(group, { representativeId: 1, resolveSource })
  const split = splitHomeCoverage(groups, new Set([2]))
  assert.deepEqual(group, groupSnapshot)
  assert.deepEqual(groups, groupsSnapshot)
  assert.equal(coverage.articleCount, 3)
  assert.equal(coverage.sourceCount, 2)
  assert.ok(split.length > 0)
  // Titles pass through unchanged, never truncated.
  const longTitle = `${"Harbor storm closes the main port terminal downtown ".repeat(5)}`
  const lone = { entries: [entry(9, 13, longTitle)], reason: null }
  const loneCoverage = describeHomeCoverage(lone, { representativeId: 9, resolveSource })
  assert.equal(loneCoverage.members[0].title, longTitle)
  assert.equal(loneCoverage.articleCount, 1)
  assert.equal(loneCoverage.sourceCount, 1)
  assert.equal(loneCoverage.members[0].isRepresentative, true)
})

test("coverage-split-composition-shows-every-entry-exactly-once", () => {
  // A story of three articles: two copies of one link (feeds 10 and 11) plus another source's own
  // report (feed 12), and a lone fourth article. Splitting entry 2 out must leave it visible as its
  // own story — not folded back under entry 1 by their shared link — and no entry may appear twice.
  const a = entry(1, 10, HARBOR, { url: "https://wire.example.com/harbor" })
  const copy = entry(2, 11, HARBOR, { url: "https://wire.example.com/harbor" })
  const report = entry(3, 12, `${HARBOR} tonight`, { url: "https://daily.example.com/harbor" })
  const lone = entry(4, 13, "Lighthouse reopens after repairs")
  const entries = [a, copy, report, lone]
  const groups = groupHomeStories(entries, { duplicateOption: "url" })
  assert.equal(groups.length, 1)
  const excluded = new Set([2])
  const split = splitHomeCoverage(groups, excluded)
  const result = composeHomeSections({
    projection: { highlightIds: [], latestIds: [1, 2, 3, 4], categoryLanes: [] },
    entries,
    groups: split,
    duplicateOption: "url",
    essentialsIds: [1],
    excludedEntryIds: excluded,
  })
  const shown = [...result.highlightIds, ...result.readerRecentIds]
  const listed = [...result.othersById.values()].flat().map((item) => item.id)
  // Every entry is reachable exactly once: the Essential itself (1), the shown rows, the listed
  // others — no repeats, none lost.
  const every = [1, ...shown, ...listed]
  assert.deepEqual([...every].toSorted(byIdAsc), [1, 2, 3, 4])
  // The split entry stands as its own story row, not hidden under the entry it was copied from.
  assert.ok(shown.includes(2), "the split entry is its own story")
  // The kept group still lists its remaining member under the representative.
  assert.deepEqual(
    result.othersById.get(1)?.map((item) => item.id),
    [3],
  )
  // Without the exclusion flag, the same split groups would fold entry 2 back under entry 1.
  const without = composeHomeSections({
    projection: { highlightIds: [], latestIds: [1, 2, 3, 4], categoryLanes: [] },
    entries,
    groups: split,
    duplicateOption: "url",
    essentialsIds: [1],
  })
  assert.ok(![...without.highlightIds, ...without.readerRecentIds].includes(2))
})

const neverLinks = () => null
const candidate = (duplicate) => ({ duplicate, source: "1", time: 0, words: null })

test("coverage-evidence-skips-same-url-pairs-deterministically", () => {
  // A thousand copies of one link: every pair is a duplicate, so no storyLink call is needed.
  let calls = 0
  // A counting stand-in that never links, so only the call count is observed.
  const link = () => {
    calls += 1
    return null
  }
  const flood = Array.from({ length: 1000 }, () => candidate("https://news.example.com/harbor"))
  assert.deepEqual([...pairEvidenceKinds(flood, { link })], ["duplicate"])
  assert.equal(calls, 0)
  // Same-link members are never paired at all: `duplicate` is read a constant number of times
  // per member, not once per pair (the quadratic walk read it ~1.5M times at this size).
  let reads = 0
  const counted = Array.from(
    { length: 2000 },
    () =>
      new Proxy(candidate("https://news.example.com/harbor"), {
        get: (target, key) => {
          if (key === "duplicate") {
            reads += 1
          }
          return target[key]
        },
      }),
  )
  pairEvidenceKinds(counted, { link })
  assert.ok(reads <= 3 * counted.length, `duplicate read ${reads} times`)
  // Hundreds of distinct links never exceed the budget.
  calls = 0
  const distinct = Array.from({ length: 1000 }, (_, index) =>
    candidate(`https://x.example/${index}`),
  )
  pairEvidenceKinds(distinct, { link })
  assert.equal(calls, HOME_COVERAGE_PAIR_BUDGET)
})

test("coverage-evidence-budget-exhaustion-keeps-mixed-honest", () => {
  // Two links with copies and no headline found before the budget runs out: the group can only
  // span two links through a matcher headline link, so it reads mixed, never silently copies.
  const flood = [
    ...Array.from({ length: 51 }, () => candidate("A")),
    ...Array.from({ length: 50 }, () => candidate("B")),
  ]
  assert.deepEqual([...pairEvidenceKinds(flood, { link: neverLinks, budget: 100 })].toSorted(), [
    "duplicate",
    "headline",
  ])
})

test("coverage-evidence-finds-headline-on-any-member-after-composition", () => {
  // Review counterexample: the matcher groups [1, 2] by headline (different links); composition
  // with Essential 3 (same link as 2, unrelated headline) yields [3, 2, 1]. The 2–1 headline
  // relation sits on a non-first member of its link bucket and must still count: mixed.
  const one = entry(1, 10, HARBOR, { url: "https://b.example/harbor" })
  const two = entry(2, 11, HARBOR, { url: "https://a.example/story" })
  const three = entry(3, 12, "Senate approves federal budget reform bill", {
    url: "https://a.example/story",
  })
  const coverage = describeHomeCoverage(
    { entries: [three, two, one], reason: "duplicate" },
    { representativeId: 3, resolveSource },
  )
  assert.equal(coverage.evidence, "mixed")
})

test("coverage-evidence-stays-linear-for-large-same-url-groups", () => {
  // Composition can merge copies from many groups into one; a thousand same-URL members must not
  // walk ~500k pairs. A flood of copies plus one headline-only report still yields the exact
  // reasons, and the work is counted, not timed (a busy machine is slow without being wrong): each
  // member is read a fixed number of times. The pairs themselves are counted in the test above.
  let reads = 0
  const counted = (item) =>
    new Proxy(item, {
      get: (target, key) => {
        reads += 1
        return target[key]
      },
    })
  const url = { url: "https://news.example.com/harbor" }
  const copies = Array.from({ length: 1000 }, (_, index) =>
    counted(entry(index + 1, 10 + (index % 50), HARBOR, url)),
  )
  const all = describeHomeCoverage(
    { entries: copies, reason: "duplicate" },
    { representativeId: 1, resolveSource },
  )
  assert.equal(all.evidence, "duplicate")
  assert.equal(all.articleCount, 1000)
  // Measured: 15 reads a member; a walk over the pairs makes about 2000.
  assert.ok(reads < 30 * copies.length, `the members were read ${reads} times`)

  reads = 0
  const report = counted(
    entry(5000, 99, `${HARBOR} tonight`, { url: "https://other.example.com/harbor" }),
  )
  const mixed = describeHomeCoverage(
    { entries: [...copies, report], reason: "duplicate" },
    { representativeId: 1, resolveSource },
  )
  assert.equal(mixed.evidence, "mixed")
  assert.ok(reads < 30 * copies.length, `the members were read ${reads} times`)
})
