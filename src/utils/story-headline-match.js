// Deterministic headline similarity for Home story grouping (NF-0402, roadmap STORY-01), calibrated
// on the synthetic labelled set in fixtures/story-grouping-calibration-v1.json
// (story-grouping-calibration.test.js). Precision over recall: a pair links only with direct
// lexical evidence, never on topic alone, and opposite outcomes, negations and template titles
// never link. Pure and local; nothing is learned or stored.

// Function words (English, Portuguese, Spanish) carry no event identity.
const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after amid over its their his her them they than then there these those " +
    "ao aos as com da das de do dos e em na nas no nos o os para pela pelas pelo pelos por que se " +
    "sobre um uma apos al del el en la las lo los un una y con"
  ).split(" "),
)

// Words of recurring formats (briefings, live pages, roundups): shared format, not shared event.
const GENERIC_WORDS = new Set(
  (
    "briefing newsletter digest roundup live update latest news story need know morning evening " +
    "daily weekly week today now top headline what why how thing podcast episode you your here " +
    "new first again more resumo dia principal noticia boletim vivo hoje agora semana"
  ).split(" "),
)

// Phrases with one meaning, rewritten before splitting into words.
const PHRASES = [
  ["called off", "end"],
  ["walk out", "strike"],
  ["shut down", "close"],
  ["go up", "raise"],
  ["basis point", "point"],
  ["fake news", "disinformation"],
  ["引き上げ", " raise "],
  ["利上げ", " raise "],
  ["引き下げ", " cut "],
  ["利下げ", " cut "],
  ["据え置き", " hold "],
  ["地震", " quake "],
]

// Canonical forms for words that name the same event (after the light stemming below).
const SYNONYMS = Object.entries({
  raise: "raise lift hike increase eleva aumenta sobe alta",
  cut: "cut lower reduce slash corta reduz",
  hold: "hold keep steady unchanged maintain mantem",
  rise: "rise climb",
  fall: "fall drop",
  quake: "earthquake quake tremor terremoto sismo",
  death: "death dead kill toll morto morte",
  strike: "strike walkout greve",
  win: "win beat victory vence",
  lose: "lose defeat perde",
  open: "open unveil inaugura abre",
  close: "close shut fecha",
  approve: "approve approval aprova",
  reject: "reject rejeita",
  delay: "delay postpone adia",
  end: "end encerra encerram",
  vehicle: "car vehicle carro",
  worker: "worker staff employee trabalhador funcionario",
  unemployment: "unemployment jobless desemprego",
  flood: "flood enchente inundacao",
  evacuate: "evacuation evacuate evacuat",
  percent: "percent",
})

// Opposite outcomes: two headlines that differ on one of these report different events.
const OPPOSITES = [
  ["raise", "cut"],
  ["raise", "hold"],
  ["cut", "hold"],
  ["rise", "fall"],
  ["win", "lose"],
  ["open", "close"],
  ["open", "delay"],
  ["approve", "reject"],
]

// Words that negate what the other headline reports, end it or are a later step of it (a review,
// an appeal); present in only one, they mean a different claim or a follow-up story.
const NEGATIONS = new Set(
  (
    "not no never nor without cannot don doesn didn isn aren wasn weren won hasn haven couldn " +
    "shouldn wouldn deny reject fail false hoax end delay cancel review probe investigation inquiry " +
    "appeal lawsuit fake nao nunca nem sem nega negou rejeitou falso falsa ni sin niega nego rechaza " +
    "rechazo"
  ).split(" "),
)

const isNumber = (token) => /^\d/u.test(token)

const normalize = (text) =>
  String(text ?? "")
    .toLocaleLowerCase("en-US")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")

const stem = (word) => {
  if (/\d/u.test(word) || word.length <= 3) {
    return word
  }
  let base = word
  if (base.endsWith("coes")) {
    return `${base.slice(0, -4)}cao`
  }
  if (base.endsWith("ies") && base.length > 4) {
    return `${base.slice(0, -3)}y`
  }
  if (base.endsWith("s") && !base.endsWith("ss")) {
    base = base.slice(0, -1)
  }
  if (base.length > 5 && base.endsWith("ing")) {
    base = base.slice(0, -3)
  } else if (base.length > 4 && base.endsWith("ed")) {
    base = base.endsWith("ied") ? `${base.slice(0, -3)}y` : base.slice(0, -1)
  }
  return base
}

