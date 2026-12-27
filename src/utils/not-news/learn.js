// Learns from the reader's corrections, on the device. A small logistic regression over what a story
// shows (its folder, labels, author and the words of its title), mostly as each source uses them:
// "/achados/" says little in general and a lot in one paper. It is trained again from the kept samples
// whenever they change, takes some milliseconds and stores no weights.
//
// The corrections alone would teach that everything is not news, because most of them say so. The
// stories of the same sources that the reader saw and left alone are the other half of the lesson
// (`left`). They are also its exam: each half of the samples is judged by what the other half taught,
// and the bar stands where almost no news left alone would have been taken away.
// Measured in research/not-news/REPORT.md.

import { originalWords } from "./describe.js" // eslint-disable-line import/extensions
import { fold, placeOf } from "./detect.js" // eslint-disable-line import/extensions

/** Which source a story comes from, as the corrections name it. */
export const sourceOf = (entry) => String(entry.feed?.id ?? entry.feed_id ?? "")

/** Fewer corrections than this teach nothing yet. */
export const MIN_CORRECTIONS = 5
// A source teaches only with this much of its news left alone to compare with.
const MIN_LEFT = 3
// A shared word may be chance; a shared folder, label or author is not.
const PLACES = new Set(["folder", "tag", "author"])

const EPOCHS = 12
const RATE = 0.5
const DECAY = 1 - 3e-4
const START_BIAS = -1.5
const CORRECTION_WEIGHT = 3
// How sure it must be: to take a story for not news, at least LOWEST_BAR and more than all but
// ALLOWED_WRONG of the news left alone (half the samples know less than all of them: MARGIN); to give
// back one the rules took, at most NEWS_BAR.
const LOWEST_BAR = 0.6
const MARGIN = 0.04
const ALLOWED_WRONG = 0.01
const NEWS_BAR = 0.15

const STOP_WORDS = new Set(
  "que com por para dos das nas nos uma aos sobre the and for are with its this that from".split(
    " ",
  ),
)

