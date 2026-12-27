import assert from "node:assert/strict"
import test from "node:test"

import { learnFrom, MIN_CORRECTIONS } from "./learn.js" // eslint-disable-line import/extensions

const PAPER = "41"
const OTHER = "42"

const CITY = [
  "Council approves the new bridge over the river",
  "Rail strike called off hours before the first train",
  "Heavy rain closes two highways in the south",
  "Teachers and city hall reach a deal after nine days",
  "Port workers vote to keep the night ferry",
  "Museum returns forty carved doors to the village",
  "Hospital opens a wing for burn patients",
  "Glacier survey finds the ice thinner than the maps say",
]
const FINDS = [
  "A lamp that follows the light of the day",
  "The quiet fan everyone in the office wants",
  "This backpack survived a whole year of rain",
  "The coffee grinder that made mornings simple",
  "A chair for people who work at the kitchen table",
  "Six mugs that keep the tea warm",
]
const story = (title, folder, more = {}) => ({
  title,
  url: `https://paper.example/${folder}/${title.length}.html`,
  tags: [],
  author: "",
  ...more,
})
const rows = (titles, folder, kind, source = PAPER) =>
  titles.map((title) => ({ sample: story(title, folder), source, kind }))

const LEFT = [...rows(CITY, "city", null), ...rows(CITY, "city", null, OTHER)]
const lesson = (more = {}) =>
  learnFrom({ corrections: rows(FINDS, "finds", "deal"), left: LEFT, ...more })

test("a section the reader keeps correcting is known in that source, and the answer says why", () => {
  const { judge } = lesson()
  assert.deepEqual(judge(story("A kettle with a very long memory", "finds"), PAPER, null), {
    kind: "deal",
    reasons: [{ code: "learned", value: "/finds/", count: FINDS.length }],
  })
})

test("news of the same source and the same section of another source stay as they were", () => {
  const { judge } = lesson()
  assert.equal(judge(story("Mayor vetoes the parking bill", "city"), PAPER, null), null)
  assert.equal(judge(story("A kettle with a very long memory", "finds"), OTHER, null), null)
  // Agreeing with the rules is no answer.
  assert.equal(judge(story("A kettle with a very long memory", "finds"), PAPER, "deal"), null)
})

test("what the reader gave back as news stops being taken away", () => {
  const { judge } = learnFrom({
    corrections: rows(FINDS, "design", null),
    left: [...LEFT, ...rows(CITY, "tips", "guide")],
  })
  assert.deepEqual(judge(story("The best lamp of a lifetime", "design"), PAPER, "deal"), {
    kind: null,
    reasons: [{ code: "learned", value: "/design/", count: FINDS.length }],
  })
})

test("too few corrections, or no news of the source to compare with, teach nothing", () => {
  const corrections = rows(FINDS, "finds", "deal")
  assert.equal(lesson({ corrections: corrections.slice(0, MIN_CORRECTIONS - 1) }), null)
  assert.equal(lesson({ left: [] }), null)
  assert.equal(lesson({ left: rows(CITY, "city", null, OTHER) }), null)
  // Stories the rules had already taken away are not news left alone.
  assert.equal(lesson({ left: rows(CITY, "city", "guide") }), null)
})

test("the reason uses the words of the title, numbers included, and the site's own label", () => {
  const lists = [
    "12 films to see before the year ends",
    "7 films to see on a train",
    "10 films to see with a friend",
    "9 films to see at home",
    "5 films to see in one night",
    "8 films to see again",
  ]
  const { judge } = learnFrom({ corrections: rows(lists, "a", "guide"), left: LEFT })
  const [reason] = judge(story("15 films to see in a storm", "b"), PAPER, null).reasons
  assert.equal(reason.value, "films to")
  assert.equal(reason.count, lists.length)

  const labelled = FINDS.map((title) => ({
    sample: story(title, "a", { tags: ["Área de Compras"] }),
    source: PAPER,
    kind: "deal",
  }))
  const taught = learnFrom({ corrections: labelled, left: LEFT })
  const tagged = story("A kettle with a very long memory", "b", { tags: ["Área de Compras"] })
  assert.equal(taught.judge(tagged, PAPER, null).reasons[0].value, "Área de Compras")
})

test("the same samples always teach the same", () => {
  const probe = story("The quiet kettle everyone wants", "home")
  assert.deepEqual(lesson().judge(probe, PAPER, null), lesson().judge(probe, PAPER, null))
})
