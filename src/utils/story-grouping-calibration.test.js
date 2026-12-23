/* eslint-disable import/extensions */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

import { groupHomeStories, HEADLINE_LINK_THRESHOLD } from "./home-editorial-intelligence.js"
import { headlineSignature, headlineSimilarity } from "./story-headline-match.js"
/* eslint-enable import/extensions */

// Story calibration set v2: synthetic labelled headlines (English, Brazilian Portuguese and
// Japanese; paraphrases across sources, templated titles, look-alike events and, from entry 111 on,
// the shapes the owner's review of real groups found wrong or missed). `story` is the label; `split`
// keeps the tune half apart from the holdout half, which was only measured in version 1. The version
// 2 entries were all seen while the matcher was corrected: they guard against a regression and are
// not a blind measurement. Changing the file changes the measurement: update the hash deliberately.
const FIXTURE_URL = new URL("fixtures/story-grouping-calibration-v2.json", import.meta.url)
const FIXTURE_SHA256 = "acd1b9c65e132b4706933c5a2bb6f0d5f321f9612eb1c17a2ee174f847eea9e1"
const raw = readFileSync(FIXTURE_URL)
const fixture = JSON.parse(raw)
const HOUR_MS = 3_600_000
const WINDOW_HOURS = 24
const SWEEP = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]

