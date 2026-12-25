import assert from "node:assert/strict"
import test, { after } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { describeRange, findHighlightRange, readArticleText } = await dom.load(
  "/src/utils/highlight-text.js",
)

after(() => dom.close())

const open = (html) => {
  const body = document.createElement("div")
  body.innerHTML = html
  document.body.replaceChildren(body)
  return body
}

/** A range from the first `from` to the end of the first `to` after it, as a finger would select. */
const select = (body, from, to = from) => {
  const texts = []
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    texts.push(walker.currentNode)
  }
  const first = texts.find((node) => node.data.includes(from))
  const last = texts.find(
    (node) =>
      node.data.includes(to) && (node === first || texts.indexOf(node) > texts.indexOf(first)),
  )
  const range = document.createRange()
  range.setStart(first, first.data.indexOf(from))
  range.setEnd(last, last.data.indexOf(to) + to.length)
  return range
}

const describe = (body, range) => describeRange(readArticleText(body), range)
const find = (body, highlight) => findHighlightRange(readArticleText(body), highlight)

test("a selection becomes its words, what surrounds them and their place", () => {
  const body = open("<p>The council met  on\n Monday and voted on the budget for the year.</p>")

  assert.deepEqual(describe(body, select(body, "Monday", "voted")), {
    quote: "Monday and voted",
    prefix: "The council met on ",
    suffix: " on the budget for the year.",
    position: 19,
  })
})

test("a selection over paragraphs and line breaks keeps them apart", () => {
  const body = open("<p>First one.</p><ul><li>Second <em>one</em>.</li></ul><p>Third<br>line</p>")

  assert.equal(
    describe(body, select(body, "First", "line")).quote,
    "First one.\nSecond one.\nThird\nline",
  )
})

test("spaces at the ends of a selection are left out", () => {
  const body = open("<p>One two three</p>")

  assert.equal(describe(body, select(body, " two ")).quote, "two")
})

test("a selection of whole elements counts the text inside them", () => {
  const body = open("<p>Before</p><p>Inside</p><p>After</p>")
  const range = document.createRange()
  range.setStart(body, 1)
  range.setEnd(body, 2)

  assert.equal(describe(body, range).quote, "Inside")
})

test("a selection that starts above the story counts from its first word", () => {
  const body = open("<p>Only this</p>")
  const title = document.createElement("h1")
  title.textContent = "The title"
  body.before(title)
  const range = document.createRange()
  range.setStart(title.firstChild, 4)
  range.setEnd(body.querySelector("p").firstChild, 4)

  assert.equal(describe(body, range).quote, "Only")
})

test("what is not the story's text cannot be highlighted", () => {
  const body = open(
    "<div class='code-block-container'>const a = 1</div><p> </p><button>Play</button>",
  )
  const range = document.createRange()
  range.selectNodeContents(body)

  assert.equal(describe(body, range), null)
})

test("a highlight is found again in the same story", () => {
  const body = open("<p>One <b>two</b> three</p><p>four five</p>")
  const highlight = describe(body, select(body, "two", "four"))

  const again = open("<p>One <b>two</b> three</p><p>four five</p>")
  const range = find(again, highlight)

  assert.equal(range.startContainer, again.querySelector("b").firstChild)
  assert.equal(range.startOffset, 0)
  assert.equal(range.endContainer, again.querySelectorAll("p")[1].firstChild)
  assert.equal(range.endOffset, 4)
})

test("other spacing or other tags do not lose it", () => {
  const highlight = {
    quote: "voted yes.\nThe mayor",
    prefix: "",
    suffix: "",
    position: 0,
  }
  const body = open("<div>They voted\n   <i>yes</i>.<br>The&nbsp;mayor left.</div>")

  assert.equal(find(body, highlight).toString().replaceAll(/\s+/gu, " "), "voted yes.The mayor")
})

test("of equal passages, the one with the same surroundings is taken", () => {
  const body = open("<p>Rates rose in May. Rates rose in June. Rates rose in July.</p>")
  const text = body.querySelector("p").firstChild
  const range = document.createRange()
  range.setStart(text, 19)
  range.setEnd(text, 29)
  const highlight = describe(body, range)
  assert.equal(highlight.quote, "Rates rose")

  const longer = open("<p>New lead. Rates rose in May. Rates rose in June. Rates rose in July.</p>")
  assert.equal(find(longer, highlight).startOffset, 29)
})

test("equal passages in equal surroundings are told apart by their place", () => {
  const body = open("<p>Yes.</p><p>Yes.</p><p>Yes.</p>")
  const highlight = { quote: "Yes.", prefix: "", suffix: "", position: 10 }

  assert.equal(find(body, highlight).startContainer, body.querySelectorAll("p")[2].firstChild)
})

test("a passage that left the story is not found", () => {
  const body = open("<p>The text was rewritten.</p>")

  assert.equal(find(body, { quote: "the old text", prefix: "", suffix: "", position: 0 }), null)
})
