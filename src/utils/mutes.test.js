/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addMute,
  getActiveMutes,
  getEntriesMatchingTerm,
  getMuteDescriptionKey,
  getMuteRemaining,
  getNextMuteExpiry,
  MUTE_DURATIONS,
  MUTE_KINDS,
  parseMuteTerm,
  partitionMutedEntries,
  removeMute,
  sanitizeMutes,
  textMatchesMuteTerm,
} from "./mutes.js"

const NOW = Date.UTC(2026, 0, 10, 12)
const DAY = 24 * 60 * 60 * 1000
const word = (term, duration = MUTE_DURATIONS.WEEK, mutes = []) =>
  addMute(mutes, { kind: MUTE_KINDS.WORD, term, duration }, NOW)
const at = (ms, forever = false) => getMuteRemaining({ expiresAt: forever ? null : NOW + ms }, NOW)
const entry = (id, title, feedId = 1, content = "") => ({
  id,
  title,
  content,
  feed: { id: feedId },
})

test("matching is case and accent insensitive", () => {
  assert.equal(textMatchesMuteTerm("Café Society", parseMuteTerm("CAFE")), true)
  assert.equal(textMatchesMuteTerm("cafe", parseMuteTerm("Café")), true)
})

test("single words match whole words only", () => {
  assert.equal(textMatchesMuteTerm("AI is here", parseMuteTerm("ai")), true)
  assert.equal(textMatchesMuteTerm("He said so", parseMuteTerm("ai")), false)
  assert.equal(textMatchesMuteTerm("Rain, not trains", parseMuteTerm("rain")), true)
  assert.equal(textMatchesMuteTerm("trains", parseMuteTerm("rain")), false)
})

test("quoted and multi-word phrases match as a phrase", () => {
  const term = parseMuteTerm('"New York"')
  assert.equal(term, "new york")
  assert.equal(textMatchesMuteTerm("Life in new   york today", term), true)
  assert.equal(textMatchesMuteTerm("New Yorker cartoons", term), false)
  assert.equal(textMatchesMuteTerm("A new day in York", term), false)
})

test("regex characters in a term are literal", () => {
  assert.equal(textMatchesMuteTerm("c++ and more", parseMuteTerm("c++")), true)
  assert.equal(textMatchesMuteTerm("cc and more", parseMuteTerm("c++")), false)
  assert.equal(textMatchesMuteTerm("a rules", parseMuteTerm("(a|b)")), false)
  assert.equal(textMatchesMuteTerm("what? yes", parseMuteTerm("what?")), true)
})

test("empty terms are rejected", () => {
  assert.deepEqual(
    addMute([], { kind: MUTE_KINDS.WORD, term: '  ""  ', duration: "week" }, NOW),
    [],
  )
})

test("durations set the expiry; forever never expires", () => {
  assert.equal(word("x", MUTE_DURATIONS.DAY)[0].expiresAt, NOW + DAY)
  assert.equal(word("x", MUTE_DURATIONS.WEEK)[0].expiresAt, NOW + 7 * DAY)
  assert.equal(word("x", MUTE_DURATIONS.FOREVER)[0].expiresAt, null)
})

test("expired mutes stop applying and are dropped from the active set", () => {
  const mutes = word("storm", MUTE_DURATIONS.DAY)
  const entries = [entry(1, "Storm warning")]
  assert.equal(
    partitionMutedEntries(entries, mutes, { now: NOW + DAY - 1, scope: "s" }).hidden.length,
    1,
  )
  const later = partitionMutedEntries(entries, mutes, { now: NOW + DAY, scope: "s" })
  assert.equal(later.visible, entries)
  assert.deepEqual(getActiveMutes(mutes, NOW + DAY), [])
  assert.equal(getNextMuteExpiry(mutes, NOW), NOW + DAY)
  assert.equal(getNextMuteExpiry(mutes, NOW + DAY), null)
})

test("adding the same word again replaces it", () => {
  const first = word("Storm", MUTE_DURATIONS.DAY)
  const second = word("storm", MUTE_DURATIONS.FOREVER, first)
  assert.equal(second.length, 1)
  assert.equal(second[0].expiresAt, null)
})

test("filtering keeps order, reports hidden entries and the mutes that hid them", () => {
  const mutes = word("storm", "week", word("election", "week"))
  const entries = [
    entry(1, "Election results"),
    entry(2, "Calm day"),
    entry(3, "Storm and election"),
    entry(4, "Garden tips", 2, "<p>Beware the storm</p>"),
  ]
  const { visible, hidden } = partitionMutedEntries(entries, mutes, { now: NOW, scope: "s" })
  assert.deepEqual(
    visible.map(({ id }) => id),
    [2],
  )
  assert.deepEqual(
    hidden.map(({ entry: { id } }) => id),
    [1, 3, 4],
  )
  assert.equal(hidden[1].muteIds.length, 2)
})

