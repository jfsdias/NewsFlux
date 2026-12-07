/* eslint-disable import/extensions */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

import { groupHomeStories, HEADLINE_LINK_THRESHOLD } from "./home-editorial-intelligence.js"
import { headlineSignature, headlineSimilarity } from "./story-headline-match.js"
/* eslint-enable import/extensions */

// Story calibration set v1: synthetic labelled headlines (English, Brazilian Portuguese and
// Japanese; paraphrases across sources, templated titles, look-alike events). `story` is the
// label; `split` keeps the tune half (used to choose the threshold) apart from the holdout half
// (used only to measure). Changing the file changes the measurement: update the hash deliberately.
const FIXTURE_URL = new URL("fixtures/story-grouping-calibration-v1.json", import.meta.url)
const FIXTURE_SHA256 = "86f7a776a887e1aa1f407caa513d2e3cda4ab2509b6388a5f3b7e1733258f642"
const raw = readFileSync(FIXTURE_URL)
const fixture = JSON.parse(raw)
const HOUR_MS = 3_600_000
const WINDOW_HOURS = 24
const SWEEP = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]
const THRESHOLD_MARGIN = 0.05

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

test("the story calibration set v1 is the frozen version and covers its premises", () => {
  assert.equal(createHash("sha256").update(raw).digest("hex"), FIXTURE_SHA256)
  assert.equal(fixture.version, 1)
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
  assert.deepEqual(legacy("tune"), { precision: 0.7, recall: 0.269 })
  assert.deepEqual(legacy("holdout"), { precision: 0.4, recall: 0.1 })
  assert.deepEqual(legacy("all"), { precision: 0.6, recall: 0.184 })
})

test("after calibration: no false merge and recall floors, tune and holdout", (t) => {
  const pairs = comparablePairs()
  // Entries 81-110 (Title Case, one template filled in differently, swapped winner and loser) were
  // added after the post-release audit: the 0.40 matcher before it scored them precision 0.793,
  // 0.619 and 0.643 (tune, holdout, all) with recall 0.885, 0.65 and 0.735.
  const floors = { tune: 0.92, holdout: 0.7, all: 0.77 }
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

test("the threshold is the lowest on the sweep with a margin over the tune split's false pairs", () => {
  const tune = inSplit(comparablePairs(), "tune")
  const worstFalse = Math.max(...tune.filter(({ same }) => !same).map((pair) => scoreOf(pair)))
  const chosen = SWEEP.find((threshold) => threshold >= worstFalse + THRESHOLD_MARGIN)
  assert.equal(chosen, HEADLINE_LINK_THRESHOLD)
  // The holdout half played no part in the choice; it must not regress below its floor either.
  const holdout = precisionRecall(
    inSplit(comparablePairs(), "holdout"),
    (pair) => scoreOf(pair) >= chosen,
  )
  assert.equal(holdout.precision, 1)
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