const wordsOf = (title) => title.replaceAll(/\d+(?:[.,]\d+)*/gu, "#").match(/[\p{L}#$%]+/gu) ?? []

// `[type, value]`: what a story shows of itself.
const traitsOf = ({ title, url, tags, author }) => {
  const traits = placeOf(url)
    .folders.filter((folder) => folder.length > 1 && !/^\d+$/u.test(folder))
    .map((folder) => ["folder", folder])
  for (const tag of Array.isArray(tags) ? tags : []) {
    traits.push(["tag", fold(tag)])
  }
  traits.push(["author", fold(author)])
  const words = wordsOf(fold(title))
  if (words.length > 0) {
    traits.push(["start", words[0]])
  }
  if (words.length > 1) {
    traits.push(["start", `${words[0]} ${words[1]}`])
  }
  for (const [index, word] of words.entries()) {
    if (word.length > 2 && !STOP_WORDS.has(word)) {
      traits.push(["word", word])
    }
    if (index > 0) {
      traits.push(["pair", `${words[index - 1]} ${word}`])
    }
  }
  return traits.filter(([, value]) => value)
}

const featuresOf = (story, source) => {
  const features = new Set([`${source}|`])
  for (const [type, value] of traitsOf(story)) {
    features.add(`${type}:${value}`)
    features.add(`${source}|${type}:${value}`)
  }
  return [...features]
}

// The same samples always teach the same: the order is shuffled by a fixed sequence.
const createRandom = () => {
  let state = 1
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
}

const shuffle = (rows, random) => {
  const order = [...rows]
  for (let index = order.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[order[index], order[other]] = [order[other], order[index]]
  }
  return order
}

const chance = ({ bias, weights }, ids, size) => {
  let sum = 0
  for (const id of ids) {
    sum += weights[id]
  }
  return 1 / (1 + Math.exp(-bias - sum / Math.sqrt(size)))
}

const fit = (rows, featureCount) => {
  const model = { bias: START_BIAS, weights: new Float64Array(featureCount) }
  const random = createRandom()
  for (let epoch = 0; epoch < EPOCHS; epoch += 1) {
    const rate = RATE / (1 + epoch * 0.2)
    for (const { ids, isNotNews, weight } of shuffle(rows, random)) {
      const error = (Number(isNotNews) - chance(model, ids, ids.length)) * rate * weight
      const step = (2 * error) / Math.sqrt(ids.length)
      model.bias += error * 0.05
      for (const id of ids) {
        model.weights[id] = model.weights[id] * DECAY + step
      }
    }
  }
  return model
}

const barFrom = (rows, featureCount) => {
  const halves = [0, 1].map((half) => rows.filter((_row, index) => index % 2 === half))
  const [first, second] = halves.map((half) => fit(half, featureCount))
  const leftAlone = halves
    .flatMap((half, index) =>
      half
        .filter(({ isNotNews }) => !isNotNews)
        .map(({ ids }) => chance(index === 0 ? second : first, ids, ids.length)),
    )
    .toSorted((a, b) => b - a)
  const highest = leftAlone[Math.floor(leftAlone.length * ALLOWED_WRONG)] ?? 1
  return Math.max(LOWEST_BAR, highest + MARGIN)
}

// The corrections of a source that share something with a story: what the answer can point to.
const createSupport = (corrections) => {
  const bySourceTrait = new Map()
  for (const { sample, source, kind } of corrections) {
    const keys = new Set(traitsOf(sample).map(([type, value]) => `${source}|${type}:${value}`))
    for (const key of keys) {
      if (!bySourceTrait.has(key)) {
        bySourceTrait.set(key, [])
      }
      bySourceTrait.get(key).push(kind)
    }
  }
  return (story, source, isNotNews) => {
    /** @type {{ type: string, value: string, kinds: Array<string | null> } | null} */
    let best = null
    for (const [type, value] of traitsOf(story)) {
      const kinds = (bySourceTrait.get(`${source}|${type}:${value}`) ?? []).filter(
        (kind) => (kind !== null) === isNotNews,
      )
      if (kinds.length < (PLACES.has(type) ? 1 : 2)) {
        continue
      }
      // Of two that say the same, the place, or the longer words.
      const more = kinds.length - (best?.kinds.length ?? 0)
      const isLonger = best && !PLACES.has(best.type) && value.length > best.value.length
      if (more > 0 || (more === 0 && isLonger)) {
        best = { type, value, kinds }
      }
    }
    return best
  }
}

const mostCommon = (kinds) => {
  const counts = new Map()
  for (const kind of kinds) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...counts].toSorted((a, b) => b[1] - a[1])[0][0]
}

// The number a "#" stands for, and what the title has between two words.
const asWritten = (value, title) => {
  const pattern = value
    .split(" ")
    .map((word) =>
      word.replaceAll("$", String.raw`\$`).replaceAll("#", String.raw`\d+(?:[.,]\d+)*`),
    )
    .join(String.raw`[^\p{L}\d]+`)
  return originalWords(title, new RegExp(pattern, "u").exec(fold(title))?.[0] ?? value)
}

const inWords = ({ type, value }, story) => {
  if (type === "folder") {
    return `/${value}/`
  }
  if (type === "tag") {
    return String(story.tags.find((tag) => fold(tag) === value))
  }
  return type === "author" ? String(story.author) : asWritten(value, story.title)
}

/**
 * What the corrections taught. `judge` answers only where it disagrees with the rules' own `kind`, and
 * can point to at least one correction of the same source.
 *
 * @typedef {{
 *   count: number,
 *   judge: (story: any, source: string, kind: string | null) => null | {
 *     kind: string | null,
 *     reasons: Array<{ code: "learned", value: string, count: number }>,
 *   },
 * }} Learned
 */

/**
 * What the reader's corrections teach, or null while they are too few.
 *
 * @param {{
 *   corrections: Array<{ sample: object, source: string, kind: string | null }>,
 *   left: Array<{ sample: object, source: string, kind: string | null }>,
 * }} lesson `kind` is the reader's word in `corrections` (null: news) and the rules' in `left`, the
 *   stories of the same sources that the reader saw and did not correct.
 * @returns {Learned | null}
 */
export const learnFrom = ({ corrections: all, left }) => {
  const newsBySource = new Map()
  for (const { source, kind } of left) {
    newsBySource.set(source, (newsBySource.get(source) ?? 0) + Number(kind === null))
  }
  const corrections = all.filter(({ source }) => newsBySource.get(source) >= MIN_LEFT)
  if (corrections.length < MIN_CORRECTIONS) {
    return null
  }
  const sources = new Set(corrections.map(({ source }) => source))
  const idByFeature = new Map()
  const toRow = ({ sample, source, kind }, weight) => ({
    ids: featuresOf(sample, source).map((feature) => {
      if (!idByFeature.has(feature)) {
        idByFeature.set(feature, idByFeature.size)
      }
      return idByFeature.get(feature)
    }),
    isNotNews: kind !== null,
    weight,
  })
  const rows = shuffle(
    [
      ...corrections.map((correction) => toRow(correction, CORRECTION_WEIGHT)),
      ...left.filter(({ source }) => sources.has(source)).map((story) => toRow(story, 1)),
    ],
    createRandom(),
  )
  const model = fit(rows, idByFeature.size)
  const bar = barFrom(rows, idByFeature.size)
  const supportFor = createSupport(corrections)

  return {
    count: corrections.length,
    judge: (story, source, kind) => {
      const features = featuresOf(story, source)
      const ids = features
        .map((feature) => idByFeature.get(feature))
        .filter((id) => id !== undefined)
      const sure = chance(model, ids, features.length)
      const isNotNews = kind === null
      if (isNotNews ? sure < bar : sure > NEWS_BAR) {
        return null
      }
      const support = supportFor(story, source, isNotNews)
      if (!support) {
        return null
      }
      return {
        kind: isNotNews ? mostCommon(support.kinds) : null,
        reasons: [{ code: "learned", value: inWords(support, story), count: support.kinds.length }],
      }
    },
  }
}
