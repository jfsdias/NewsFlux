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
    "sobre um uma apos ate al del el en la las lo los un una y con"
  ).split(" "),
)

// Words of recurring formats (briefings, live pages, roundups): shared format, not shared event.
const GENERIC_WORDS = new Set(
  (
    "briefing newsletter digest roundup live update latest news story need know morning evening " +
    "daily weekly week today now top headline what why how thing podcast episode you your here " +
    "new first again more resumo dia principal noticia boletim vivo hoje agora semana novo nova " +
    "veja saiba entenda confira"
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
  raise: "raise lift hike increase eleva aumenta alta",
  cut: "cut lower reduce slash corta reduz",
  hold: "hold keep steady unchanged maintain mantem",
  rise: "rise climb sobe sobem subiu",
  fall: "fall drop cai caem caiu recua",
  quake: "earthquake quake tremor terremoto sismo",
  death: "death dead kill toll morto morte",
  strike: "strike walkout greve",
  win: "win beat beaten victory vence venceu vencem gana",
  lose: "lose defeat perde perdeu derrota pierde",
  convict: "convict condena condenado condenada",
  acquit: "acquit absolve absolvido absolvida",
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
  billion: "billion bn bi bilhao bilhoes",
  million: "million milhao milhoes",
  announce: "announce anuncia apresenta",
  merge: "merge merger fusao",
})

