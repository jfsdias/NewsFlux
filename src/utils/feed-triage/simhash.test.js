/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  hamming,
  simhash64,
  SIMHASH_MAX_HAMMING,
  SIMHASH_MIN_DISTINCT_TOKENS,
  SIMHASH_MIN_WORDS,
  simhashEligible,
  simhashNear,
} from "./simhash.js"

// A representative article body of ~180 words, written for this test.
const BASE_TEXT = [
  "A city council approved on Tuesday a new package of measures to reduce traffic congestion in the",
  "central districts, including expanded bus lanes, a congestion charge for private cars entering",
  "the historic center on weekdays, and stricter parking rules for residents and visitors alike.",
  "The mayor said the decision follows two years of studies and public consultations with neighborhood",
  "associations, transport operators, and local shop owners who fear losing customers if driving becomes",
  "more expensive. The package also includes investments in cycling infrastructure, with twelve new",
  "kilometers of protected bike lanes planned for the next three years, and a subsidy for electric",
  "vehicles used by delivery companies. Opposition parties criticized the timeline, arguing that the",
  "measures should have been implemented before the summer tourist season. Environmental groups",
  "welcomed the decision but asked for faster implementation of the congestion charge, which is",
  "expected to start next year. Experts noted that similar programs in other cities reduced central",
  "traffic by about twenty percent within the first twelve months of operation.",
].join(" ")

// The same article with one sentence replaced by another of similar length (a republished copy with
// an updated paragraph).
const ONE_PARAGRAPH_CHANGED = BASE_TEXT.replace(
  "The mayor said the decision follows two years of studies",
  "The council president said the vote closes a debate that lasted two full years",
)

const DIFFERENT_TEXT = [
  "The national football team secured a place in the final after a dramatic penalty shootout against the",
  "defending champions, with the goalkeeper saving two penalties in the second half of the match. The",
  "coach praised the team's discipline and said the preparation focused on set pieces and mental",
  "strength during the week in the training camp. Thousands of fans gathered in the capital's main",
  "square to celebrate the victory late into the night, waving flags and singing the national anthem.",
  "The federation announced a bonus for each player and a parade through the city center on Friday.",
  "Rival clubs congratulated the team, while sports commentators debated whether the defensive",
  "strategy used in the second half could be repeated in the final against a stronger opponent.",
].join(" ")

test("simhash64 returns null below the minimum word count", () => {
  const short = "A short text with only a few words in it, far below the limit."
  assert.ok(short.split(" ").length < SIMHASH_MIN_WORDS)
  assert.equal(simhash64(short), null)
  assert.equal(simhash64(""), null)
})

test("an identical copy hashes to the same value (hamming 0)", () => {
  const hashA = simhash64(BASE_TEXT)
  const hashB = simhash64(`${BASE_TEXT} `) // trailing whitespace changes nothing
  assert.match(hashA, /^[0-9a-f]{16}$/u)
  assert.equal(hashA, hashB)
  assert.equal(hamming(hashA, hashB), 0)
  assert.ok(simhashNear(hashA, hashB))
})

test("a copy with one paragraph changed stays within the near-duplicate distance", () => {
  const hashA = simhash64(BASE_TEXT)
  const hashB = simhash64(ONE_PARAGRAPH_CHANGED)
  const distance = hamming(hashA, hashB)
  assert.ok(
    distance <= SIMHASH_MAX_HAMMING,
    `expected hamming <= ${SIMHASH_MAX_HAMMING}, got ${distance}`,
  )
  assert.ok(simhashNear(hashA, hashB))
})

test("a different story is far away in Hamming distance", () => {
  const hashA = simhash64(BASE_TEXT)
  const hashB = simhash64(DIFFERENT_TEXT)
  const distance = hamming(hashA, hashB)
  assert.ok(distance > 3 * SIMHASH_MAX_HAMMING, `expected a large distance, got ${distance}`)
  assert.equal(simhashNear(hashA, hashB), false)
})

test("hamming is null-safe", () => {
  assert.equal(hamming(null, "0000000000000000"), null)
  assert.equal(simhashNear(null, null), false)
  assert.equal(simhashNear(simhash64(BASE_TEXT), null), false)
})

test("simhashEligible requires enough distinct tokens, not just enough words", () => {
  // A real article body: many words AND a large vocabulary.
  assert.ok(simhashEligible(BASE_TEXT))
  // Boilerplate-heavy content: >= SIMHASH_MIN_WORDS words from a tiny shared vocabulary (the old
  // e2e mock body) gets a SimHash but is NOT eligible for the content rule.
  const filler = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor "
  const boilerplate = filler.repeat(10)
  assert.ok(boilerplate.split(" ").length >= SIMHASH_MIN_WORDS, "long enough to hash")
  assert.ok(simhash64(boilerplate) !== null, "it does get a SimHash")
  assert.ok(!simhashEligible(boilerplate), "but its vocabulary is below the distinct-token floor")
  assert.ok(
    simhash64(boilerplate) !== null &&
      simhashNear(simhash64(`${boilerplate} const x = 1`), simhash64(`${boilerplate} const x = 2`)),
    "such texts (differing in one tiny token) all hash within the Hamming floor — the mass-collapse source",
  )
  // Too short: no SimHash at all.
  assert.ok(!simhashEligible("A short text with only a few words in it."))
  assert.ok(SIMHASH_MIN_DISTINCT_TOKENS >= 40)
})