const GENERIC_STEMS = new Set([...GENERIC_WORDS].map((word) => stem(word)))
const canonicalByStem = new Map()
for (const [canonical, words] of SYNONYMS) {
  for (const word of words.split(" ")) {
    canonicalByStem.set(stem(normalize(word)), canonical)
  }
}
const NORMALIZED_PHRASES = PHRASES.map(([phrase, replacement]) => [normalize(phrase), replacement])
const OPPOSITE_OF = new Map()
for (const [left, right] of OPPOSITES) {
  OPPOSITE_OF.set(left, [...(OPPOSITE_OF.get(left) ?? []), right])
  OPPOSITE_OF.set(right, [...(OPPOSITE_OF.get(right) ?? []), left])
}

const CJK = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hangul}]+/gu
const KANA_OR_SPACE = /[\p{Script=Hiragana}\s\p{P}]+/gu

// Words written without spaces (Chinese, Japanese, Korean) become overlapping character pairs.
const cjkTokens = (text) =>
  text
    .split(KANA_OR_SPACE)
    .flatMap((part) => part.match(CJK) ?? [])
    .flatMap((run) =>
      run.length < 2
        ? [run]
        : Array.from({ length: run.length - 1 }, (_, index) => run.slice(index, index + 2)),
    )

// Proper names: capitalised words after the first word of the original title.
const nameWords = (title) =>
  new Set(
    (String(title ?? "").match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [])
      .slice(1)
      .filter((word) => /^\p{Lu}/u.test(word))
      .map((word) => stem(normalize(word).replaceAll(/['’].*$/gu, ""))),
  )

/**
 * The comparable form of one headline: weighted canonical tokens plus the opposite-outcome and
 * negation words it contains. Compute it once per entry and compare with `headlineSimilarity`.
 */
export const headlineSignature = (title) => {
  let text = normalize(title)
  for (const [phrase, replacement] of NORMALIZED_PHRASES) {
    text = text.replaceAll(phrase, ` ${replacement} `)
  }
  const names = nameWords(title)
  const tokens = new Map()
  // Content tokens in title order; a skipped stop word leaves a gap so only true neighbours touch.
  const sequence = []
  const latin = (text.replaceAll(CJK, " ").match(/\d+(?:[.,]\d+)*|[\p{L}\p{N}]+/gu) ?? []).map(
    (word) => (/^\d/u.test(word) ? word.replaceAll(",", ".") : word),
  )
  const cjk = cjkTokens(text)
  for (const [index, word] of [...latin, ...cjk].entries()) {
    if (
      (STOP_WORDS.has(word) && !NEGATIONS.has(word)) ||
      (word.length < 2 && !/[\d\p{Script=Han}]/u.test(word))
    ) {
      sequence.push(null)
      continue
    }
    const stemmed = stem(word)
    const token = names.has(stemmed) ? stemmed : (canonicalByStem.get(stemmed) ?? stemmed)
    let weight = 1
    if (GENERIC_STEMS.has(token)) {
      weight = 0.25
    } else if (isNumber(token)) {
      weight = 1.5
    } else if (names.has(token)) {
      weight = 2
    }
    tokens.set(token, Math.max(tokens.get(token) ?? 0, weight))
    // Character pairs overlap, so they have no meaningful neighbours.
    sequence.push(index < latin.length ? { token, word } : null)
  }
  return { tokens, sequence }
}

const isEventWord = (token, signature) => signature.tokens.get(token) === 1

const position = (signature, token) => signature.sequence.findIndex((item) => item?.token === token)

// The same word qualified differently on each side ("bank robbery" and "store robbery", "school
// closures" and "road closures"): two different events of the same kind. Only when the word is
// written the same way in both, since a paraphrase usually rephrases it ("evacuation", "evacuated").
const differentQualifier = (left, right) =>
  [...left.tokens.keys()].some((token) => {
    if (!isEventWord(token, left) || !right.tokens.has(token)) {
      return false
    }
    const mine = left.sequence[position(left, token)]
    const theirs = right.sequence[position(right, token)]
    const myQualifier = left.sequence[position(left, token) - 1]
    const theirQualifier = right.sequence[position(right, token) - 1]
    return (
      mine !== undefined &&
      mine.word === theirs?.word &&
      Boolean(myQualifier) &&
      Boolean(theirQualifier) &&
      isEventWord(myQualifier.token, left) &&
      isEventWord(theirQualifier.token, right) &&
      !right.tokens.has(myQualifier.token) &&
      !left.tokens.has(theirQualifier.token)
    )
  })

// The same opening words, then a different word on each side ("Fire destroys warehouse" and "Fire
// destroys school", "... port terminal tonight" and "... port terminal indefinitely"): one
// headline template filled in differently, so a different event or claim.
const MIN_SHARED_OPENING = 2
const differentContinuation = (left, right) => {
  const mine = left.sequence.filter(Boolean)
  const theirs = right.sequence.filter(Boolean)
  let index = 0
  while (index < mine.length && mine[index].token === theirs[index]?.token) {
    index += 1
  }
  const [myNext, theirNext] = [mine[index], theirs[index]]
  return (
    index >= MIN_SHARED_OPENING &&
    myNext !== undefined &&
    theirNext !== undefined &&
    isEventWord(myNext.token, left) &&
    isEventWord(theirNext.token, right) &&
    !right.tokens.has(myNext.token) &&
    !left.tokens.has(theirNext.token)
  )
}

// Both name numbers (or proper names) and share none: different figures or places, different events.
const disjoint = (left, right, kind) => {
  const leftKind = [...left.tokens.keys()].filter((token) => kind(token, left))
  const rightKind = [...right.tokens.keys()].filter((token) => kind(token, right))
  return (
    leftKind.length > 0 &&
    rightKind.length > 0 &&
    !leftKind.some((token) => right.tokens.has(token))
  )
}
const isName = (token, signature) => signature.tokens.get(token) === 2

const hasConflict = (left, right) => {
  if (
    disjoint(left, right, isNumber) ||
    disjoint(left, right, isName) ||
    differentQualifier(left, right) ||
    differentContinuation(left, right)
  ) {
    return true
  }
  for (const [token] of left.tokens) {
    if (NEGATIONS.has(token) && !right.tokens.has(token)) {
      return true
    }
    for (const opposite of OPPOSITE_OF.get(token) ?? []) {
      if (right.tokens.has(opposite) && !right.tokens.has(token) && !left.tokens.has(opposite)) {
        return true
      }
    }
  }
  return false
}

// Shared event words (not format words) needed: three, or two when one is a name or a number.
const MIN_SHARED_EVENT_WORDS = 3
const MIN_SHARED_WITH_ANCHOR = 2

/**
 * Weighted Dice similarity of two signatures in [0, 1]: proper names count double, numbers 1.5,
 * format words a quarter. 0 when the headlines contradict each other (opposite outcome, a
 * negation in one only, different numbers, names or qualifiers) or share too few event words.
 */
export const headlineSimilarity = (left, right) => {
  if (hasConflict(left, right) || hasConflict(right, left)) {
    return 0
  }
  let shared = 0
  let sharedEvent = 0
  let sharedAnchor = false
  let total = 0
  for (const [token, weight] of left.tokens) {
    total += weight
    const other = right.tokens.get(token)
    if (other !== undefined) {
      shared += Math.min(weight, other)
      sharedEvent += Number(weight > 0.25)
      sharedAnchor ||= weight > 1 || other > 1
    }
  }
  for (const [, weight] of right.tokens) {
    total += weight
  }
  if (
    total === 0 ||
    sharedEvent < (sharedAnchor ? MIN_SHARED_WITH_ANCHOR : MIN_SHARED_EVENT_WORDS)
  ) {
    return 0
  }
  return (2 * shared) / total
}
