/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addMute,
  getActiveMutes,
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
