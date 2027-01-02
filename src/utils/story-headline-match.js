// Deterministic headline similarity for Home story grouping (NF-0402, roadmap STORY-01), corrected
// against real headlines that are not kept here and guarded by the invented labelled set in
// fixtures/story-grouping-calibration-v2.json (story-grouping-calibration.test.js). Precision over recall: a pair links only with direct
// lexical evidence, never on topic alone, and opposite outcomes, negations and template titles
// never link. Pure and local; nothing is learned or stored.
//
// The owner's review of real groups (22 December 2026) found four ways a shared topic passed for a
// shared event, and the rules below answer them: names counted double (one film, one country), a
// year counted as a figure, a name that opens the headline was not seen as a name, and Portuguese
// question and reporting words counted as events.

// Function words (English, Portuguese, Spanish) carry no event identity.
const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after amid over its their his her them they than then there these those " +
    "who when where which while but can could may would should " +
    "ao aos as com da das de do dos e em na nas no nos o os para pela pelas pelo pelos por que se " +
    "sobre um uma apos ate ser sao foi esta estao sera seu sua seus suas mais mas ou ja entre " +
    "contra sob desde quando onde quem qual quais quanto quanta como " +
    "al del el en la las lo los un una y con"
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

// Words of rankings, reporting, dates and magnitudes: they say something in one headline, but
// sharing them is no evidence of a shared event either.
const SIDE_WORDS = new Set(
  (
    "best most worst ranking list result recap season say said tell photo video watch year month " +
    "day hour thousand million billion monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april june july august september october november december " +
    "faz fazem fez realiza deflagra conheca relembre diz dizem disse afirma foto melhor melhores pior lista resultado capitulo " +
    "temporada ano mes hora mil primeiro primeira segunda terca quarta quinta sexta sabado domingo " +
    "feira janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro"
  ).split(" "),
)

// Countries, leaders, institutions and companies in many unrelated headlines of one day: sharing
// one says little about the event.
const CONTEXT_NAMES = new Set(
  (
    "eua us usa uk eu ue brasil brazil china russia ucrania ukraine ira iran israel europa europe " +
    "trump lula bolsonaro putin stf stj pf congresso congress senado senate camara house white " +
    "governo sp rio apple google ia ai"
  ).split(" "),
)

// One spelling for names that headlines write in two ways, applied before names are read.
/** @type {Array<[RegExp, string]>} */ const NAME_ALIASES = [
  [/\bpol[ií]cia federal\b/giu, "PF"],
  [/\bsupremo tribunal federal\b/giu, "STF"],
  [/\bfederal reserve\b/giu, "Fed"],
  [/\bbanco do brasil\b/giu, "BB"],
  [/\bestados unidos\b/giu, "EUA"],
  [/\bunited states\b/giu, "US"],
  [/\bU\.\s?S\.(?:A\.)?/gu, "US"],
  [/\bs[aã]o paulo\b/giu, "SP"],
  [/\brio de janeiro\b/giu, "Rio"],
]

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
  death: "death dead die kill toll morto morte morre",
  strike: "strike walkout greve huelga",
  win: "win beat beaten victory vence venceu vencem gana",
  lose: "lose defeat perde perdeu derrota pierde",
  convict: "convict condena condenado condenada",
  acquit: "acquit absolve absolvido absolvida",
  open: "open unveil inaugura abre",
  close: "close shut fecha",
  approve: "approve approval pass aprova",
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
  overturn:
    "overturn override overridden derruba derrubam derrubou derrubado derrubada revoga revogado " +
    "revogada",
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
// an appeal, a veto overturned); present in only one, they mean a different claim or a follow-up
// story.
const NEGATION_WORDS = (
  "not no never nor without cannot don doesn didn isn aren wasn weren won hasn haven couldn " +
  "shouldn wouldn deny reject fail false hoax end delay cancel review probe investigation inquiry " +
  "appeal lawsuit fake overturn nao nunca nem sem nega negou rejeitou falso falsa ni sin niega " +
  "nego rechaza rechazo"
).split(" ")

