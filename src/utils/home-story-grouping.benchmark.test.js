import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"

/* eslint-disable import/extensions */
import { composeHomeSections } from "./home-composition.js"
import {
  createStoryIndex,
  groupHomeStories,
  projectStoryGroups,
  storyLink,
} from "./home-editorial-intelligence.js"
import { HOME_STORY_MAX_SIZE } from "./home-story-window.js"
import { headlineSignature } from "./story-headline-match.js"
/* eslint-enable import/extensions */

// Home story grouping and composition at account sizes Home can load (post-release audit B7).
// Before the inverted index, grouping compared every pair: about 0.9 s for 1,000 entries and 3 s
// for 2,000 on a desktop, on the main thread, and again on every mute. Deterministic synthetic
// headlines: stories of one to four rewrites from different sources over two days.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const SYLLABLES = "ka lo mi ra te su no vi da pe ro ma li sa to ne ku ba re di".split(" ")

const makeEntries = (count) => {
  let seed = 20_261_207
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  const pick = (list) => list[Math.floor(random() * list.length)]
  const vocabulary = Array.from(
    { length: 600 },
    () => `${pick(SYLLABLES)}${pick(SYLLABLES)}${pick(SYLLABLES)}`,
  )
  const entries = []
  for (let story = 0; entries.length < count; story += 1) {
    const words = Array.from({ length: 6 }, () => pick(vocabulary))
    const time = NOW - random() * 48 * 3_600_000
    const size = 1 + Math.floor(random() * 4)
    for (let copy = 0; copy < size && entries.length < count; copy += 1) {
      const feedId = 1 + Math.floor(random() * 60)
      entries.push({
        id: entries.length + 1,
        feed_id: feedId,
        feed: { id: feedId, category: { id: 1 + (feedId % 8) } },
        status: "unread",
        title: words.filter((_, index) => index !== copy % 6).join(" "),
        url: `https://example.com/${story}/${copy % 2}`,
        published_at: new Date(time - copy * 600_000).toISOString(),
      })
    }
  }
  return entries
}

const timed = (run) => {
  const start = performance.now()
  const result = run()
  return { result, ms: performance.now() - start }
}

test("2,000 entries group in a small fraction of the old all-pairs time", () => {
  const entries = makeEntries(2000)
  const { result: groups, ms } = timed(() => groupHomeStories(entries, { duplicateOption: "url" }))
  const grouped = groups.reduce((sum, group) => sum + group.entries.length, 0)
  console.log(`grouping 2000 entries: ${ms.toFixed(1)} ms, ${groups.length} groups`)
  assert.ok(groups.length > 400 && grouped > 1000, `${groups.length} groups, ${grouped} entries`)
  assert.ok(ms < 500, `grouping took ${ms} ms`)
})

test("load-more and read states reuse the snapshot's stories instead of regrouping", () => {
  const entries = makeEntries(2000)
  const index = createStoryIndex(entries.slice(0, 250), { duplicateOption: "url" })
  const { result: first, ms } = timed(() => projectStoryGroups(index, entries))
  const read = entries.map((entry) => ({ ...entry, status: "read" }))
  const { result: again, ms: cached } = timed(() => projectStoryGroups(index, read))
  console.log(`load-more of 1750 entries: ${ms.toFixed(1)} ms; read-state change: ${cached} ms`)
  assert.equal(again, first)
  assert.ok(ms < 500, `extension took ${ms} ms`)
})

test("composing Home for 1,500 entries with Highlights to refill stays within a frame budget", () => {
  const entries = makeEntries(1500)
  const ids = entries.map(({ id }) => id)
  const groups = groupHomeStories(entries, { duplicateOption: "url" })
  const projection = {
    highlightIds: ids.slice(0, 6),
    categoryLanes: [{ categoryId: 1, categoryTitle: "News", entryIds: ids.slice(6, 30) }],
    latestIds: ids.slice(30),
  }
  const compose = () =>
    composeHomeSections({
      projection,
      entries,
      groups,
      duplicateOption: "url",
      essentialsIds: ids.slice(0, 5),
    })
  compose()
  const { result, ms } = timed(compose)
  console.log(`composition of 1500 entries: ${ms.toFixed(1)} ms`)
  assert.equal(result.highlightIds.length, 6)
  assert.ok(ms < 100, `composition took ${ms} ms`)
})

// Five-digit editions: a number such as 2026 would read as a year, not as a figure.
const denseEntries = (count) =>
  Array.from({ length: count }, (_, id) => ({
    id,
    feed_id: 1,
    title: `Mercado financeiro boletim diário edição ${10_000 + id}`,
    url: `https://example.org/${id}`,
    published_at: "2026-12-20T10:00:00Z",
  }))

