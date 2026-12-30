import assert from "node:assert/strict"
import test from "node:test"

import {
  countLines,
  estimateAsideHeight,
  estimateRowHeight,
  getPhotoGrowth,
  // eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
} from "./fold-heights.js"

const LEFT = 380
const RIGHT = 316
const TITLE = "Fishing boats wait for the first storm of the season to pass"
const LONG_NAME = "Global news and weather from small coastal towns around the world"

const row = (type, { image = "strong", source = "The Daily", title = TITLE, ...entry } = {}) => ({
  entry: { feed: { title: source }, title, ...entry },
  image,
  type,
})

test("words go down a line whole, and only a word wider than the column breaks", () => {
  const box = { size: 17, width: 100 }
  assert.equal(countLines("", box), 1)
  assert.equal(countLines("One two", box), 1)
  assert.equal(countLines("Reading reading", box), 2)
  // Some 280px in a column of 100.
  assert.equal(countLines("n".repeat(27), box), 3)
  assert.equal(countLines(`One ${"n".repeat(27)}`, box), 4)
  // What the line already holds counts.
  assert.equal(countLines("One two", { ...box, start: 60 }), 2)
})

test("a wide script takes more room than a Latin one of as many letters", () => {
  const box = { size: 17, width: 100 }
  assert.ok(countLines("新".repeat(20), box) > countLines("a".repeat(20), box))
})

test("a row grows with its headline, its source's name and a narrower page", () => {
  const plain = estimateRowHeight(row("row", { image: "none" }), LEFT)
  const longName = estimateRowHeight(row("row", { image: "none", source: LONG_NAME }), LEFT)
  const twice = row("row", { image: "none", title: `${TITLE} ${TITLE}` })
  // Whole lines: 18px of name, 22px of headline.
  assert.equal(Math.round(longName - plain), 18)
  assert.equal(Math.round(estimateRowHeight(twice, LEFT) - plain), 22)
  assert.ok(estimateRowHeight(twice, RIGHT) > estimateRowHeight(twice, LEFT))
})

test("a photo narrows the text beside it, and holds a short row's height", () => {
  assert.equal(estimateRowHeight(row("row", { title: "Short" }), LEFT), 100)
  assert.equal(estimateRowHeight(row("row", { image: "none", title: "Short" }), LEFT), 74.6)
  const beside = estimateRowHeight(row("row", { title: `${TITLE} ${TITLE}` }), LEFT)
  const alone = estimateRowHeight(row("row", { image: "none", title: `${TITLE} ${TITLE}` }), LEFT)
  assert.ok(beside > alone)
})

test("a lead is its photo, its lines and a deck only where one fits in two lines", () => {
  const plain = estimateRowHeight(row("lead"), LEFT)
  const cardDeckCandidates = [{ text: `${TITLE}. `.repeat(4) }, { text: "A short one." }]
  assert.equal(estimateRowHeight(row("lead", { cardDeckCandidates }), LEFT) - plain, 31.75)
  const tooLong = cardDeckCandidates.slice(0, 1)
  assert.equal(estimateRowHeight(row("lead", { cardDeckCandidates: tooLong }), LEFT), plain)
  assert.ok(plain - estimateRowHeight(row("lead", { image: "none" }), LEFT) > 150)
})

test("larger text makes every kind of story taller, and the day's label, but no photo", () => {
  for (const type of ["lead", "medium", "row", "brief"]) {
    const story = row(type, { cardDeckFallback: { text: "A short one." } })
    assert.ok(estimateRowHeight(story, LEFT, 32) > 1.2 * estimateRowHeight(story, LEFT, 16), type)
  }
  assert.equal(estimateRowHeight({ type: "section" }, LEFT, 32), 58)
  assert.equal(estimateRowHeight(row("row", { image: "none", title: "Short" }), LEFT, 32), 110)
})

test("a brief and a day's label are the shortest", () => {
  assert.equal(estimateRowHeight({ type: "section" }, LEFT), 42)
  assert.equal(estimateRowHeight(row("brief", { title: "Short" }), LEFT), 60)
})

test("a lead's photo may grow up to a square, a medium's by half, no other", () => {
  assert.equal(getPhotoGrowth(row("lead"), LEFT), (348 * 7) / 16)
  assert.ok(getPhotoGrowth(row("medium"), LEFT) > 50)
  assert.equal(getPhotoGrowth(row("lead", { image: "none" }), LEFT), 0)
  assert.equal(getPhotoGrowth(row("row"), LEFT), 0)
})

test("a story outside the news keeps room for its photo and for the reason", () => {
  const entry = { feed: { title: LONG_NAME }, title: "Short" }
  const options = { hideSource: true, width: 304 }
  const withPhoto = estimateAsideHeight({ ...entry, coverSource: "https://a.test/1.jpg" }, options)
  assert.equal(withPhoto, 184)
  assert.ok(estimateAsideHeight(entry, options) < withPhoto)
  assert.ok(estimateAsideHeight(entry, { ...options, hideSource: false }) > 100)
})
