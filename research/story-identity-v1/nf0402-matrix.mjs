import process from "node:process"
import { pathToFileURL } from "node:url"

import { groupHomeStories } from "../../src/utils/home-editorial-intelligence.js"

const BASE = "2026-01-01T12:00:00.000Z"
const entry = (id, title, time = BASE, feed = id) => ({
  id,
  feed_id: feed,
  title,
  published_at: time,
  status: "unread",
})
const pair = (id, stratum, label, premise, left, right, options = {}) => ({
  id,
  stratum,
  label,
  premise,
  comparable: options.comparable !== false,
  entries: [
    entry(1, left, options.leftTime, options.leftFeed),
    entry(2, right, options.rightTime, options.rightFeed),
  ],
})

// Scenario premises are constructed by the author; text alone need not prove the labels.
export const fixtures = [
  pair(
    "s01",
    "same-overlap",
    "SAME_EVENT",
    "The same signed agreement at one summit.",
    "Major climate agreement reaches global summit",
    "Global summit reaches major climate agreement today",
  ),
  pair(
    "s02",
    "same-paraphrase",
    "SAME_EVENT",
    "The same city council vote on one bill.",
    "Council passes climate bill",
    "Environmental law clears city vote",
  ),
  pair(
    "s03",
    "same-followup",
    "SAME_EVENT",
    "A reaction directly to the same decision.",
    "Court approves coastal transport plan",
    "Mayor welcomes coastal transport court decision",
  ),
  pair(
    "s04",
    "same-pt",
    "SAME_EVENT",
    "Both reports cover the same coastal flooding warning.",
    "Defesa civil alerta sobre enchente costeira",
    "Alerta de enchente costeira divulgado pela defesa civil",
  ),
  pair(
    "s05",
    "same-es",
    "SAME_EVENT",
    "Both reports cover the same rail strike.",
    "Huelga ferroviaria detiene trenes regionales",
    "Trenes regionales detenidos por huelga ferroviaria",
  ),
  pair(
    "s06",
    "time-24h",
    "SAME_EVENT",
    "Same event, published exactly 24 hours apart.",
    "Major climate agreement reaches global summit",
    "Global summit reaches major climate agreement today",
    { rightTime: "2026-01-02T12:00:00.000Z" },
  ),
  pair(
    "s07",
    "time-over-24h",
    "SAME_EVENT",
    "Same evolving event, published one millisecond beyond 24 hours.",
    "Major climate agreement reaches global summit",
    "Global summit reaches major climate agreement today",
    { rightTime: "2026-01-02T12:00:00.001Z", comparable: false },
  ),
  pair(
    "r01",
    "same-actor-new-event",
    "RELATED_TOPIC",
    "Separate votes on two different bills, despite similar titles.",
    "Court approves climate bill parliament vote",
    "Court approves climate bill council vote",
  ),
  pair(
    "r02",
    "same-place-new-event",
    "RELATED_TOPIC",
    "Separate elections in different years.",
    "City election commission releases first results",
    "City election commission releases later results",
    { rightTime: "2027-01-01T12:00:00.000Z", comparable: false },
  ),
  pair(
    "r03",
    "same-product-new-event",
    "RELATED_TOPIC",
    "One launch and a separate recall months later.",
    "Orion phone launch announced by company",
    "Orion phone recall announced by company",
    { rightTime: "2026-04-01T12:00:00.000Z", comparable: false },
  ),
  pair(
    "r04",
    "same-policy-new-event",
    "RELATED_TOPIC",
    "Two independent city proposals.",
    "Council introduces coastal transport policy plan",
    "Council debates coastal transport policy funding",
  ),
  pair(
    "d01",
    "unrelated",
    "DIFFERENT_EVENT",
    "Different actors and unrelated topics.",
    "Harbor bridge opens after construction",
    "Scientists discover distant galaxy",
  ),
  pair(
    "d02",
    "shared-vocabulary",
    "DIFFERENT_EVENT",
    "Separate fires at unrelated locations.",
    "City fire rescue crews evacuate northern market",
    "City fire rescue crews evacuate southern theater",
  ),
  pair(
    "d03",
    "shared-vocabulary",
    "DIFFERENT_EVENT",
    "Unrelated weather warnings in distant cities.",
    "Storm warning prompts school closure today",
    "Storm warning prompts road closure today",
  ),
  pair(
    "u01",
    "contradiction",
    "UNCERTAIN",
    "Contradiction could reflect one dispute, reversal or distinct decisions.",
    "Court approves climate bill parliament vote",
    "Court rejects climate bill parliament vote",
  ),
  pair(
    "u02",
    "ambiguous-event",
    "UNCERTAIN",
    "Titles omit whether this is one match or a later match.",
    "United defeats City after dramatic comeback",
    "City defeated by United after dramatic comeback",
  ),
  pair(
    "u03",
    "roundup",
    "UNCERTAIN",
    "A roundup may only mention the event incidentally.",
    "Daily briefing includes transport council vote",
    "Transport council vote approves new rail plan",
  ),
  pair(
    "x01",
    "same-title",
    "EXACT_TITLE",
    "Identical title; content and copy identity are not established.",
    "Court approves climate bill parliament vote",
    "Court approves climate bill parliament vote",
  ),
  pair(
    "x02",
    "same-title",
    "EXACT_TITLE",
    "Identical headline does not establish event or copy identity.",
    "Daily weather update for coastal city",
    "Daily weather update for coastal city",
  ),
  pair(
    "i01",
    "same-source",
    "SAME_EVENT",
    "Same event, but source-scope exclusion makes this diagnostic only.",
    "Major climate agreement reaches global summit",
    "Global summit reaches major climate agreement today",
    { rightFeed: 1, comparable: false },
  ),
  pair(
    "i02",
    "missing-date",
    "UNCERTAIN",
    "Missing time makes temporal eligibility unknown.",
    "Major climate agreement reaches global summit",
    "Global summit reaches major climate agreement today",
    { rightTime: "invalid", comparable: false },
  ),
  pair(
    "i03",
    "blank-title",
    "UNCERTAIN",
    "Blank title provides insufficient evidence.",
    "",
    "Global summit reaches major climate agreement today",
    { comparable: false },
  ),
]