const membership = (index) =>
  index.groups.map(({ members }) => members.map(({ entry }) => entry.id))

// What the index must reproduce: every entry, oldest first, joins the first group whose every
// member it links to, found by comparing it with every group.
const allPairsMembership = (entries) => {
  const groups = []
  const candidates = entries
    .map((entry) => ({
      entry,
      duplicate: entry.url,
      source: String(entry.feed_id),
      time: Date.parse(entry.published_at),
      words: headlineSignature(entry.title),
    }))
    .toSorted((left, right) => left.time - right.time || left.entry.id - right.entry.id)
  for (const candidate of candidates) {
    const target = groups.find(
      (members) =>
        members.length < HOME_STORY_MAX_SIZE &&
        members.every((member) => storyLink(member, candidate, true)),
    )
    if (target) {
      target.push(candidate)
    } else {
      groups.push([candidate])
    }
  }
  return groups.map((members) => members.map(({ entry }) => entry.id))
}

// The figure of a copy: the story's own, the same one rounded, approximate, approximate beside
// another exact one, or absent.
const FIGURE_FORMS = [
  (figure) => ` ${figure}.4`,
  (figure) => ` ${figure}`,
  (figure) => ` mais de ${figure}`,
  (figure) => ` 5 e mais de ${figure}`,
  () => "",
]

test("the index groups exactly like comparing every pair, with and without figures", () => {
  const plain = makeEntries(600)
  const withFigures = plain.map((entry) => ({
    ...entry,
    title: `${entry.title}${FIGURE_FORMS[entry.id % FIGURE_FORMS.length](20 + (Number(entry.url.split("/", 4)[3]) % 30))}`,
  }))
  for (const entries of [plain, withFigures]) {
    const groups = membership(createStoryIndex(entries, { duplicateOption: "url" }))
    assert.ok(groups.filter((members) => members.length > 1).length > 100)
    assert.deepEqual(groups, allPairsMembership(entries))
  }
})

// Recorded with the 0.50 matcher, after checking these sizes against allPairsMembership too.
// Include singletons and both levels of ordering.
test("ordinary benchmark membership and order stay as recorded", () => {
  for (const [size, expected] of [
    [1000, "e164ffc3c30f2c8e0d690bf820454698416554b3600a3f36caf30321b77f2504"],
    [2000, "67e03a3c0e7891db4e1de6e06d7219d524034508fe9cbfcc4cd061e13acf0755"],
    [5000, "9da385923089a476a28be589f0433471880fab1356bc538f7d273eca0f71d9f0"],
  ]) {
    const groups = membership(createStoryIndex(makeEntries(size), { duplicateOption: "url" }))
    assert.equal(createHash("sha256").update(JSON.stringify(groups)).digest("hex"), expected)
  }
})

test("dense numbered templates retain ordered singleton groups", () => {
  const entries = denseEntries(5000)
  const index = createStoryIndex(entries, { duplicateOption: "url" })
  assert.equal(index.comparisons, 0)
  assert.deepEqual(
    membership(index),
    entries.map(({ id }) => [id]),
  )
})

test("only exact URL or hash duplicates cross the story window", () => {
  const entries = denseEntries(4).map((entry, id) => ({
    ...entry,
    title: "Mercado financeiro boletim diário edição 42",
    hash: String(id),
    published_at: new Date(NOW + id * 48 * 3_600_000).toISOString(),
  }))
  entries[2].url = entries[0].url
  entries[3].hash = entries[1].hash
  entries.reverse()
  assert.deepEqual(membership(createStoryIndex(entries)), [[0], [1], [2], [3]])
  assert.deepEqual(membership(createStoryIndex(entries, { duplicateOption: "url" })), [
    [0, 2],
    [1],
    [3],
  ])
  assert.deepEqual(membership(createStoryIndex(entries, { duplicateOption: "hash" })), [
    [0],
    [1, 3],
    [2],
  ])
})

test("numbered and unnumbered rewrites can match in either order", () => {
  const base = "Banco central anuncia aumento histórico juros mercado financeiro"
  for (const suffixes of [
    [" 42", ""],
    ["", " 42"],
    [" 42 75", " 75 99"],
  ]) {
    const entries = denseEntries(2).map((entry, id) => ({
      ...entry,
      feed_id: id + 1,
      title: base + suffixes[id],
    }))
    assert.deepEqual(membership(createStoryIndex(entries)), [[0, 1]])
  }
})