test("filtering returns the same array when nothing is hidden", () => {
  const entries = [entry(1, "Calm day")]
  assert.equal(partitionMutedEntries(entries, [], { now: NOW, scope: "s" }).visible, entries)
  assert.equal(
    partitionMutedEntries(entries, word("storm"), { now: NOW, scope: "s" }).visible,
    entries,
  )
})

test("source mutes apply to one feed in the current account only", () => {
  const mutes = addMute(
    [],
    { kind: MUTE_KINDS.SOURCE, feedId: 7, scope: "a", title: "Alpha Tech", duration: "day" },
    NOW,
  )
  const entries = [entry(1, "One", 7), entry(2, "Two", 8)]
  assert.deepEqual(
    partitionMutedEntries(entries, mutes, { now: NOW, scope: "a" }).visible.map(({ id }) => id),
    [2],
  )
  assert.equal(partitionMutedEntries(entries, mutes, { now: NOW, scope: "b" }).visible, entries)
  assert.equal(partitionMutedEntries(entries, mutes, { now: NOW, scope: null }).visible, entries)
})

const sourceWord = (term, feedId, mutes = [], duration = MUTE_DURATIONS.WEEK) =>
  addMute(
    mutes,
    { kind: MUTE_KINDS.SOURCE_WORD, term, feedId, scope: "a", title: "Alpha Tech", duration },
    NOW,
  )
const visibleIds = (entries, mutes, scope = "a") =>
  partitionMutedEntries(entries, mutes, { now: NOW, scope }).visible.map(({ id }) => id)

test("a word muted in one source leaves the other sources and the other accounts alone", () => {
  const entries = [
    entry(1, "Storm warning", 7),
    entry(2, "Calm day", 7),
    entry(3, "Storm warning", 8),
    entry(4, "Garden tips", 7, "<p>Beware the storm</p>"),
  ]
  const mutes = sourceWord("Storm", 7)
  assert.deepEqual(visibleIds(entries, mutes), [2, 3])
  assert.deepEqual(visibleIds(entries, mutes, "b"), [1, 2, 3, 4])
  assert.deepEqual(visibleIds(entries, mutes, null), [1, 2, 3, 4])
  // The Home band keeps the id of the source only.
  assert.deepEqual(visibleIds([{ id: 5, title: "Storm warning", feed_id: 7 }], mutes), [])
})

test("the same word in another source, everywhere, or the whole source are other mutes", () => {
  const [inSeven] = sourceWord("storm", 7)
  const other = sourceWord("storm", 8, [inSeven])
  const everywhere = word("storm", MUTE_DURATIONS.WEEK, other)
  const source = addMute(
    everywhere,
    { kind: MUTE_KINDS.SOURCE, feedId: 7, scope: "a", title: "Alpha Tech", duration: "week" },
    NOW,
  )
  assert.equal(source.length, 4)
  const extended = sourceWord("STORM", 7, source, MUTE_DURATIONS.FOREVER)
  assert.equal(extended.length, 4)
  assert.equal(extended.at(-1).expiresAt, null)
})

test("a word in one source needs both the word and the source", () => {
  const [good] = sourceWord("storm", 7)
  assert.deepEqual(sanitizeMutes([good]), [good])
  assert.deepEqual(sourceWord("  ", 7), [])
  assert.deepEqual(
    sanitizeMutes([
      { ...good, term: undefined },
      { ...good, feedId: "seven" },
      { ...good, scope: "" },
      { ...good, kind: "of-a-later-version" },
    ]),
    [],
  )
})

test("each kind keeps only its own fields", () => {
  const [good] = sourceWord("storm", 7)
  const kept = (kind) => Object.keys(sanitizeMutes([{ ...good, kind, extra: 1 }])[0])
  assert.deepEqual(kept("word"), ["id", "kind", "term", "createdAt", "expiresAt"])
  assert.deepEqual(kept("source"), [
    "id",
    "kind",
    "feedId",
    "scope",
    "title",
    "createdAt",
    "expiresAt",
  ])
})

test("the preview lists what the mute would hide, by the same rule", () => {
  const entries = [
    entry(1, "Storm warning", 7),
    entry(2, "Brainstorming", 7),
    entry(3, "Garden tips", 7, "<p>Beware the STORM</p>"),
  ]
  const term = parseMuteTerm('"Storm"')
  const matching = getEntriesMatchingTerm(entries, term)
  assert.deepEqual(
    matching.map(({ id }) => id),
    [1, 3],
  )
  assert.deepEqual(
    matching,
    partitionMutedEntries(entries, sourceWord("storm", 7), { now: NOW, scope: "a" }).hidden.map(
      (hidden) => hidden.entry,
    ),
  )
  assert.deepEqual(getEntriesMatchingTerm(entries, ""), [])
})

