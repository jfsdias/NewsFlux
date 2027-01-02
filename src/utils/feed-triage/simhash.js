// 64-bit SimHash of a plain-text article body, computed locally in the feed-triage worker (L1).
// Two republished copies of the same article differ in a few tokens only, so their SimHashes sit
// within a small Hamming distance; two different stories do not. Pure JS, no dependencies.

import { distinctContentTokens, foldText, wordCount } from "./normalize.js" // eslint-disable-line import/extensions

// Texts shorter than this get no SimHash: too little signal for a stable fingerprint.
export const SIMHASH_MIN_WORDS = 80
// ... and texts whose normalized content has fewer distinct tokens than this are boilerplate,
// not an article: their SimHashes all land within the Hamming floor (a shared small vocabulary
// hashes alike), so the content rule must not apply to them at all.
export const SIMHASH_MIN_DISTINCT_TOKENS = 40
// A pair is a republished copy when the Hamming distance of the two 64-bit hashes is <= this.
export const SIMHASH_MAX_HAMMING = 3

const WORD_RE = /[\p{L}\p{N}]+/gu
const FNV_OFFSET = 0xc_bf_29_ce_48_42_23_25n
const FNV_PRIME = 0x00_00_01_00_00_00_01_b3n
const MASK_64 = 0xff_ff_ff_ff_ff_ff_ff_ffn

/** FNV-1a 64-bit of a string, over its UTF-16 code units (stable across platforms and runs). */
const hash64 = (text) => {
  let hash = FNV_OFFSET
  for (const unit of String(text ?? "")) {
    hash ^= BigInt(unit.codePointAt(0) ?? 0)
    hash = BigInt.asUintN(64, hash * FNV_PRIME)
  }
  return hash & MASK_64
}

/**
 * The 64-bit SimHash of a plain text, as a 16-character hex string, or null when the text has
 * fewer than SIMHASH_MIN_WORDS words. Each token occurrence adds +1/-1 to 64 bit counters; the
 * final hash has bit i set when counter i is positive (ties go to 0).
 */
export const simhash64 = (text) => {
  const plain = foldText(text)
  if (wordCount(plain) < SIMHASH_MIN_WORDS) {
    return null
  }
  const counters = Array.from({ length: 64 }, () => 0)
  for (const token of plain.match(WORD_RE) ?? []) {
    const tokenHash = hash64(token)
    for (let bit = 0; bit < 64; bit += 1) {
      counters[bit] += (tokenHash >> BigInt(bit)) & 1n ? 1 : -1
    }
  }
  let hash = 0n
  for (let bit = 0; bit < 64; bit += 1) {
    if (counters[bit] > 0) {
      hash |= 1n << BigInt(bit)
    }
  }
  return hash.toString(16).padStart(16, "0")
}

/** Hamming distance between two SimHash hex strings (null-safe: null never matches). */
export const hamming = (hashA, hashB) => {
  if (typeof hashA !== "string" || typeof hashB !== "string") {
    return null
  }
  let distance = 0
  let diff = BigInt(`0x${hashA}`) ^ BigInt(`0x${hashB}`)
  while (diff > 0n) {
    diff &= diff - 1n
    distance += 1
  }
  return distance
}

/** True when both hashes exist and sit within SIMHASH_MAX_HAMMING of each other. */
export const simhashNear = (hashA, hashB) => {
  const distance = hamming(hashA, hashB)
  return distance !== null && distance <= SIMHASH_MAX_HAMMING
}

/**
 * Whether the SimHash CONTENT rule may group this text with another at all: the text must have a
 * SimHash (>= SIMHASH_MIN_WORDS words) AND enough distinct tokens (>= SIMHASH_MIN_DISTINCT_TOKENS
 * after HTML/boilerplate stripping) for the fingerprint to carry story identity. Boilerplate-heavy
 * short content fails the second test, which is what stops 150 distinct low-vocabulary entries
 * from collapsing into one group.
 */
export const simhashEligible = (text) => {
  if (wordCount(foldText(text)) < SIMHASH_MIN_WORDS) {
    return false
  }
  return distinctContentTokens(text) >= SIMHASH_MIN_DISTINCT_TOKENS
}