export const evaluate = () =>
  fixtures.map(({ id, stratum, label, premise, comparable, entries }) => ({
    id,
    stratum,
    label,
    premise,
    comparable,
    related: groupHomeStories(globalThis.structuredClone(entries)).length > 0,
  }))

export const summarize = (rows) => {
  const scored = rows.filter(
    ({ comparable, label }) =>
      comparable && ["SAME_EVENT", "RELATED_TOPIC", "DIFFERENT_EVENT"].includes(label),
  )
  return {
    cases: rows.length,
    eligibleSame: scored.filter(({ label }) => label === "SAME_EVENT").length,
    missedSame: scored.filter(({ label, related }) => label === "SAME_EVENT" && !related).length,
    eligibleRelated: scored.filter(({ label }) => label === "RELATED_TOPIC").length,
    linkedRelated: scored.filter(({ label, related }) => label === "RELATED_TOPIC" && related)
      .length,
    eligibleDifferent: scored.filter(({ label }) => label === "DIFFERENT_EVENT").length,
    linkedDifferent: scored.filter(({ label, related }) => label === "DIFFERENT_EVENT" && related)
      .length,
    uncertain: rows.filter(({ label }) => label === "UNCERTAIN").length,
    exactTitle: rows.filter(({ label }) => label === "EXACT_TITLE").length,
    diagnosticOnly: rows.filter(({ comparable }) => !comparable).length,
  }
}

// Structural probe: every permutation of one synthetic three-article overlap chain.
export const characterizePermutations = () => {
  const entries = [
    entry(1, "alpha bravo charlie delta"),
    entry(2, "alpha bravo charlie echo"),
    entry(3, "bravo charlie echo foxtrot"),
  ]
  return entries.flatMap((first) =>
    entries
      .filter((second) => second.id !== first.id)
      .map((second) => {
        const third = entries.find((item) => item.id !== first.id && item.id !== second.id)
        const order = [first, second, third]
        return {
          order: order.map(({ id }) => id),
          groups: groupHomeStories(order).map(({ entries: members }) =>
            members.map(({ id }) => id),
          ),
        }
      }),
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = evaluate()
  globalThis.console.log(
    JSON.stringify(
      { summary: summarize(rows), rows, permutations: characterizePermutations() },
      undefined,
      2,
    ),
  )
}
