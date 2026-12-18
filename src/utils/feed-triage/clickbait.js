// Clickbait scoring (feed triage, L3): a logistic regression over explainable title/body
// features, with weights trained offline by research/feed-triage/train_clickbait.py and
// versioned in clickbait-model.json. Pure JS, no dependencies; everything runs on the device.
//
// The feature definitions mirror train_clickbait.py exactly (same names, same order, same
// arithmetic), so the emitted weights apply as trained.

import modelJson from "./clickbait-model.json" with { type: "json" }

export const CLICKBAIT_MODEL = Object.freeze(modelJson)

// Feature order is the model contract: weights[i] belongs to features[i].
export const CLICKBAIT_FEATURES = Object.freeze([...CLICKBAIT_MODEL.features])

// Strong curiosity-gap phrases score 1.0; imperative verbs that are also standard journalism
// ("Veja as fotos...") score 0.5, so legitimate uses are not drowned. Mirrors train_clickbait.py.
const CURIOSITY_STRONG = [
  // PT
  "voce nao vai acreditar",
  "nao vai acreditar",
  "nao vai adivinhar",
  "voce nao vai adivinhar",
  "o que acontece",
  "o que aconteceu",
  "o que vai acontecer",
  "vai te chocar",
  "vai te surpreender",
  "sera que",
  "como assim",
  "o que isto",
  "o detalhe",
  // EN
  "you wont believe",
  "you will never guess",
  "you wont guess",
  "you wont guess what",
  "what happened next",
  "what happens",
  "watch this",
  "the truth about",
  "you have been",
  "you re",
  "shocking",
  "unbelievable",
  "the reason why",
  "heres why",
  // ES
  "no vas a creer",
  "no lo vas a creer",
  "no vas a adivinar",
  "esto es lo que",
  "mira lo que",
  "lo que paso",
  "la verdad sobre",
  "lo que le pasa",
  "te sorprendera",
  "te chocara",
  "la razon por la que",
]
const CURIOSITY_WEAK = [
  "veja",
  "entenda",
  "saiba",
  "confira",
  "descubra",
  "por que", // PT
  "see what",
  "find out",
  "learn how",
  "discover",
  "why", // EN
  "descubre",
  "averigua",
  "mira",
  "por que", // ES
]

const SUPERLATIVE_EMOTION = [
  // PT
  "maior",
  "melhor",
  "pior",
  "nunca",
  "sempre",
  "absurdo",
  "incrivel",
  "chocante",
  "historico",
  "epico",
  "impressionante",
  "ultimo",
  "unico",
  "inedito",
  "surpreendente",
  // EN
  "greatest",
  "best",
  "worst",
  "never",
  "always",
  "absurd",
  "incredible",
  "shocking",
  "historic",
  "epic",
  "amazing",
  "unprecedented",
  "unbelievable",
  "insane",
  // ES
  "mayor",
  "mejor",
  "peor",
  "nunca",
  "siempre",
  "absurdo",
  "increible",
  "chocante",
  "historico",
  "epico",
  "impresionante",
  "inedito",
]

// Deictic pronouns without a referent in the title (demonstratives and 2nd person): bait uses
// them to address the reader directly, hard news rarely does. Mirrors train_clickbait.py.
const DEICTIC_TOKENS = new Set([
  "isso",
  "este",
  "esta",
  "esse",
  "essa",
  "disto",
  "deste",
  "dessa",
  "voce", // PT
  "this",
  "that",
  "these",
  "those",
  "you",
  "your", // EN
  "esto",
  "ese",
  "esa",
  "tu",
  "ti",
  "te", // ES
])

const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after over its their his her them they than then there these those " +
    "ao aos as com da das de do dos e em na nas no nos o os para pela pelas pelo pelos por que se " +
    "sobre um uma ate al del el en la las lo los un una y con sin yo tu el"
  ).split(" "),
)

const WORD_RE = /[\p{L}\p{N}]+/gu
const LETTER_RE = /\p{L}/gu
const UPPERCASE_RE = /\p{Lu}/u
const TITLE_MIN_WORDS = 4
const TITLE_MAX_WORDS = 22
const SHORT_BODY_WORDS = 120
const LEAD_WORDS = 60

// A feed's own threshold rises with local "not clickbait" feedback: +0.1 per 3 dismissals,
// capped at 0.95. Never sent to the server.
export const CLICKBAIT_FEED_THRESHOLD_CEILING = 0.95
export const CLICKBAIT_DISMISSALS_PER_STEP = 3
export const CLICKBAIT_FEED_STEP = 0.1

export const feedClickbaitThreshold = (baseThreshold, dismissCount) =>
  Math.min(
    CLICKBAIT_FEED_THRESHOLD_CEILING,
    baseThreshold +
      CLICKBAIT_FEED_STEP * Math.floor((dismissCount ?? 0) / CLICKBAIT_DISMISSALS_PER_STEP),
  )

