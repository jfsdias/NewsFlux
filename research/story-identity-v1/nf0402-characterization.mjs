// Synthetic, read-only characterization. Labels describe the constructed fixture scenario only.
import process from "node:process"

// Node requires an explicit extension for the existing module.
import { groupHomeStories } from "../../src/utils/home-editorial-intelligence.js"

const a = (id, title, time = "2026-01-01T12:00:00.000Z") => ({
  id,
  feed_id: id,
  title,
  published_at: time,
  status: "unread",
})

export const fixtures = [
  {
    id: "same-overlap",
    label: "SAME_EVENT",
    premise: "Both headlines report the same agreement at the same summit.",
    entries: [
      a(1, "Major climate agreement reaches global summit"),
      a(2, "Global summit reaches major climate agreement today"),
    ],
  },
  {
    id: "same-paraphrase",
    label: "SAME_EVENT",
    premise:
      "Both headlines report the same city council vote on the same climate bill; the titles alone do not establish that fact.",
    entries: [a(1, "Council passes climate bill"), a(2, "Environmental law clears city vote")],
  },
  // Fixture premise: separate votes on separate bills, despite similar headlines.
  {
    id: "related-separate-votes",
    label: "RELATED_TOPIC",
    entries: [
      a(1, "Court approves climate bill parliament vote"),
      a(2, "Court approves climate bill council vote"),
    ],
  },
  {
    id: "different",
    label: "DIFFERENT_EVENT",
    entries: [
      a(1, "Harbor bridge opens after construction"),
      a(2, "Scientists discover distant galaxy"),
    ],
  },
  // Opposite claims may concern one disputed episode or distinct decisions: do not force a label.
  {
    id: "contradiction",
    label: "UNCERTAIN",
    entries: [
      a(1, "Court approves climate bill parliament vote"),
      a(2, "Court rejects climate bill parliament vote"),
    ],
  },
  {
    id: "exact-title",
    label: "EXACT_TITLE",
    premise: "The titles are identical; copy and event identity are unknown.",
    entries: [
      a(1, "Court approves climate bill parliament vote"),
      a(2, "Court approves climate bill parliament vote"),
    ],
  },
  // Fixture premise: same evolving episode, just beyond the existing 24-hour window.
  {
    id: "same-after-window",
    label: "SAME_EVENT",
    premise:
      "Both headlines report the same continuing summit agreement despite publication more than 24 hours apart.",
    entries: [
      a(1, "Major climate agreement reaches global summit"),
      a(2, "Global summit reaches major climate agreement today", "2026-01-02T12:00:00.001Z"),
    ],
  },
]

export const evaluate = () =>
  fixtures.map(({ id, label, entries }) => ({
    id,
    label,
    related: groupHomeStories(globalThis.structuredClone(entries)).length > 0,
  }))

if (import.meta.url === `file://${process.argv[1]}`) {
  globalThis.console.log(JSON.stringify(evaluate(), undefined, 2))
}