test("removeMute unmutes by id", () => {
  const mutes = word("storm")
  assert.deepEqual(removeMute(mutes, mutes[0].id), [])
})

test("remaining time is reported in the coarsest honest unit", () => {
  assert.deepEqual(at(0, true), { unit: "forever", count: 0 })
  assert.deepEqual(at(5 * 60 * 1000), { unit: "minutes", count: 5 })
  assert.deepEqual(at(90 * 60 * 1000), { unit: "hours", count: 2 })
  assert.deepEqual(at(3 * DAY - 1), { unit: "days", count: 3 })
})

test("sanitizing drops malformed records", () => {
  const good = word("storm")[0]
  assert.deepEqual(
    sanitizeMutes([
      good,
      null,
      { id: "x", kind: "word", term: "", expiresAt: null },
      { id: "y", kind: "source", feedId: -1, scope: "a", expiresAt: null },
      { id: "z", kind: "word", term: "ok", expiresAt: "soon" },
    ]),
    [good],
  )
  assert.deepEqual(sanitizeMutes("nope"), [])
})

// The text normalization as it was before the filter stopped normalizing the cached entry text a
// second time for every mute; kept here as the reference the faster filter must agree with.
const legacyNormalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/\s+/gu, " ")
    .trim()
const legacyEntryText = (item) => {
  const content = typeof item.content === "string" ? item.content : ""
  const snippet = content.slice(0, 1200).replaceAll(/<[^>]*>/gu, " ")
  return legacyNormalize(`${item.title ?? ""} ${snippet.slice(0, 600)}`)
}
const legacyPartition = (entries, mutes) => {
  const visible = []
  const hidden = []
  for (const item of entries) {
    const matched = mutes.filter((mute) => textMatchesMuteTerm(legacyEntryText(item), mute.term))
    if (matched.length > 0) {
      hidden.push({ entry: item, muteIds: matched.map((mute) => mute.id) })
    } else {
      visible.push(item)
    }
  }
  return { visible, hidden }
}

test("normalizing the entry text once matches every code point the same as normalizing twice", () => {
  for (let codePoint = 0; codePoint <= 0x2_ff_ff; codePoint += 1) {
    if (codePoint >= 0xd8_00 && codePoint <= 0xdf_ff) {
      continue
    }
    const text = `a${String.fromCodePoint(codePoint)}b`
    const once = legacyNormalize(text)
    if (legacyNormalize(once) !== once) {
      assert.fail(`U+${codePoint.toString(16)} normalizes differently twice`)
    }
  }
})

test("the faster filter hides exactly what the previous filter hid", () => {
  const pool = [
    "storm",
    "Café",
    "cafe",
    "İstanbul",
    "istanbul",
    "Straße",
    "ΟΔΟΣ",
    "οδος",
    "ﬁnance",
    "éte",
    "new york",
    "New York",
    "c++",
    "AI",
    "said",
    "ǅemal",
    "Ⅻ",
    "<b>bold</b>",
    "  ",
    "\n",
    "-",
  ]
  let seed = 42
  const next = (limit) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31
    return seed % limit
  }
  const text = (length) => Array.from({ length }, () => pool[next(pool.length)]).join(" ")
  const entries = Array.from({ length: 600 }, (_, index) =>
    entry(index + 1, text(1 + next(6)), 1 + next(4), `<p>${text(next(40))}</p>`),
  )
  let mutes = []
  for (const term of [
    "storm",
    "cafe",
    "istanbul",
    "strasse",
    "οδος",
    "new york",
    "c++",
    "ai",
    "ete",
  ]) {
    mutes = word(term, MUTE_DURATIONS.WEEK, mutes)
  }
  const actual = partitionMutedEntries(entries, mutes, { now: NOW, scope: "s" })
  const expected = legacyPartition(entries, mutes)
  assert.ok(expected.hidden.length > 0 && expected.visible.length > 0)
  assert.deepEqual(
    actual.visible.map(({ id }) => id),
    expected.visible.map(({ id }) => id),
  )
  assert.deepEqual(
    actual.hidden.map(({ entry: { id }, muteIds }) => [id, muteIds]),
    expected.hidden.map(({ entry: { id }, muteIds }) => [id, muteIds]),
  )
})

test("the dialog sentence never says 'from this source' for every source", () => {
  assert.equal(getMuteDescriptionKey(false, false), "mutes.source_dialog_description")
  assert.equal(getMuteDescriptionKey(false, true), "mutes.source_dialog_description")
  assert.equal(getMuteDescriptionKey(true, false), "mutes.word_dialog_description")
  assert.equal(getMuteDescriptionKey(true, true), "mutes.word_all_description")
})