const normalize = (text) =>
  String(text ?? "")
    .toLocaleLowerCase("en-US")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")

// Portuguese and Spanish inflections of one word ("aprova", "aprovam", "aprovado", "aprovacao"),
// longest first; what is left keeps at least MIN_STEM letters.
const ENDINGS =
  "amento imento acao icao ando endo aram eram iram ado ada ido ida ou am em ar er ir a o e".split(
    " ",
  )
const MIN_STEM = 4

const stem = (word) => {
  if (/\d/u.test(word) || word.length <= 3) {
    return word
  }
  let base = word
  if (base.endsWith("coes")) {
    base = `${base.slice(0, -4)}cao`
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
  const ending = ENDINGS.find(
    (candidate) => base.endsWith(candidate) && base.length - candidate.length >= MIN_STEM,
  )
  return ending ? base.slice(0, -ending.length) : base
}

const stemsOf = (words) => new Set([...words].map((word) => stem(word)))

const NEGATIONS = stemsOf(NEGATION_WORDS)
const GENERIC_STEMS = stemsOf(GENERIC_WORDS)
const SIDE_STEMS = stemsOf(SIDE_WORDS)
const CONTEXT_STEMS = stemsOf(CONTEXT_NAMES)
const canonicalByStem = new Map()
for (const [canonical, words] of SYNONYMS) {
  for (const word of words.split(" ")) {
    canonicalByStem.set(stem(normalize(word)), canonical)
  }
}
const EVENT_KINDS = new Set(SYNONYMS.map(([canonical]) => canonical))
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

// Proper names: content words with a capital ("Lula", "iPhone") after the first word of the original
// title, and the first word only when its capitals are not just the sentence's ("BCE", "SpaceX"). In
// a Title Case headline ("Fire Destroys Warehouse In Oakland") capitals are the style, not names: it
// names none (null) and its words are compared as ordinary event words.
const nameWords = (title) => {
  const [first, ...rest] = (String(title ?? "").match(WORD) ?? []).filter(
    (word, index) =>
      index === 0 || (/^\p{L}/u.test(word) && word.length > 1 && !STOP_WORDS.has(normalize(word))),
  )
  const capitalised = rest.filter((word) => /\p{Lu}/u.test(word))
  if (rest.length >= TITLE_CASE_MIN_WORDS && capitalised.length >= rest.length * TITLE_CASE_SHARE) {
    return null
  }
  const names = /^\p{L}.*\p{Lu}/u.test(first ?? "") ? [first, ...capitalised] : capitalised
  return new Set(names.map((word) => stem(normalize(word).replaceAll(/['’].*$/gu, ""))))
}

// Verbs whose subject and object cannot swap without changing the event ("A beats B", "A vence B").
const ROLE_VERBS = new Set(["win", "lose"])
const PASSIVE_MARKERS = new Set(["by", "por", "pelo", "pela", "pelos", "pelas", "para"])

const isNumber = (token) => /^\d/u.test(token)

// Token weights in a signature: a format or side word or a year says nothing of the event.
const FORMAT_WEIGHT = 0.1
const WORD_WEIGHT = 1
const YEAR = /^(?:19|20)\d\d$/u
const DATE = /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\(\d{1,2}\)/gu
// "2ª etapa", "16th flight" (letters after normalizing): an order, not a figure.
const ORDINAL = /\b\d+(?:a|o|st|nd|rd|th)\b/gu
// "120 mil", "1,5 mil": written out, so they read like "120.000" and "1.500".
const THOUSANDS = /(?<![\d.,])(\d+)(?:[.,](\d{1,2}))? mil\b/gu
const inThousands = (_, whole, decimals = "") => `${whole}.${decimals.padEnd(3, "0")}`
// "mais de 30", "over 20": not the exact figure, so it only contradicts one far from it.
const APPROXIMATE =
  /\b(?:mais de|menos de|pelo menos|ao menos|cerca de|quase|over|more than|at least|nearly|almost|about) (?:r\$ ?|us\$ ?|\$ ?)?(\d+(?:[.,]\d+)*)/gu
// "...; veja quem pode receber": a service line, the same under unrelated headlines.
const SERVICE_TAIL = /[;,]\s*(?:veja|entenda|confira|saiba|assista|leia|conheca|see|watch)\b[^;]*$/u
// "...; texto vai à sanção": the next step of any bill, the same under unrelated ones.
const PROCEDURE_TAIL =
  /[;,]\s*(?:o |a )?(?:texto|projeto|proposta|medida|materia|pl|pec|mp|bill)\s+(?:(?:vai|segue|volta|retorna) (?:a|ao|para)|sera (?:votad|analisad|enviad)[ao]|(?:heads|goes|moves) (?:back )?to)\b[^;]*$/u
// "suspende decisão", "derruba liminar", "blocks order": a decision about an earlier one, so another
// step of the case, like a veto overturned. "Orders" and an "order for 20 ships" are purchases.
const DECISION = String.raw`\b(?:decis(?:ao|oes|ion|ions)|liminar(?:es)?|sentencas?|ruling|orden(?! de (?:compra|pedido)\b)|order(?! for\b))\b`
const REVERSAL = new RegExp(
  String.raw`\b(?:suspen[ds]|derrub|anul|cass|revert|revo[cgk]|overturn|bloque|block|lift|revers)\p{L}* (?:(?:a|as|o|the|la|las|el) )?${DECISION}`,
  "gu",
)
// The same event in the passive voice ("order ... blocked by judge", "tem sentença anulada"): it
// does not lack the reversal the other headline reports. Not "order blocks sale", the earlier step.
const REVERSED =
  / (?:(?:suspens|suspendid|derrubad|anulad|cassad|revertid|revogad|revocad|bloquead)as?|blocked|lifted|overturned|reversed|revoked|suspended)\b/u
const FIRST_DECISION = new RegExp(DECISION, "u")
const isReversed = (text) => {
  const from = text.search(FIRST_DECISION)
  return from !== -1 && REVERSED.test(text.slice(from))
}
// The clause that says what came before ("Juros caem após Valdória publicar orçamento").
const BACKGROUND = new Set(["apos", "after", "following"])
// Portuguese or Spanish function words: there "no" means "in the", and the word before a noun is
// not its qualifier.
const ROMANCE =
  /(?:^|[^\p{L}])(?:da|das|dos|em|ao|aos|um|uma|na|nas|nos|pela|pelo|pelas|pelos|com|para|que|e|os|de|do|del|el|la|los)(?=$|[^\p{L}])/u

// Questions, explainers and opinion: about the story, often a wider one, so they need more in
// common than two reports do.
const EXPLAINER =
  /^(?:o que|os que|quem|como|por que|porque|qual|quais|quando|onde|quantos?|quantas?|entenda|saiba|confira|veja|conheca|relembre|how|why|what|who|when|where|which|things|opiniao|analise|opinion|analysis|op-ed)\b/u
const isExplainer = (text) => {
  const [first, second = ""] = text
    .split(/[:|?]\s+/u)
    .map((part) => part.replace(/^[^\p{L}]+/u, ""))
  return text.includes("?") || EXPLAINER.test(first) || EXPLAINER.test(second)
}

// "Valdória prepara multa; Miravale já multa": a second subject after the semicolon is a second story.
const hasTwoStories = (title) => /;\s+\p{Lu}/u.test(title)

// The names right after a word for "in" ("no Peru", "in Easton").
const LOCATIVES = new Set(["em", "no", "na", "nos", "nas", "in", "en"])
const placesOf = (words, sequence, isPossibleName) => {
  const places = []
  for (const [index, word] of words.entries()) {
    if (LOCATIVES.has(word)) {
      const next = sequence[index + 1] ?? sequence[index + 2]
      if (next && isPossibleName(next.token)) {
        places.push(next.token)
      }
    }
  }
  return places
}

// Every form a figure may be looked up by: itself and, from ten up, rounded (see sameFigure).
const MIN_ROUNDED = 10
const isRoundable = (figure) => /^\d+(?:\.\d{1,2})?$/u.test(figure) && Number(figure) >= MIN_ROUNDED
const figureKeysOf = (figures) => [
  ...new Set(
    figures.flatMap((figure) =>
      isRoundable(figure) ? [figure, String(Math.round(Number(figure)))] : [figure],
    ),
  ),
]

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
 * The comparable form of one headline: its canonical tokens (weight 1, format words 0.1), which of
 * them are names, figures, places and opposite-outcome or negation words, and its shape. Compute it
 * once per entry and compare with `headlineSimilarity`.
 */
export const headlineSignature = (rawTitle) => {
  let title = String(rawTitle ?? "").normalize("NFC")
  for (const [pattern, name] of NAME_ALIASES) {
    title = title.replaceAll(pattern, name)
  }
  let text = normalize(title)
  for (const [phrase, replacement] of NORMALIZED_PHRASES) {
    text = text.replaceAll(phrase, ` ${replacement} `)
  }
  const explainer = isExplainer(text)
  text = text
    .replace(SERVICE_TAIL, "")
    .replace(PROCEDURE_TAIL, "")
    .replaceAll(REVERSAL, (match) => `overturn ${match}`)
    .replaceAll(DATE, " ")
    .replaceAll(ORDINAL, " ")
    .replaceAll(THOUSANDS, inThousands)
  const romance = ROMANCE.test(text)
  const approximate = new Set(
    [...text.matchAll(APPROXIMATE)].map(([, figure]) => figure.replaceAll(",", ".")),
  )
  const found = nameWords(title)
  const titleCase = found === null
  const capitalised = found ?? new Set()
  const tokens = new Map()
  const sideWords = new Set()
  // Content tokens in title order; a skipped stop word leaves a gap so only true neighbours touch.
  const sequence = []
  const latin = (text.replaceAll(CJK, " ").match(/\d+(?:[.,]\d+)*|[\p{L}\p{N}]+/gu) ?? []).map(
    (word) => (/^\d/u.test(word) ? word.replaceAll(",", ".") : word),
  )
  const cjk = cjkTokens(text)
  for (const [index, word] of [...latin, ...cjk].entries()) {
    if (
      (STOP_WORDS.has(word) && (!NEGATIONS.has(word) || (word === "no" && romance))) ||
      (word.length < 2 && !/[\d\p{Script=Han}]/u.test(word))
    ) {
      sequence.push(null)
      continue
    }
    const stemmed = stem(word)
    const token = capitalised.has(stemmed) ? stemmed : (canonicalByStem.get(stemmed) ?? stemmed)
    const isFormat = GENERIC_STEMS.has(token)
    const isSide = SIDE_STEMS.has(token) || SIDE_STEMS.has(stemmed) || YEAR.test(token)
    if (isSide && !isFormat) {
      sideWords.add(token)
    }
    tokens.set(
      token,
      Math.max(tokens.get(token) ?? 0, isFormat || isSide ? FORMAT_WEIGHT : WORD_WEIGHT),
    )
    // Character pairs overlap, so they have no meaningful neighbours.
    sequence.push(index < latin.length ? { token, word } : null)
  }
  const firstIndex = new Map()
  for (const [index, item] of sequence.entries()) {
    if (item && !firstIndex.has(item.token)) {
      firstIndex.set(item.token, index)
    }
  }
  const isContent = (item) => item && tokens.get(item.token) === WORD_WEIGHT
  const content = sequence.filter((item) => isContent(item))
  const background = latin.findIndex((word) => BACKGROUND.has(word))
  const keys = [...tokens.keys()]
  const counted = keys.filter((token) => tokens.get(token) === WORD_WEIGHT)
  const names = new Set(counted.filter((token) => capitalised.has(token) && !isNumber(token)))
  const numbers = counted.filter((token) => isNumber(token))
  const figures = numbers.filter((token) => !approximate.has(token))
  return {
    tokens,
    sideWords,
    names,
    figures,
    figureKeys: figureKeysOf(figures),
    approximate: numbers.filter((token) => approximate.has(token)),
    years: keys.filter((token) => YEAR.test(token)),
    // Any of a Title Case headline's words may be a name.
    places: placesOf(latin, sequence, (token) =>
      titleCase ? tokens.get(token) === WORD_WEIGHT && !isNumber(token) : names.has(token),
    ),
    flags: keys.filter((token) => NEGATIONS.has(token) || OPPOSITE_OF.has(token)),
    roles: roleWords(sequence, latin),
    opening: sequence.find(Boolean)?.token,
    sequence,
    content,
    // What the headline reports, without what came before it; empty when it names no background.
    main: sequence.slice(0, Math.max(background, 0)).filter((item) => isContent(item)),
    firstIndex,
    titleCase,
    romance,
    reversed: isReversed(text),
    explainer,
    twoStories: hasTwoStories(title),
  }
}

// An event word or a name: what tells one event of a kind from another (figures are compared on
// their own, format words never).
const isDistinctive = (token, { tokens }) => tokens.get(token) === WORD_WEIGHT && !isNumber(token)

// Written in lower case where a name would have a capital: not a name.
const isPlainWord = (token, { tokens, names, opening, titleCase }) =>
  tokens.has(token) && !names.has(token) && opening !== token && !titleCase

// A name in either headline. The capital of an opening word says nothing, so there the other
// headline decides: a name unless it writes the word elsewhere in lower case.
const isName = (token, mine, theirs) =>
  mine.names.has(token) ||
  theirs.names.has(token) ||
  (mine.opening === token &&
    isDistinctive(token, mine) &&
    !EVENT_KINDS.has(token) &&
    (!theirs.tokens.has(token) || theirs.opening === token))

const isEventWord = (token, mine, theirs) =>
  isDistinctive(token, mine) && !isName(token, mine, theirs) && !isName(token, theirs, mine)

const lacksAll = (items, { tokens }) => items.every(({ token }) => !tokens.has(token))

// The same event word qualified differently on each side ("bank robbery" and "store robbery",
// "school closures" and "road closures", "Cloud division" and "Hardware division"): two different
// events of the same kind. English only, where a noun before a noun qualifies it and is singular: a
// verb ("passes bill", "approves bill") or a Portuguese word order says nothing.
const VERB_OR_PLURAL = /(?:[^s]s|ed|ing|en)$/u
const differentQualifier = (left, right) => {
  if (left.romance || right.romance) {
    return false
  }
  for (const [token, index] of left.firstIndex) {
    const theirIndex = right.firstIndex.get(token)
    if (theirIndex === undefined || !isDistinctive(token, left)) {
      continue
    }
    const mine = left.sequence[index - 1]
    const theirs = right.sequence[theirIndex - 1]
    if (
      left.sequence[index].word === right.sequence[theirIndex].word &&
      mine &&
      theirs &&
      !VERB_OR_PLURAL.test(mine.word) &&
      !VERB_OR_PLURAL.test(theirs.word) &&
      isDistinctive(mine.token, left) &&
      isDistinctive(theirs.token, right) &&
      lacksAll([mine], right) &&
      lacksAll([theirs], left)
    ) {
      return true
    }
  }
  return false
}

// One headline template filled in differently ("Fire destroys warehouse in Easton" and "Fire
// destroys school in Easton", "... fraud in Alpha" and "... fraud in Beta"): the same words, one or
// two different ones, then the same words again or the end. Long headlines that share this much are
// rewrites ("... for allegedly misleading buyers", "... for allegedly deceiving buyers"), unless
// what differs is a name. Read in both directions, and against a passive ("X destroyed by fire").
const MIN_SHARED_RUN = 2
const MAX_FILL = 2
const MIN_SHARED_IN_REWRITE = 6
const FILL_SIZES = Array.from({ length: MAX_FILL * MAX_FILL }, (_, index) => [
  Math.floor(index / MAX_FILL) + 1,
  (index % MAX_FILL) + 1,
])
const namesSomething = (items, { names, titleCase }) =>
  titleCase || items.some(({ token }) => names.has(token))
// The rest of the two headlines agrees as far as the shorter one goes.
const sameStart = (mine, theirs) => {
  const length = Math.min(mine.length, theirs.length)
  return (
    (length > 0 || mine.length === theirs.length) &&
    mine.slice(0, length).every(({ token }, index) => token === theirs[index].token)
  )
}
const isFilledDifferently = (mine, theirs, left, right, short) => {
  let run = 0
  while (run < mine.length && mine[run].token === theirs[run]?.token) {
    run += 1
  }
  if (
    run < MIN_SHARED_RUN ||
    !mine.slice(0, run).some(({ token }) => isEventWord(token, left, right))
  ) {
    return false
  }
  return FILL_SIZES.some(([mySize, theirSize]) => {
    const myFill = mine.slice(run, run + mySize)
    const theirFill = theirs.slice(run, run + theirSize)
    return (
      myFill.length === mySize &&
      theirFill.length === theirSize &&
      sameStart(mine.slice(run + mySize), theirs.slice(run + theirSize)) &&
      lacksAll(myFill, right) &&
      lacksAll(theirFill, left) &&
      // Two figures are judged on their own (see differentFigures).
      ![...myFill, ...theirFill].every(({ token }) => isNumber(token)) &&
      (short || (namesSomething(myFill, left) && namesSomething(theirFill, right)))
    )
  })
}
// The same short template with two or more words changed in place ("Teachers strike closes schools in
// Easton", "Doctors strike closes hospitals in Easton"). After a shared name the same shape is a
// rewrite about it ("Acme lança plano verde", "Acme divulga plano rural"), unless a changed word
// says whose event it is ("Easton teachers strike", "Easton doctors strike").
const isSameFrame = (mine, theirs, left, right) => {
  if (mine.length !== theirs.length) {
    return false
  }
  const changed = mine.filter(({ token }, index) => token !== theirs[index].token)
  const others = theirs.filter(({ token }, index) => token !== mine[index].token)
  const before = mine.slice(0, mine.indexOf(changed[0]))
  return (
    changed.length > 1 &&
    mine.length - changed.length >= MIN_SHARED_RUN &&
    lacksAll(changed, right) &&
    lacksAll(others, left) &&
    (!before.some(({ token }) => isName(token, left, right)) ||
      changed.some((item) => {
        const next = mine[mine.indexOf(item) + 1]
        return next && EVENT_KINDS.has(next.token) && right.tokens.has(next.token)
      })) &&
    ![...changed, ...others].some(({ token }) => isNumber(token))
  )
}
const differentFrameFill = (left, right) => {
  const [mine, theirs] = [left.content, right.content]
  const [myEnd, theirEnd] = [mine.toReversed(), theirs.toReversed()]
  const shared = mine.filter(({ token }) => right.tokens.has(token)).length
  const short = shared < MIN_SHARED_IN_REWRITE
  if (short && isSameFrame(mine, theirs, left, right)) {
    return true
  }
  return [
    [mine, theirs],
    [myEnd, theirEnd],
    [myEnd, theirs],
    [mine, theirEnd],
  ].some(([ours, others]) => isFilledDifferently(ours, others, left, right, short))
}

// The same event word completed by a different name ("tariffs on China" and "tariffs on Canada").
const nextWords = ({ sequence }, index) =>
  sequence
    .slice(index + 1)
    .filter(Boolean)
    .slice(0, 2)
const differentCompletion = (left, right) => {
  for (const [token, index] of left.firstIndex) {
    const theirIndex = right.firstIndex.get(token)
    if (theirIndex === undefined || !isEventWord(token, left, right)) {
      continue
    }
    const mine = nextWords(left, index)
    const theirs = nextWords(right, theirIndex)
    if (
      mine.length > 0 &&
      theirs.length > 0 &&
      isDistinctive(mine[0].token, left) &&
      isDistinctive(theirs[0].token, right) &&
      namesSomething(mine.slice(0, 1), left) &&
      namesSomething(theirs.slice(0, 1), right) &&
      lacksAll(mine, right) &&
      lacksAll(theirs, left)
    ) {
      return true
    }
  }
  return false
}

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

// One figure, or the same one rounded ("61.8" and "62"; never "11.25" and "10.75").
const sameFigure = (mine, theirs) => {
  if (mine === theirs) {
    return true
  }
  const [left, right] = [Number(mine), Number(theirs)]
  return (
    isRoundable(mine) &&
    isRoundable(theirs) &&
    Number.isInteger(left) !== Number.isInteger(right) &&
    Math.round(left) === Math.round(right)
  )
}
// An approximate figure ("mais de 30") agrees with one near it (34, never 100).
const MAX_APPROXIMATE_RATIO = 1.5
const amountOf = (figure) =>
  Number(/^\d{1,3}(?:\.\d{3})+$/u.test(figure) ? figure.replaceAll(".", "") : figure)
const isNear = (mine, theirs) => {
  const [low, high] = [amountOf(mine), amountOf(theirs)].toSorted((a, b) => a - b)
  return mine === theirs || high <= low * MAX_APPROXIMATE_RATIO
}
// Two headlines with exact figures must share one, whatever else is approximate: the story index
// looks groups up by them (home-editorial-intelligence.js).
const shareFigure = (left, right) =>
  left.figures.length > 0 && right.figures.length > 0
    ? left.figures.some((mine) => right.figures.some((theirs) => sameFigure(mine, theirs)))
    : [...left.figures, ...left.approximate].some((mine) =>
        [...right.figures, ...right.approximate].some((theirs) => isNear(mine, theirs)),
      )
const hasFigures = ({ figures, approximate }) => figures.length + approximate.length > 0
const differentFigures = (left, right) =>
  (hasFigures(left) && hasFigures(right) && !shareFigure(left, right)) ||
  // A shared year proves nothing, but two different ones are two editions of one headline.
  (left.years.length > 0 &&
    right.years.length > 0 &&
    !left.years.some((year) => right.years.includes(year)))

// Both name somebody or somewhere and share none: different people or places, different events. A
// Title Case headline may name anything the other does not write as a plain word.
const possibleNames = (mine, theirs) =>
  [...mine.tokens.keys()].filter(
    (token) =>
      isDistinctive(token, mine) &&
      (isName(token, mine, theirs) || (mine.titleCase && !isPlainWord(token, theirs))),
  )
const differentNames = (left, right) => {
  if (left.names.size === 0 && right.names.size === 0) {
    return false
  }
  const mine = possibleNames(left, right)
  return (
    mine.length > 0 &&
    possibleNames(right, left).length > 0 &&
    !mine.some((token) => right.tokens.has(token))
  )
}

// Each says where, and neither place is in the other ("no Rio" and "em São Paulo").
const differentPlaces = (left, right) =>
  left.places.length > 0 &&
  right.places.length > 0 &&
  !left.places.some((token) => right.tokens.has(token)) &&
  !right.places.some((token) => left.tokens.has(token))

// One headline only repeats the other in its background clause ("Juros caem após Valdória publicar
// orçamento" and "Valdória publica orçamento"): a reaction, or a later event.
const MIN_MAIN_WORDS = 2
const isAboutBackground = ({ main }, theirs) =>
  main.length >= MIN_MAIN_WORDS && lacksAll(main, theirs)

const hasConflict = (left, right) => {
  if (
    isAboutBackground(left, right) ||
    differentFigures(left, right) ||
    differentNames(left, right) ||
    differentPlaces(left, right) ||
    differentQualifier(left, right) ||
    differentFrameFill(left, right) ||
    differentCompletion(left, right) ||
    swappedRoles(left, right)
  ) {
    return true
  }
  for (const token of left.flags) {
    if (
      NEGATIONS.has(token) &&
      !right.tokens.has(token) &&
      // "no" is no negation when the other headline shows the pair to be in Portuguese.
      !(token === "no" && right.romance) &&
      !(token === "overturn" && right.reversed)
    ) {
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
 * negation in one only, different figures, names, places or qualifiers, the same template filled in
 * differently or swapped winner and loser. These are the matcher's "never link" vetoes, which hold
 * whatever other evidence (a semantic ranker score) says the pair is one story.
 */
export const headlineConflict = (left, right) =>
  hasConflict(left, right) || hasConflict(right, left)

// What a shared or missing word weighs in the comparison of two headlines, in twentieths of an event
// word (whole numbers, so a pair scores exactly the same in either order). A name says who or where,
// not what happened, and the names of every day's news say little even of that.
const COMPARED = { event: 20, name: 15, contextName: 8, format: 2 }

// Shared words needed: three, or two when one is a name or a figure (a word that opens both headlines
// may be a name, but is no proof of one). Names alone
// ("Vale Verde", one film) are a topic, not an event, unless three of them share a figure (one
// product release).
const MIN_SHARED_EVENT_WORDS = 3
const MIN_SHARED_WITH_ANCHOR = 2
const MIN_NAMES_WITH_FIGURE = 3

// Factors on the similarity when the headlines may be about more, or less, than one event.
const EXPLAINER_FACTOR = 0.8
const TWO_STORIES_FACTOR = 0.7
const NO_ANCHOR_FACTOR = 0.85

const wordKind = (token, mine, theirs) => {
  if (mine.tokens.get(token) !== WORD_WEIGHT) {
    return "format"
  }
  if (CONTEXT_STEMS.has(token)) {
    return "contextName"
  }
  return isNumber(token) || isEventWord(token, mine, theirs) ? "event" : "name"
}

const compareWords = (left, right) => {
  const found = { shared: 0, total: 0, events: 0, anchors: 0, names: 0, openings: 0 }
  for (const token of left.tokens.keys()) {
    const kind = wordKind(token, left, right)
    found.total += COMPARED[kind]
    if (!right.tokens.has(token)) {
      continue
    }
    found.shared += COMPARED[kind]
    if (kind === "format") {
      continue
    }
    if (isNumber(token)) {
      found.anchors += 1
    } else if (kind === "event") {
      found.events += 1
    } else if (kind === "contextName" || left.names.has(token) || right.names.has(token)) {
      found.anchors += 1
      found.names += 1
    } else {
      found.openings += 1
    }
  }
  for (const token of right.tokens.keys()) {
    found.total += COMPARED[wordKind(token, right, left)]
  }
  return found
}

/**
 * Weighted Dice similarity of two signatures in [0, 1]: event words and figures count whole, names
 * less, format words a tenth; lower for an explainer, a headline of two stories or a pair with no
 * name or figure in common. 0 when the headlines share too few event words or contradict each other
 * (see `headlineConflict`).
 */
export const headlineSimilarity = (left, right) => {
  const { shared, total, events, anchors, names, openings } = compareWords(left, right)
  if (
    total === 0 ||
    events + openings + anchors < (anchors > 0 ? MIN_SHARED_WITH_ANCHOR : MIN_SHARED_EVENT_WORDS) ||
    (events === 0 && (names < MIN_NAMES_WITH_FIGURE || names === anchors)) ||
    headlineConflict(left, right)
  ) {
    return 0
  }
  return (
    ((2 * shared) / total) *
    (left.explainer ? EXPLAINER_FACTOR : 1) *
    (right.explainer ? EXPLAINER_FACTOR : 1) *
    (left.twoStories === right.twoStories ? 1 : TWO_STORIES_FACTOR) *
    (anchors === 0 ? NO_ANCHOR_FACTOR : 1)
  )
}
