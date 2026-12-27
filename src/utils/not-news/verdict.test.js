import assert from "node:assert/strict"
import { test } from "node:test"

import {
  answerOnce,
  DEFAULT_NOT_NEWS_MODES,
  detectOnce,
  notNewsVerdict,
  projectNotNews,
  sanitizeNotNewsModes,
  standsOut,
} from "./verdict.js" // eslint-disable-line import/extensions

const story = (id, title, rest = {}) => ({
  id,
  title,
  url: `https://site.example/a/${id}`,
  ...rest,
})
const NEWS = story(1, "Senate committee approves new limits on bank fees")
const OFFER = story(2, "Wireless earbuds are 45% off today only")
const DRAW = story(3, "Mega-Sena draw 2,955: see the winning numbers")
const FRAUD = story(4, "Police arrest three over lottery ticket fraud")
const LIST = [NEWS, OFFER, DRAW, FRAUD]
const ids = (rows) => rows.map((row) => (row.entry ?? row).id)
const project = (options = {}) =>
  projectNotNews(options.entries ?? LIST, {
    isApplied: true,
    loadedAt: 1000,
    marks: {},
    modes: DEFAULT_NOT_NEWS_MODES,
    ...options,
  })

test("the reader's word wins over the rules, both ways", () => {
  assert.equal(notNewsVerdict(NEWS), null)
  assert.equal(notNewsVerdict(OFFER).kind, "deal")
  assert.equal(notNewsVerdict(OFFER).byOwner, false)
  assert.equal(notNewsVerdict(OFFER, { mark: "not-clickbait", at: 1 }), null)
  const owner = [{ code: "owner", value: "" }]
  assert.deepEqual(notNewsVerdict(NEWS, { mark: "clickbait", kind: "sponsored", at: 1 }), {
    kind: "sponsored",
    label: "sponsored",
    reasons: owner,
    byOwner: true,
  })
  // The kind the reader chose, not the one the rules saw.
  const corrected = notNewsVerdict(OFFER, { mark: "clickbait", kind: "guide", at: 1 })
  assert.equal(corrected.kind, "guide")
  assert.deepEqual(corrected.reasons, owner)
})

test("a mark from before the kinds says only that it is not news", () => {
  const old = notNewsVerdict(NEWS, { mark: "clickbait", at: 1 })
  assert.equal(old.kind, "clickbait")
  assert.equal(old.label, "owner")
  const both = notNewsVerdict(OFFER, { mark: "clickbait", at: 1 })
  assert.equal(both.kind, "deal")
  assert.equal(both.label, "deal")
  assert.equal(both.byOwner, true)
  assert.equal(both.reasons[0].code, "title")
})

test("each kind goes where the reader chose, in the list's own order", () => {
  const gathered = project()
  assert.deepEqual(ids(gathered.visible), [1, 4])
  assert.deepEqual(ids(gathered.aside), [2, 3])
  assert.deepEqual(gathered.hidden, [])

  const mixed = project({ modes: { ...DEFAULT_NOT_NEWS_MODES, lottery: "hide", deal: "label" } })
  assert.deepEqual(ids(mixed.visible), [1, 2, 4])
  assert.deepEqual(mixed.aside, [])
  assert.deepEqual(ids(mixed.hidden), [3])
})

test("a list with nothing to move is the same list", () => {
  const entries = [NEWS, FRAUD]
  assert.equal(project({ entries }).visible, entries)
  assert.equal(project({ isApplied: false }).visible, LIST)
})

test("a fresh mark keeps its place until the next load; the opposite one acts at once", () => {
  const marks = { 1: { mark: "clickbait", at: 2000 }, 2: { mark: "not-clickbait", at: 2000 } }
  assert.deepEqual(ids(project({ marks }).visible), [1, 2, 4])
  assert.deepEqual(ids(project({ marks, loadedAt: 3000 }).visible), [2, 4])
  assert.deepEqual(ids(project({ marks, loadedAt: 3000 }).aside), [1, 3])
})

test("what the reader says after the list loaded changes nothing in prominence until the next load", () => {
  const at = 2000
  const loaded = (mark, loadedAt) => standsOut(NEWS, mark, { loadedAt })
  assert.equal(loaded({ mark: "clickbait", kind: "deal", at }, 1000), true)
  assert.equal(loaded({ mark: "clickbait", kind: "deal", at }, 3000), false)
  // It was an offer when the list loaded, by the rules or by the reader.
  assert.equal(loaded({ mark: "not-clickbait", from: "deal", at }, 1000), false)
  assert.equal(loaded({ mark: "not-clickbait", from: "deal", at }, 3000), true)
  assert.equal(standsOut(OFFER, null, { loadedAt: 1000 }), false)
})

test("another kind for a story already set apart leaves it where it is until the next load", () => {
  const marks = { 2: { mark: "clickbait", kind: "guide", from: "deal", at: 2000 } }
  const modes = { ...DEFAULT_NOT_NEWS_MODES, guide: "label" }
  const now = project({ marks, modes })
  assert.deepEqual(ids(now.aside), [2, 3])
  assert.equal(now.aside[0].label, "guide")
  assert.deepEqual(ids(project({ marks, modes, loadedAt: 3000 }).visible), [1, 2, 4])
})

test("a story read or starred keeps its answer, and its first text may still change it", () => {
  const bare = story(9, "A quiet corner of the coast")
  assert.equal(detectOnce(bare), null)
  const paid = { ...bare, content: "<p>This is a sponsored post by a hotel group.</p>" }
  assert.equal(detectOnce(paid).kind, "sponsored")
  assert.equal(detectOnce({ ...paid, status: "read" }), detectOnce(paid))
  assert.equal(detectOnce({ ...bare, status: "read" }).kind, "sponsored")
})

test("a lesson's answer is kept by story, and a story without a number is asked every time", () => {
  let asked = 0
  const learned = {
    judge: ({ url }) => {
      asked += 1
      return url.endsWith("/deal") ? { kind: "deal", reasons: [] } : null
    },
  }
  const numbered = { ...NEWS, url: "https://site.example/deal" }
  assert.equal(answerOnce(numbered, learned).kind, "deal")
  assert.equal(answerOnce(numbered, learned).kind, "deal")
  assert.equal(asked, 1)
  const bare = { title: NEWS.title, url: "https://site.example/deal" }
  assert.equal(answerOnce(bare, learned).kind, "deal")
  assert.equal(answerOnce({ ...bare, url: "https://site.example/a" }, learned), null)
})

test("a stored choice keeps the kinds and the ways it knows", () => {
  assert.deepEqual(sanitizeNotNewsModes(null), DEFAULT_NOT_NEWS_MODES)
  assert.deepEqual(sanitizeNotNewsModes({ lottery: "hide", deal: "burn", other: "hide" }), {
    ...DEFAULT_NOT_NEWS_MODES,
    lottery: "hide",
  })
})
