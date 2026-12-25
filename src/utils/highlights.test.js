/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  filterHighlights,
  formatHighlightsAsMarkdown,
  formatHighlightShare,
  getHighlightAccount,
  getHighlightsOfEntry,
  groupHighlightsByStory,
  MAX_NOTE_LENGTH,
  MAX_QUOTE_LENGTH,
  mergeHighlights,
  sanitizeHighlights,
} from "./highlights.js"

const build = (changes = {}) => ({
  id: "h1",
  account: "1:reader",
  entryId: 10,
  url: "https://news.example/a",
  title: "A quiet vote",
  source: "Example Daily",
  publishedAt: "2026-12-20T10:00:00Z",
  quote: "the budget passed",
  prefix: "On Monday ",
  suffix: " by one vote",
  position: 40,
  note: "",
  createdAt: 1000,
  updatedAt: 1000,
  ...changes,
})

test("a stored highlight comes back whole", () => {
  assert.deepEqual(sanitizeHighlights([build({ note: "Check this" })]), [
    build({ note: "Check this" }),
  ])
})

test("what is not a highlight is left out, and one id counts once", () => {
  assert.deepEqual(
    sanitizeHighlights([
      null,
      "text",
      build({ id: "" }),
      build({ id: "h2", quote: "  " }),
      build({ id: "h3", account: "" }),
      build(),
      build({ note: "the same id" }),
    ]),
    [build()],
  )
  assert.deepEqual(sanitizeHighlights("nothing"), [])
})

test("damaged fields do not lose the words", () => {
  const [highlight] = sanitizeHighlights([
    {
      id: "h1",
      account: "1:reader",
      quote: "x".repeat(MAX_QUOTE_LENGTH + 5),
      note: "n".repeat(MAX_NOTE_LENGTH + 5),
      url: "javascript:alert(1)",
      position: -3,
      entryId: "ten",
      createdAt: "yesterday",
    },
  ])

  assert.equal(highlight.quote.length, MAX_QUOTE_LENGTH)
  assert.equal(highlight.note.length, MAX_NOTE_LENGTH)
  assert.deepEqual(
    { ...highlight, quote: "", note: "" },
    {
      id: "h1",
      account: "1:reader",
      entryId: null,
      url: "",
      title: "",
      source: "",
      publishedAt: "",
      quote: "",
      prefix: "",
      suffix: "",
      position: 0,
      note: "",
      createdAt: 0,
      updatedAt: 0,
    },
  )
})

test("the account is the person, not the address of the server", () => {
  assert.equal(getHighlightAccount({ id: 1, username: "reader" }), "1:reader")
  assert.equal(getHighlightAccount(null), null)
  assert.equal(getHighlightAccount({ id: 1 }), null)
})

test("a story has the highlights with its id or its address, in reading order", () => {
  const highlights = [
    build({ id: "late", position: 90 }),
    build({ id: "early", position: 5 }),
    build({ id: "same-address", entryId: 77, position: 50 }),
    build({ id: "other", entryId: 11, url: "https://news.example/b" }),
    build({ id: "no-address", entryId: 12, url: "" }),
  ]

  assert.deepEqual(
    getHighlightsOfEntry(highlights, { id: 10, url: "https://news.example/a" }).map(({ id }) => id),
    ["early", "same-address", "late"],
  )
  assert.deepEqual(getHighlightsOfEntry(highlights, { id: 99, url: "" }), [])
  assert.deepEqual(getHighlightsOfEntry(highlights, null), [])
})

test("the list goes by story, the one marked last first", () => {
  const groups = groupHighlightsByStory([
    build({ id: "a2", position: 60, createdAt: 1000 }),
    build({ id: "b1", entryId: 11, url: "https://news.example/b", title: "B", createdAt: 2000 }),
    build({ id: "a1", position: 10, createdAt: 3000 }),
    build({ id: "c1", entryId: 12, url: "", title: "C", createdAt: 500 }),
    build({ id: "c2", entryId: 12, url: "", title: "C", createdAt: 400, position: 1 }),
  ])

  assert.deepEqual(
    groups.map(({ highlights, story }) => [story.title, highlights.map(({ id }) => id)]),
    [
      ["A quiet vote", ["a1", "a2"]],
      ["B", ["b1"]],
      ["C", ["c2", "c1"]],
    ],
  )
})

test("a search looks in the words, the note, the title and the source, without accents", () => {
  const highlights = [
    build({ id: "quote", quote: "A votação terminou" }),
    build({ id: "note", note: "Ligar para a redação" }),
    build({ id: "title", title: "Orçamento aprovado" }),
    build({ id: "source", source: "Jornal Público" }),
  ]
  const search = (query) => filterHighlights(highlights, query).map(({ id }) => id)

  assert.deepEqual(search("votacao"), ["quote"])
  assert.deepEqual(search("REDAÇÃO"), ["note"])
  assert.deepEqual(search("orcamento"), ["title"])
  assert.deepEqual(search("publico"), ["source"])
  assert.equal(search("  ").length, 4)
})

test("a backup adds to what is here, and the newer note wins", () => {
  const current = [
    build({ id: "kept", note: "newer here", updatedAt: 9 }),
    build({ id: "older", note: "older here", updatedAt: 1 }),
    build({ id: "only-here" }),
  ]
  const merged = mergeHighlights(current, [
    build({ id: "kept", note: "older there", updatedAt: 5 }),
    build({ id: "older", note: "newer there", updatedAt: 5 }),
    build({ id: "only-there" }),
  ])

  assert.deepEqual(
    merged.map(({ id, note }) => [id, note]),
    [
      ["kept", "newer here"],
      ["older", "newer there"],
      ["only-here", ""],
      ["only-there", ""],
    ],
  )
})

test("a backup of another account's highlights does not touch that account's own", () => {
  const theirs = build({ account: "2:guest", note: "theirs" })
  const merged = mergeHighlights([theirs], [build({ note: "mine" })])

  assert.deepEqual(
    merged.map(({ account, note }) => [account, note]),
    [
      ["2:guest", "theirs"],
      ["1:reader", "mine"],
    ],
  )
})

test("sharing sends the words, the title and the link, never the note", () => {
  assert.equal(
    formatHighlightShare(build({ note: "private" })),
    "“the budget passed”\n\nA quiet vote\nhttps://news.example/a",
  )
  assert.equal(formatHighlightShare(build({ title: "", url: "" })), "“the budget passed”")
})

test("the exported file is Markdown, with the notes", () => {
  const groups = groupHighlightsByStory([
    build({ title: "Budget [live]", note: "Compare with last year", quote: "one\ntwo" }),
    build({ id: "h2", position: 80 }),
    build({ id: "h3", entryId: 9, url: "", source: "", publishedAt: "", createdAt: 1 }),
  ])

  assert.equal(
    formatHighlightsAsMarkdown(groups, { heading: "Highlights & notes", untitled: "Untitled" }),
    String.raw`# Highlights & notes

## [Budget \[live\]](https://news.example/a)

Example Daily · 2026-12-20

> one
> two

Compare with last year

> the budget passed

## A quiet vote

> the budget passed
`,
  )
})
