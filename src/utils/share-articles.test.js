/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import buildShareContent from "./share-articles.js"

const first = { title: "First story", url: "https://example.com/first" }
const second = { title: "Second story", url: "https://example.com/second" }

const titleOf = (count) => `${count} stories`

test("several stories become one text: title, then link, in the order given", () => {
  assert.deepEqual(buildShareContent([first, second], titleOf), {
    title: "2 stories",
    text: "First story\nhttps://example.com/first\n\nSecond story\nhttps://example.com/second",
  })
})

test("one story is shared as a link, like the Share of an open story", () => {
  assert.deepEqual(buildShareContent([first], titleOf), {
    title: "First story",
    url: "https://example.com/first",
  })
})

test("the same link is sent once, and the subject counts what is sent", () => {
  const copy = { title: "First story, again", url: "https://example.com/first" }
  assert.deepEqual(buildShareContent([first, copy, second], titleOf), {
    title: "2 stories",
    text: "First story\nhttps://example.com/first\n\nSecond story\nhttps://example.com/second",
  })
})

test("only web links leave the app; a story without one sends its title", () => {
  const unsafe = { title: "No link", url: "javascript:alert(1)" }
  assert.deepEqual(buildShareContent([unsafe], titleOf), { title: "No link", text: "No link" })
  assert.equal(
    buildShareContent([unsafe, first], titleOf).text,
    "No link\n\nFirst story\nhttps://example.com/first",
  )
})

test("a title on several lines stays on one", () => {
  assert.equal(
    buildShareContent([{ ...first, title: " First\n  story " }, second], titleOf).text,
    "First story\nhttps://example.com/first\n\nSecond story\nhttps://example.com/second",
  )
})

test("nothing to send gives nothing", () => {
  assert.equal(buildShareContent([], titleOf), null)
  assert.equal(buildShareContent([{ title: "", url: "" }], titleOf), null)
})