// Reference copy of the matcher before calibration (main @ 984cc37d): every content word of the
// shorter headline must appear in the longer one. Kept only to pin the "before" numbers.
const LEGACY_STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after amid over today now ao aos as com da das de do dos e em na nas o os " +
    "para pela pelas pelo pelos por que se sobre um uma hoje agora al del el en la las lo los " +
    "un una y con hoy ahora"
  ).split(" "),
)
const LEGACY_CONTRADICTIONS = new Set(
  (
    "not no never nor without cannot don doesn didn isn aren wasn weren won hasn haven couldn " +
    "shouldn wouldn deny denies denied reject rejects rejected fail fails failed false fake hoax " +
    "nao nunca nem sem nega negou rejeita rejeitou falso falsa ni sin niega nego rechaza rechazo"
  ).split(" "),
)
const legacyWords = (title) =>
  new Set(
    (
      String(title ?? "")
        .toLocaleLowerCase("en-US")
        .normalize("NFKD")
        .replaceAll(/\p{M}/gu, "")
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((word) => (word.length > 1 || /\d/u.test(word)) && !LEGACY_STOP_WORDS.has(word)),
  )
const legacySameHeadline = (leftTitle, rightTitle) => {
  const left = legacyWords(leftTitle)
  const right = legacyWords(rightTitle)
  const [short, long] = left.size <= right.size ? [left, right] : [right, left]
  if (short.size < 4 || short.size / long.size < 0.75) {
    return false
  }
  return (
    [...short].every((word) => long.has(word)) &&
    ![...long].some((word) => !short.has(word) && LEGACY_CONTRADICTIONS.has(word))
  )
}

// Pairs the matcher decides: different sources within the Home story window.
const comparablePairs = () => {
  const pairs = []
  for (const [index, left] of fixture.entries.entries()) {
    for (const right of fixture.entries.slice(index + 1)) {
      if (left.feed !== right.feed && Math.abs(left.ageHours - right.ageHours) <= WINDOW_HOURS) {
        pairs.push({ left, right, same: left.story === right.story })
      }
    }
  }
  return pairs
}

const inSplit = (pairs, split) =>
  split === "all"
    ? pairs
    : pairs.filter(({ left, right }) => left.split === split && right.split === split)

const precisionRecall = (pairs, linked) => {
  let truePairs = 0
  let predicted = 0
  let correct = 0
  for (const pair of pairs) {
    const isLinked = linked(pair)
    truePairs += Number(pair.same)
    predicted += Number(isLinked)
    correct += Number(pair.same && isLinked)
  }
  return {
    precision: predicted === 0 ? 1 : correct / predicted,
    recall: truePairs === 0 ? 1 : correct / truePairs,
  }
}

const signatures = new Map()
const signatureOf = (item) => {
  if (!signatures.has(item.id)) {
    signatures.set(item.id, headlineSignature(item.title))
  }
  return signatures.get(item.id)
}
const scoreOf = ({ left, right }) => headlineSimilarity(signatureOf(left), signatureOf(right))
const similar = (left, right) =>
  headlineSimilarity(headlineSignature(left), headlineSignature(right))
const round = (value) => Math.round(value * 1000) / 1000
const isLinked = (left, right) => similar(left, right) >= HEADLINE_LINK_THRESHOLD

test("the story calibration set v2 is the frozen version and covers its premises", () => {
  assert.equal(createHash("sha256").update(raw).digest("hex"), FIXTURE_SHA256)
  assert.equal(fixture.version, 2)
  assert.equal(new Set(fixture.entries.map(({ id }) => id)).size, fixture.entries.length)
  assert.deepEqual(new Set(fixture.entries.map(({ lang }) => lang)), new Set(["en", "pt", "ja"]))
  assert.deepEqual(new Set(fixture.entries.map(({ split }) => split)), new Set(["tune", "holdout"]))
  const pairs = comparablePairs()
  for (const split of ["tune", "holdout"]) {
    const scoped = inSplit(pairs, split)
    assert.ok(scoped.filter(({ same }) => same).length >= 10, split)
    assert.ok(scoped.filter(({ same }) => !same).length >= 100, split)
  }
})

test("before calibration: the old matcher's pairwise precision and recall", () => {
  const pairs = comparablePairs()
  const legacy = (split) => {
    const { precision, recall } = precisionRecall(inSplit(pairs, split), ({ left, right }) =>
      legacySameHeadline(left.title, right.title),
    )
    return { precision: round(precision), recall: round(recall) }
  }
  assert.deepEqual(legacy("tune"), { precision: 0.7, recall: 0.226 })
  assert.deepEqual(legacy("holdout"), { precision: 0.5, recall: 0.115 })
  assert.deepEqual(legacy("all"), { precision: 0.625, recall: 0.167 })
})

test("after calibration: no false merge and recall floors, tune and holdout", (t) => {
  const pairs = comparablePairs()
  // Entries 81-110 (Title Case, one template filled in differently, swapped winner and loser) were
  // added after the post-release audit: the 0.40 matcher before it scored them precision 0.793,
  // 0.619 and 0.643 (tune, holdout, all) with recall 0.885, 0.65 and 0.735.
  // Entries 111 on came with the 0.50 matcher, which asks for more in common: the 0.40 matcher before
  // it scored version 2 precision 0.591, 0.667 and 0.620 (tune, holdout, all) with recall 0.839,
  // 0.692 and 0.733.
  const floors = { tune: 0.9, holdout: 0.65, all: 0.78 }
  for (const [split, floor] of Object.entries(floors)) {
    const { precision, recall } = precisionRecall(
      inSplit(pairs, split),
      (pair) => scoreOf(pair) >= HEADLINE_LINK_THRESHOLD,
    )
    t.diagnostic(`${split}: precision ${precision.toFixed(3)}, recall ${recall.toFixed(3)}`)
    assert.equal(precision, 1, split)
    assert.ok(recall >= floor, `${split} recall ${recall}`)
  }
})

// The threshold itself was chosen on real headlines, which are not kept here: 0.45 joined wrong pairs
// and 0.55 lost a quarter of the right links. The synthetic set has to agree with that choice.
test("the threshold is the lowest on the sweep that links no false pair", () => {
  const falsePairs = comparablePairs().filter(({ same }) => !same)
  const worstFalse = Math.max(...falsePairs.map((pair) => scoreOf(pair)))
  assert.equal(
    SWEEP.find((threshold) => threshold > worstFalse),
    HEADLINE_LINK_THRESHOLD,
  )
})

test("end to end, Home story grouping on the calibration set never merges two stories", () => {
  const now = Date.parse(fixture.now)
  const entries = fixture.entries.map((item) => ({
    id: item.id,
    feed_id: item.feed,
    feed: { id: item.feed },
    title: item.title,
    published_at: new Date(now - item.ageHours * HOUR_MS).toISOString(),
  }))
  const storyOf = new Map(fixture.entries.map((item) => [item.id, item.story]))
  const groups = groupHomeStories(entries)
  for (const group of groups) {
    assert.equal(new Set(group.entries.map(({ id }) => storyOf.get(id))).size, 1)
  }
  const grouped = groups.reduce((sum, group) => sum + group.entries.length, 0)
  assert.ok(grouped >= 30, `grouped entries ${grouped}`)
})

test("the matcher's rules on small cases", () => {
  const linked = (left, right) => similar(left, right) >= HEADLINE_LINK_THRESHOLD
  // Paraphrase, reordered, inflected, synonyms.
  assert.ok(
    linked("Pine Valley wildfire forces evacuations", "Wildfire near Pine Valley: town evacuated"),
  )
  assert.ok(
    linked(
      "Banco Central eleva juros para 11,25%",
      "Juros sobem para 11,25%, decide Banco Central",
    ),
  )
  assert.ok(linked("日銀が政策金利を引き上げ", "日銀、政策金利の引き上げを決定"))
  // Opposite outcome, negation in one only, different figures or places.
  assert.equal(similar("Central bank raises rates to 4.5%", "Central bank cuts rates to 4.5%"), 0)
  assert.equal(
    similar("Senate passes harbor funding bill", "Senate passes no harbor funding bill"),
    0,
  )
  assert.equal(
    similar("Quake of magnitude 6.2 hits Northport", "Quake of magnitude 5.1 hits Northport"),
    0,
  )
  assert.equal(similar("Floods close roads in Easton", "Floods close roads in Riverland"), 0)
  // Same kind of event, different subject.
  assert.equal(similar("Storm prompts school closures", "Storm prompts road closures"), 0)
  assert.equal(
    similar("Fire destroys warehouse in Easton", "Fire destroys school gym in Easton"),
    0,
  )
  // Template titles and shared vocabulary alone.
  assert.equal(
    similar("Morning briefing: what you need to know", "Morning briefing: what you need to know"),
    0,
  )
  assert.equal(similar("Police report", "Police report"), 0)
  // Symmetric.
  for (const [left, right] of [
    ["Acme recalls 120,000 cars", "Acme Motors recall of 120,000 vehicles"],
    ["Opposition wins Riverland election", "Riverland vote won by the opposition"],
    ["Corinthians vence Palmeiras no Allianz", "Palmeiras vence Corinthians no Allianz"],
    ["Trump Signs Executive Order on Tariffs for China", "Trump signs order on China tariffs"],
  ]) {
    assert.equal(similar(left, right), similar(right, left))
  }
})

test("Title Case, a different name in the same frame and swapped roles never link", () => {
  // Post-release audit pairs: each scored 0.71 to 0.86 before, one event template filled in with a
  // different country, division, place, person, verdict, programme or direction.
  for (const [left, right] of [
    [
      "Trump Signs Executive Order on Tariffs for China",
      "Trump Signs Executive Order on Tariffs for Canada",
    ],
    ["Google Announces Layoffs in Cloud Division", "Google Announces Layoffs in Hardware Division"],
    ["Google announces layoffs in Cloud division", "Google announces layoffs in Hardware division"],
    ["Fire Destroys Warehouse In Oakland", "Fire Destroys School In Oakland"],
    ["Biden Meets Xi In San Francisco", "Biden Meets Zelensky In San Francisco"],
    ["Biden meets Xi in San Francisco", "Biden meets Zelensky in San Francisco"],
    ["Xi meets Biden in San Francisco", "Zelensky meets Biden in San Francisco"],
    ["Corinthians vence Palmeiras no Allianz", "Palmeiras vence Corinthians no Allianz"],
    ["Lula vence Bolsonaro no segundo turno", "Bolsonaro vence Lula no segundo turno"],
    [
      "Northport FC beats Easton United in cup final",
      "Easton United beat Northport FC in cup final",
    ],
    ["Bolsonaro é condenado pelo STF", "Bolsonaro é absolvido pelo STF"],
    [
      "Polícia Federal faz operação contra fraude no INSS",
      "Polícia Federal faz operação contra fraude no Bolsa Família",
    ],
    ["Dólar sobe e fecha a R$ 5,80", "Dólar cai e fecha a R$ 5,80"],
  ]) {
    assert.equal(similar(left, right), 0, `${left} | ${right}`)
    assert.equal(similar(right, left), 0, `${right} | ${left}`)
  }
})

test("Title Case and passive rewrites of one event still link", () => {
  for (const [left, right] of [
    [
      "Trump Signs Executive Order on Tariffs for China",
      "Trump signs executive order on tariffs for China",
    ],
    ["Fire Destroys Warehouse In Oakland Port", "Oakland port warehouse destroyed by fire"],
    ["Northport FC beats Easton United 3-1", "Easton United beaten 3-1 by Northport FC"],
    ["Corinthians vence o Palmeiras no Allianz Parque", "Corinthians vence Palmeiras no Allianz"],
    ["Dólar sobe e fecha a R$ 5,80", "Dólar fecha em alta, a R$ 5,80"],
    [
      "Governo apresenta 2ª etapa de ajuste em PEC com impacto de até R$ 100 bi em 2027; veja medidas",
      "Governo anuncia nova rodada de ajuste fiscal com impacto de R$ 100 bilhões",
    ],
  ]) {
    assert.ok(isLinked(left, right), `${left} | ${right} ${similar(left, right)}`)
  }
})

test("one topic is not one event: names, years, places, questions and two-story headlines", () => {
  for (const [left, right] of [
    // A later step of the case: the veto, then the vote that overturns it.
    [
      "Arandu veta proposta que abriria ao público arquivos do caso Belmar",
      "Assembleia derruba veto de Arandu à abertura de arquivos do caso Belmar",
    ],
    // One film, one product or one leader, however often named, with nothing else in common.
    [
      "Fãs de Tarsila apontam furos em Guardiões: Mestre Sombrio",
      "'Guardiões: Mestre Sombrio' se torna a terceira maior abertura do ano",
    ],
    ["Toyland confirma presença em feira", "Toyland anuncia lucro recorde"],
    // A shared year is no figure; two different years are two editions.
    ["The Best Novels of 2031", "The Best Concerts of 2031"],
    [
      "Plano Portuário 2031 prevê dragagem no Norte",
      "Plano Portuário 2032 prevê dragagem no Norte",
    ],
    // Different places after "in", in Portuguese and in English.
    [
      "Defesa Civil avisa sobre risco alto de calor em Miravale",
      "Defesa Civil avisa sobre risco alto de chuva em Portonovo",
    ],
    // One template with two words changed, in three languages.
    ["Teachers strike closes schools in Easton", "Doctors strike closes hospitals in Easton"],
    ["Greve de professor fecha escola em Itaréu", "Greve de médico fecha hospital em Itaréu"],
    [
      "Huelga de maestros cierra escuelas en Itaréu",
      "Huelga de médicos cierra hospitales en Itaréu",
    ],
    [
      "Easton teachers strike closes schools in the north",
      "Easton doctors strike closes hospitals in the north",
    ],
    // An approximate figure far from the other one.
    ["Deslizamento deixa 34 mortos em Itaréu", "Deslizamento deixa mais de 100 mortos em Itaréu"],
    ["Mais de 100 pessoas morrem em deslizamento em Itaréu", "Deslizamento mata 34 em Itaréu"],
    ["Acme recalls 120 mil cars", "Acme recalls more than 500 mil cars"],
    // Two exact figures that differ, though one is near the other's approximate one.
    [
      "Deslizamento em Itaréu deixa 34 mortos após fortes chuvas",
      "Deslizamento em Itaréu deixa 5 mortos e mais de 30 feridos após fortes chuvas",
    ],
    // The next step of any bill, the same words under two of them.
    [
      "Câmara aprova código dos jardins; projeto vai à sanção do presidente",
      "Senado aprova bônus a guardas da Câmara; projeto vai à sanção",
    ],
    // A decision about the earlier decision.
    [
      "Prado suspende posse de Arandu até julgamento de recurso",
      "Moura suspende decisão de Prado e libera posse de Arandu",
    ],
    ["Judge blocks harbor sale in Easton", "Court lifts order that blocks harbor sale in Easton"],
    ["Order blocks harbor sale in Easton", "Court lifts order that blocks harbor sale in Easton"],
    ["Judge blocks order on food carts in Easton", "Judge suspends decision on parking in Easton"],
    [
      "Juez bloquea la orden de cierre del mercado de Easton",
      "Orden de cierre del mercado de Easton sigue vigente",
    ],
    // A reaction that names the event only as what came before.
    [
      "Valdória publica calendário de leilões de energia para 2031",
      "Juros recuam após Valdória publicar metas e calendário de leilões",
    ],
    // Two stories in one headline, and a question about more than the report says.
    [
      "Valdória prepara multa para patinetes acima de 25 km/h; Miravale multa a partir de 20 km/h",
      "Miravale aprova lei que multa patinetes a partir de 20 km/h",
    ],
    [
      "Quem são os secretários anunciados por Arandu para seu gabinete em 2031",
      "Quem é Célio Prado, o secretário de Obras de Arandu em 2031",
    ],
  ]) {
    assert.ok(!isLinked(left, right), `${left} | ${right} ${similar(left, right)}`)
    assert.equal(similar(left, right), similar(right, left))
  }
})

test("rewrites the old vetoes kept apart now link", () => {
  for (const [left, right] of [
    // "no" is "in the" in Portuguese, not a negation.
    [
      "Lúcia Arraes vê 'excesso de pressa' em obra de Tadeu no Cais Norte",
      "Lúcia Arraes critica obra de Tadeu e fala em 'excesso de pressa'",
    ],
    // An approximate figure and a rounded one do not contradict the exact one.
    [
      "Deslizamento provocado por temporal deixa mais de 30 mortos em Itaréu",
      "Deslizamento deixa 34 mortos em Itaréu após temporal",
    ],
    [
      "Assembleia aprova Plano Portuário 2031 e reserva R$ 62 bilhões para concessões",
      "Assembleia aprova Plano Portuário de 2031 e reserva R$ 61,8 bilhões para concessões",
    ],
    ["Deslizamento deixa 34 mortos em Itaréu", "Deslizamento deixa mais de 30 mortos em Itaréu"],
    ["Acme recalls 120 mil cars", "Acme recalls more than 100 mil cars"],
    ["Acme recalls 1,5 mil cars", "Acme recalls 1.500 cars"],
    [
      "Deslizamento em Itaréu deixa 34 mortos",
      "Mais de 30 pessoas morrem em deslizamento em Itaréu",
    ],
    // One bill, with its next step; one later decision; one event with the same background.
    [
      "Assembleia aprova multa a feiras que recusarem troco a turistas estrangeiros; projeto vai à sanção",
      "Assembleia aprova punição a feiras que recusarem cédulas a turistas; projeto vai à sanção",
    ],
    [
      "Moura suspende decisão de Prado e libera posse de Arandu",
      "Moura derruba decisão de Prado e mantém posse de Arandu no Senado",
    ],
    // One reversal told in the active and in the passive voice.
    [
      "Judge blocks order banning food carts in Easton",
      "Order banning food carts in Easton blocked by judge",
    ],
    [
      "Moura suspende decisão que travava reforma do cais",
      "Decisão que travava reforma do cais é suspensa por Moura",
    ],
    [
      "Tribunal anula sentença contra ex-prefeito de Itaréu",
      "Ex-prefeito de Itaréu tem sentença anulada por tribunal",
    ],
    [
      "Judge blocks order banning food carts in Easton",
      "Order banning food carts in Easton blocked amid protests",
    ],
    // Something else than the decision is blocked or suspended.
    ["Order to clear Easton road blocked by protesters", "Protesters halt clearing of Easton road"],
    [
      "Decisão sobre lei suspensa gera polêmica no setor",
      "Setor critica a polêmica da lei suspensa",
    ],
    // Purchase orders are not court orders, and "goes viral" is no next step of a bill.
    [
      "Junta bloquea la orden de compra de 20 barcos de Easton",
      "Orden de compra de 20 barcos de Easton es cuestionada por la junta",
    ],
    [
      "Harbor board blocks orders from Easton refinery",
      "Easton refinery loses export orders after harbor board move",
    ],
    ["Senate passes garden bill; bill goes viral online", "Garden bill goes viral on social media"],
    [
      "Pescador internado em Itaréu morre após naufrágio",
      "Morre pescador que estava internado em Itaréu após barco virar",
    ],
    // Two words changed after one name: a rewrite about it.
    [
      "Toyland lança plano verde para fazendas do Norte",
      "Toyland divulga plano rural para fazendas do Norte",
    ],
    // One word changed in a long headline is a rewrite, not a template.
    [
      "Watchdog sues Toyland for allegedly misleading buyers about battery life",
      "Watchdog sues Toyland for allegedly deceiving buyers about battery life",
    ],
    // One institution written in two ways, and a verb that adds nothing.
    [
      "Polícia Federal faz operação contra fraude no INSS",
      "PF deflagra operação contra fraude no INSS",
    ],
  ]) {
    assert.ok(isLinked(left, right), `${left} | ${right} ${similar(left, right)}`)
    assert.equal(similar(left, right), similar(right, left))
  }
})

// What words alone do not settle, recorded so a change here is noticed.
test("known limits: pairs of two events that still join", () => {
  // A reaction to a decision, or its effect on prices, that repeats the words of the decision.
  const decision = "EUA bloqueiam exportação de café para o Chile, decide Senado"
  assert.ok(isLinked("Chile ameaça revidar bloqueio dos EUA à exportação de café", decision))
  // The capital of an opening word does not say that it is a place.
  assert.ok(
    isLinked(
      "Defesa Civil avisa sobre risco alto de chuva em Portonovo",
      "Miravale tem risco alto de calor até sábado, avisa Defesa Civil",
    ),
  )
  // One word changed in a long headline is read as a rewrite, even when it says who did it.
  assert.ok(
    isLinked(
      "Easton farmers block roads in protest over fuel prices",
      "Easton truckers block roads in protest over fuel prices",
    ),
  )
})