// Opposite outcomes: two headlines that differ on one of these report different events.
const OPPOSITES = [
  ["raise", "cut"],
  ["raise", "hold"],
  ["cut", "hold"],
  ["rise", "fall"],
  ["raise", "fall"],
  ["cut", "rise"],
  ["win", "lose"],
  ["convict", "acquit"],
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

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu
// A headline is in Title Case when at least this share of its content words (three or more,
// after the first word) start with a capital.
const TITLE_CASE_SHARE = 0.75
const TITLE_CASE_MIN_WORDS = 3

// Proper names: capitalised content words after the first word of the original title. In a Title
// Case headline ("Fire Destroys Warehouse In Oakland") capitals are the style, not names: it names
// none (null) and its words are compared as ordinary event words.
const nameWords = (title) => {
  const content = (String(title ?? "").match(WORD) ?? [])
    .slice(1)
    .filter((word) => /^\p{L}/u.test(word) && word.length > 1 && !STOP_WORDS.has(normalize(word)))
  const capitalised = content.filter((word) => /^\p{Lu}/u.test(word))
  if (
    content.length >= TITLE_CASE_MIN_WORDS &&
    capitalised.length >= content.length * TITLE_CASE_SHARE
  ) {
    return null
  }
  return new Set(capitalised.map((word) => stem(normalize(word).replaceAll(/['’].*$/gu, ""))))
}

// Verbs whose subject and object cannot swap without changing the event ("A beats B", "A vence B").
const ROLE_VERBS = new Set(["win", "lose"])
const PASSIVE_MARKERS = new Set(["by", "por", "pelo", "pela", "pelos", "pelas", "para"])

const isNumber = (token) => /^\d/u.test(token)

// The words right before each role verb (its subject) and right after it, past scores and one
// function word (its object); swapped in the passive ("B beaten 3-1 by A").
const roleWords = (sequence, words) => {
  const roles = new Map()
  const run = (from, step) => {
    const found = new Set()
    for (let at = from; sequence[at]; at += step) {
      if (!isNumber(sequence[at].token)) {
        found.add(sequence[at].token)
      }
    }
    return found
  }
  for (const [index, item] of sequence.entries()) {
    if (!item || !ROLE_VERBS.has(item.token) || roles.has(item.token)) {
      continue
    }
    const subject = run(index - 1, -1)
    let at = index + 1
    while (sequence[at] && isNumber(sequence[at].token)) {
      at += 1
    }
    const passive = PASSIVE_MARKERS.has(words[at])
    if (at < sequence.length && !sequence[at]) {
      at += 1
    }
    const object = run(at, 1)
    roles.set(item.token, passive ? { subject: object, object: subject } : { subject, object })
  }
  return roles
}

/**
 * The comparable form of one headline: weighted canonical tokens plus the opposite-outcome and
 * negation words it contains. Compute it once per entry and compare with `headlineSimilarity`.
 */
export const headlineSignature = (title) => {
  let text = normalize(title)
  for (const [phrase, replacement] of NORMALIZED_PHRASES) {
    text = text.replaceAll(phrase, ` ${replacement} `)
  }
  const found = nameWords(title)
  const titleCase = found === null
  const names = found ?? new Set()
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
  const firstIndex = new Map()
  for (const [index, item] of sequence.entries()) {
    if (item && !firstIndex.has(item.token)) {
      firstIndex.set(item.token, index)
    }
  }
  const content = sequence.filter(Boolean)
  const keys = [...tokens.keys()]
  return {
    tokens,
    titleCase,
    sequence,
    content,
    reversed: content.toReversed(),
    firstIndex,
    numbers: keys.filter((token) => isNumber(token)),
    names: keys.filter((token) => tokens.get(token) === 2),
    // Any of a Title Case headline's words may be a name.
    possibleNames: titleCase
      ? keys.filter((token) => tokens.get(token) >= 1 && !isNumber(token))
      : keys.filter((token) => tokens.get(token) === 2),
    flags: keys.filter((token) => NEGATIONS.has(token) || OPPOSITE_OF.has(token)),
    roles: roleWords(sequence, latin),
  }
}

// An event word or a name: what tells one event of a kind from another (numbers are compared on
// their own, format words never).
const isDistinctive = (token, signature) => signature.tokens.get(token) >= 1 && !isNumber(token)

// The same event word qualified differently on each side ("bank robbery" and "store robbery",
// "school closures" and "road closures", "Cloud division" and "Hardware division"): two different
// events of the same kind. Only when the word is
// written the same way in both, since a paraphrase usually rephrases it ("evacuation", "evacuated").
const differentQualifier = (left, right) => {
  for (const [token, index] of left.firstIndex) {
    const theirIndex = right.firstIndex.get(token)
    if (theirIndex === undefined || left.tokens.get(token) !== 1) {
      continue
    }
    const myQualifier = left.sequence[index - 1]
    const theirQualifier = right.sequence[theirIndex - 1]
    if (
      left.sequence[index].word === right.sequence[theirIndex].word &&
      Boolean(myQualifier) &&
      Boolean(theirQualifier) &&
      isDistinctive(myQualifier.token, left) &&
      isDistinctive(theirQualifier.token, right) &&
      !right.tokens.has(myQualifier.token) &&
      !left.tokens.has(theirQualifier.token)
    ) {
      return true
    }
  }
  return false
}

// The same words, then a different word or name on each side ("Fire destroys warehouse" and "Fire
// destroys school", "Biden meets Xi" and "Biden meets Zelensky", "... fraud in Alpha" and "...
// fraud in Beta"): one headline template filled in differently, so a different event or claim.
// Also checked from the end ("Xi meets Biden in Easton" and "Zelensky meets Biden in Easton"), where
// only a different name counts, since a rewrite often changes the opening verb or subject.
const MIN_SHARED_RUN = 2
const differentAfterSharedRun = (mine, theirs, left, right, fills) => {
  let index = 0
  while (index < mine.length && mine[index].token === theirs[index]?.token) {
    index += 1
  }
  const [myNext, theirNext] = [mine[index], theirs[index]]
  return (
    index >= MIN_SHARED_RUN &&
    myNext !== undefined &&
    theirNext !== undefined &&
    fills(myNext.token, left) &&
    fills(theirNext.token, right) &&
    !right.tokens.has(myNext.token) &&
    !left.tokens.has(theirNext.token)
  )
}
// A name, the opening word (names often lead) or any word of a Title Case headline.
const isPossibleName = (token, signature) =>
  isDistinctive(token, signature) &&
  (signature.titleCase ||
    signature.tokens.get(token) === 2 ||
    signature.content[0]?.token === token)
const differentFrameFill = (left, right) =>
  differentAfterSharedRun(left.content, right.content, left, right, isDistinctive) ||
  differentAfterSharedRun(left.reversed, right.reversed, left, right, isPossibleName)

// One side's winner is the other side's loser ("A vence B" and "B vence A").
const overlaps = (mine, theirs) => [...mine].some((token) => theirs.has(token))
const swappedRoles = (left, right) => {
  for (const [verb, mine] of left.roles) {
    const theirs = right.roles.get(verb)
    if (
      theirs &&
      (overlaps(mine.subject, theirs.object) || overlaps(mine.object, theirs.subject))
    ) {
      return true
    }
  }
  return false
}

// Both name numbers (or proper names) and share none: different figures or places, different events.
// A Title Case headline may name anything, so a name it lacks is a different name there.
const disjoint = (mine, theirs, other) =>
  mine.length > 0 && theirs.length > 0 && !mine.some((token) => other.tokens.has(token))

const hasConflict = (left, right) => {
  if (
    disjoint(left.numbers, right.numbers, right) ||
    disjoint(left.names, right.possibleNames, right) ||
    differentQualifier(left, right) ||
    differentFrameFill(left, right) ||
    swappedRoles(left, right)
  ) {
    return true
  }
  for (const token of left.flags) {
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

/**
 * True when the two signatures contradict each other in either direction: an opposite outcome, a
 * negation in one only, different numbers, names or qualifiers, the same template filled in
 * differently or swapped winner and loser. These are the matcher's "never link" vetoes, which hold
 * whatever other evidence (a semantic ranker score) says the pair is one story.
 */
export const headlineConflict = (left, right) =>
  hasConflict(left, right) || hasConflict(right, left)

// Shared event words (not format words) needed: three, or two when one is a name or a number; names
// alone (one place, "Vale Verde") are a topic, not an event.
const MIN_SHARED_EVENT_WORDS = 3
const MIN_SHARED_WITH_ANCHOR = 2

/**
 * Weighted Dice similarity of two signatures in [0, 1]: proper names count double, numbers 1.5,
 * format words a quarter. 0 when the headlines share too few event words or contradict each other
 * (opposite outcome, a negation in one only, different numbers, names or qualifiers, the same
 * template filled in differently, swapped winner and loser).
 */
export const headlineSimilarity = (left, right) => {
  let shared = 0
  let sharedEvent = 0
  let sharedAnchor = false
  let sharedBeyondNames = false
  let total = 0
  for (const [token, weight] of left.tokens) {
    total += weight
    const other = right.tokens.get(token)
    if (other !== undefined) {
      shared += Math.min(weight, other)
      sharedEvent += Number(weight > 0.25)
      sharedAnchor ||= weight > 1 || other > 1
      sharedBeyondNames ||= Math.min(weight, other) === 1 || isNumber(token)
    }
  }
  for (const [, weight] of right.tokens) {
    total += weight
  }
  if (
    total === 0 ||
    sharedEvent < (sharedAnchor ? MIN_SHARED_WITH_ANCHOR : MIN_SHARED_EVENT_WORDS) ||
    !sharedBeyondNames ||
    headlineConflict(left, right)
  ) {
    return 0
  }
  return (2 * shared) / total
}