const fold = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .replaceAll(/\s+/gu, " ")
    .trim()

const escapeRegExp = (value) => value.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

const STRONG_RES = CURIOSITY_STRONG.map(
  (phrase) => new RegExp(String.raw`\b${escapeRegExp(phrase)}\b`, "u"),
)
const WEAK_RES = CURIOSITY_WEAK.map(
  (phrase) => new RegExp(String.raw`\b${escapeRegExp(phrase)}\b`, "u"),
)
const SUPERLATIVE_RES = SUPERLATIVE_EMOTION.map(
  (word) => new RegExp(String.raw`\b${escapeRegExp(word)}\b`, "u"),
)

const hasAny = (foldedTitle, patterns) =>
  patterns.some((pattern) => pattern.test(foldedTitle)) ? 1 : 0

const curiosityLevel = (foldedTitle) => {
  if (hasAny(foldedTitle, STRONG_RES)) {
    return 1
  }
  return hasAny(foldedTitle, WEAK_RES) ? 0.5 : 0
}

const wordTokens = (text) => String(text ?? "").match(WORD_RE) ?? []
const contentTokens = (text) =>
  wordTokens(text).filter((word) => word.length >= 2 && !STOP_WORDS.has(word))

/**
 * The explainable features of one entry, all in [0, 1], keyed by CLICKBAIT_FEATURES order.
 * `body` is the plain text of the article (optional); the title×lead overlap and the short-body
 * features are 0 when no body is available.
 */
export const clickbaitFeatures = (title, body = "") => {
  const original = String(title ?? "")
  const folded = fold(original)
  const titleWords = wordTokens(folded)
  const content = contentTokens(folded)
  const bodyWords = body ? wordTokens(fold(body)) : []
  const leadContent = new Set(contentTokens(bodyWords.slice(0, LEAD_WORDS).join(" ")))
  const titleContent = new Set(content)
  const union = new Set([...titleContent, ...leadContent])
  const jaccard =
    union.size === 0 ? 0 : [...titleContent].filter((w) => leadContent.has(w)).length / union.size

  const letters = original.match(LETTER_RE) ?? []
  const uppercase = letters.filter((ch) => UPPERCASE_RE.test(ch)).length

  const frequencies = new Map()
  for (const word of content) {
    frequencies.set(word, (frequencies.get(word) ?? 0) + 1)
  }
  const stuffing = content.length === 0 ? 0 : Math.max(...frequencies.values()) / content.length

  const trimmed = original.trim()
  return {
    curiosity_lexicon: curiosityLevel(folded),
    question_in_title: trimmed.includes("?") ? 1 : 0,
    list_number_start: /^\d/u.test(trimmed) ? 1 : 0,
    deictic_no_referent: content.some((word) => DEICTIC_TOKENS.has(word)) ? 1 : 0,
    superlative_emotion: hasAny(folded, SUPERLATIVE_RES),
    uppercase_ratio: letters.length === 0 ? 0 : uppercase / letters.length,
    title_length_outlier:
      titleWords.length < TITLE_MIN_WORDS || titleWords.length > TITLE_MAX_WORDS ? 1 : 0,
    ends_with_colon_or_ellipsis:
      trimmed.endsWith(":") || trimmed.endsWith("…") || trimmed.endsWith("...") ? 1 : 0,
    keyword_stuffing: Math.min(1, stuffing),
    low_title_lead_overlap: body ? 1 - jaccard : 0,
    short_body: body && bodyWords.length < SHORT_BODY_WORDS ? 1 : 0,
  }
}

const sigmoid = (value) => 1 / (1 + Math.exp(-value))

/**
 * Score one entry. Returns { score, isClickbait, signals }: the logistic score, the decision
 * against `threshold` (a per-feed adjusted one when given), and the 2-3 strongest feature
 * contributions (feature names) for the tooltip.
 */
export const scoreClickbait = (title, body = "", { model = CLICKBAIT_MODEL, threshold } = {}) => {
  const features = clickbaitFeatures(title, body)
  let logit = model.bias
  const contributions = []
  for (const [index, name] of model.features.entries()) {
    const value = features[name] ?? 0
    const weight = model.weights[index] ?? 0
    logit += weight * value
    if (value > 0 && weight !== 0) {
      contributions.push({ feature: name, contribution: weight * value })
    }
  }
  const score = sigmoid(logit)
  const effectiveThreshold = threshold ?? model.threshold
  contributions.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
  return {
    score,
    isClickbait: score >= effectiveThreshold,
    threshold: effectiveThreshold,
    signals: contributions.slice(0, 3).map((entry) => entry.feature),
  }
}
