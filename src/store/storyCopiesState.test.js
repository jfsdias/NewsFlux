import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {},
  },
})

const load = (file) => import(pathToFileURL(path.join(sourceRoot, file)).href)
const {
  contentState,
  displayedEntriesState,
  duplicateProjectionState,
  invalidateArticleList,
  resetContent,
  setActiveContent,
  setArticleListSource,
  setEntries,
} = await load("store/contentState.js")
const { resetData, setFeedsData } = await load("store/dataState.js")
const { updateSettings } = await load("store/settingsState.js")

const { feedTriageResultState } = await load("store/feedTriageState.js")
const {
  cardIdOf,
  createCardOpenState,
  differentHeadline,
  groupStoryCopies,
  openCardIdState,
  setTappedCopy,
  storyCopiesLabel,
  storyCopiesState,
} = await load("store/storyCopiesState.js")
const { sameStoryState } = await load("store/sameStoryState.js")

const copy = (id, feed_id, title = "City park opens") => ({
  id,
  feed_id,
  title,
  published_at: new Date(1000 * id).toISOString(),
})
const ids = (items) => items.map(({ id }) => id)
const t = (key, args) => [key, args]
const start = (entries, groups = [], removeDuplicates = "title", feeds = []) => {
  resetContent()
  resetData()
  sameStoryState.set(new Map())
  setFeedsData(feeds)
  updateSettings({ removeDuplicates, feedTriage: true, hideClickbait: false })
  setArticleListSource({ from: "all" })
  setEntries(entries)
  feedTriageResultState.set({ scope: "test", largeView: true, groups, clickbait: {} })
  return storyCopiesState.get()
}

test("duplicates survive pagination and refresh without changing canonical entries", () => {
  const entries = [copy(1, 1), copy(2, 2), copy(3, 3, "A different story")]
  const before = structuredClone(entries)
  assert.deepEqual(ids(start(entries).get(1)), [2])
  invalidateArticleList()
  setEntries([...entries, copy(4, 2)])
  assert.deepEqual(ids(displayedEntriesState.get()), [1, 3])
  assert.deepEqual(ids(storyCopiesState.get().get(1)), [2, 4])
  assert.deepEqual(entries, before)
  assert.deepEqual(ids(contentState.get().entries), [1, 2, 3, 4])
  updateSettings({ removeDuplicates: "none" })
  assert.deepEqual(ids(displayedEntriesState.get()), [1, 2, 3, 4])
  assert.equal(storyCopiesState.get().size, 0)
})
test("starred and history stay exempt, new sources do not inherit copies", () => {
  start([copy(1, 1), copy(2, 1)])
  for (const from of ["starred", "history"]) {
    setArticleListSource({ from })
    assert.deepEqual(ids(duplicateProjectionState.get().entries), [1, 2])
    assert.equal(storyCopiesState.get().size, 0)
  }
  setArticleListSource({ from: "feed", id: 8 })
  setEntries([copy(4, 8)])
  assert.equal(storyCopiesState.get().size, 0)
})
test("triage alone keeps every same-source version, without the representative", () => {
  const items = [copy(1, 1), copy(2, 1), copy(3, 1)]
  const map = start(items, [{ representativeId: 2, memberIds: [1, 2, 3] }], "none")
  assert.deepEqual([...map.keys()], [2])
  assert.deepEqual(ids(map.get(2)), [1, 3])
  const { sources, versions } = groupStoryCopies(items[1], map.get(2))
  assert.deepEqual(sources, [])
  assert.deepEqual(ids(versions), [3, 1])
})
test("mixed projections carry the duplicates of every member exactly once", () => {
  const entries = [
    copy(1, 1),
    copy(2, 2),
    copy(3, 3, "Another"),
    copy(4, 1, "Another"),
    copy(5, 4, "Unique"),
  ]
  const map = start(entries, [{ representativeId: 1, memberIds: [1, 3, 3] }])
  assert.deepEqual([...map.keys()], [1])
  assert.deepEqual(
    ids(map.get(1)).toSorted((a, b) => a - b),
    [2, 3, 4],
  )
  const { sources, versions } = groupStoryCopies(entries[0], map.get(1))
  assert.deepEqual(
    sources.map((copies) => ids(copies)),
    [[3], [2]],
  )
  assert.deepEqual(ids(versions), [4])
})
test("two copies in B mean one source and two links, newest first, without embedded feeds", () => {
  const story = copy(1, 1)
  const { sources, versions } = groupStoryCopies(story, [
    copy(2, 2),
    copy(3, 3),
    copy(4, "2"),
    copy(5, 1),
  ])
  assert.deepEqual(
    sources.map((copies) => ids(copies)),
    [[4, 2], [3]],
  )
  assert.deepEqual(ids(versions), [5])
  assert.deepEqual(
    groupStoryCopies(story, [copy(2, 2), copy(4, 2)]).sources.map((copies) => ids(copies)),
    [[4, 2]],
  )
})
test("missing feeds and unique stories lose no entries", () => {
  assert.equal(start([copy(1), copy(2, 2, "Another")]).size, 0)
  const map = start([copy(1), copy(2), copy(3, 2)])
  assert.deepEqual(ids(map.get(1)), [2, 3])
  assert.deepEqual(ids(groupStoryCopies(copy(1), map.get(1)).versions), [2])
})
test("label uses one short name through 18 characters, otherwise the unique count", () => {
  assert.deepEqual(storyCopiesLabel(t, 1, "12345678901234567🌱"), [
    "article_card.also_in",
    { name: "12345678901234567🌱" },
  ])
  for (const [count, name] of [
    [1, "1234567890123456789"],
    [1, ""],
    [2, "Park"],
    [12, "Park"],
  ]) {
    assert.deepEqual(storyCopiesLabel(t, count, name), [
      "article_card.also_in_sources",
      { smart_count: count },
    ])
  }
})
test("headline ignores punctuation, case and surrounding whitespace, preserving accents and numbers", () => {
  assert.equal(differentHeadline("  Parque: abre! ", "PARQUE abre."), false)
  assert.equal(differentHeadline("Parque", "Párque"), true)
  assert.equal(differentHeadline("Park 1", "Park 2"), true)
})
test("an open copy stands at the card that lists it; a card and an unknown story at themselves", () => {
  start([copy(1, 1), copy(2, 2), copy(3, 3, "Another")])
  for (const [id, card] of [
    [1, 1],
    [2, 1],
    [3, 3],
    [9, 9],
    [null, null],
  ]) {
    assert.equal(cardIdOf(id), card)
  }
  assert.equal(openCardIdState.get(), null)
  setActiveContent(copy(2, 2))
  assert.equal(openCardIdState.get(), 1)
  assert.equal(createCardOpenState(1).get(), true)
  assert.equal(createCardOpenState(3).get(), false)
})
test("Home keeps its own order and coverage", () => {
  start([copy(1, 1), copy(2, 2)])
  setArticleListSource({ from: "home" })
  setEntries([copy(1, 1), copy(2, 2)])
  assert.equal(storyCopiesState.get().size, 0)
  assert.equal(cardIdOf(2), 2)
})

const catalogFeed = (id, title = `Source ${id}`) => ({
  id,
  title,
  site_url: `https://source${id}.example.invalid`,
  feed_url: `https://source${id}.example.invalid/rss`,
  category: { id: 1, title: "News" },
})

test("joins local copies and server copies, local wins, unknown feed dropped, direct only", () => {
  const feeds = [catalogFeed(1), catalogFeed(2), catalogFeed(3), catalogFeed(4)]
  const entries = [
    { ...copy(1, 1, "City opens waterfront library"), status: "unread" },
    { ...copy(2, 2, "City opens waterfront library"), status: "read" },
    { ...copy(5, 3, "Unrelated story in list"), status: "unread" },
  ]
  start(entries, [], "title", feeds)
  // Entry 1 has local copy 2; server sends 2 (no status), 5 (also in list), 6 (feed 4, unloaded),
  // 7 (feed 99 not in catalogue), and 1 (self).
  sameStoryState.set(
    new Map([
      [
        1,
        {
          title: "City opens waterfront library",
          near: 0,
          others: [
            {
              id: 2,
              feed_id: 2,
              published_at: entries[1].published_at,
              title: "City opens waterfront library",
              score: 8,
              cosine: 0.92,
              near: 0,
              rivals: [],
            },
            {
              id: 5,
              feed_id: 3,
              published_at: entries[0].published_at,
              title: "Waterfront library opens to city residents",
              score: 7,
              cosine: 0.85,
              near: 0,
              rivals: [],
            },
            {
              id: 6,
              feed_id: 4,
              published_at: entries[0].published_at,
              title: "Waterfront library opens to city residents",
              score: 6.5,
              cosine: 0.81,
              near: 0,
              rivals: [],
            },
            {
              id: 7,
              feed_id: 99,
              published_at: entries[0].published_at,
              title: "Waterfront library opens from removed source",
              score: 8,
              cosine: 0.9,
              near: 0,
              rivals: [],
            },
            {
              id: 1,
              feed_id: 1,
              published_at: entries[0].published_at,
              title: "City opens waterfront library",
              score: 9,
              cosine: 1,
              near: 0,
              rivals: [],
            },
          ],
        },
      ],
      // Copy 2 is hidden locally; its own server links never leak onto story 1 (direct pairs only).
      [
        2,
        {
          title: "City opens waterfront library",
          near: 0,
          others: [
            {
              id: 8,
              feed_id: 4,
              published_at: entries[0].published_at,
              title: "Waterfront library second hop",
              score: 8,
              cosine: 0.9,
              near: 0,
              rivals: [],
            },
          ],
        },
      ],
    ]),
  )

  const copies = storyCopiesState.get().get(1)
  assert.deepEqual(
    copies.map((item) => item.id),
    [2, 5, 6],
  )
  // Local copy 2 wins with its status; card 5 in the list also keeps its local status; unloaded 6 has no status.
  assert.equal(copies[0].status, "read")
  assert.equal(copies[1].status, "unread")
  assert.equal(copies[2].status, undefined)
})

test("unchanged story copies keep the exact same array reference", () => {
  const feeds = [catalogFeed(1), catalogFeed(2), catalogFeed(3)]
  const entries = [
    { ...copy(1, 1, "City opens waterfront library"), status: "unread" },
    { ...copy(2, 1, "Another quiet park story"), status: "unread" },
  ]
  start(entries, [], "none", feeds)
  const record1 = {
    title: "City opens waterfront library",
    near: 0,
    others: [
      {
        id: 10,
        feed_id: 2,
        published_at: entries[0].published_at,
        title: "Waterfront library opens to city",
        score: 7,
        cosine: 0.85,
        near: 0,
        rivals: [],
      },
    ],
  }
  sameStoryState.set(new Map([[1, record1]]))
  const firstMap = storyCopiesState.get()
  const firstArr1 = firstMap.get(1)
  assert.equal(firstArr1.length, 1)

  // Updating entry 2 must preserve the exact array reference for entry 1!
  sameStoryState.set(
    new Map([
      [1, record1],
      [
        2,
        {
          title: "Another quiet park story",
          near: 0,
          others: [
            {
              id: 20,
              feed_id: 3,
              published_at: entries[1].published_at,
              title: "Quiet park story opens",
              score: 6,
              cosine: 0.82,
              near: 0,
              rivals: [],
            },
          ],
        },
      ],
    ]),
  )
  const secondMap = storyCopiesState.get()
  assert.equal(secondMap.get(1), firstArr1)
  assert.equal(secondMap.get(2).length, 1)
})

const answerOf = (title, ...others) => ({
  title,
  near: 0,
  others: others.map(([id, feed_id]) => ({
    id,
    feed_id,
    published_at: copy(id, feed_id).published_at,
    title,
    score: 8,
    cosine: 0.9,
    near: 0,
    rivals: [],
  })),
})

test("a copy two cards list stands at the card whose sheet it was opened from", () => {
  const feeds = [catalogFeed(1), catalogFeed(2)]
  start([copy(1, 1, "City park opens"), copy(2, 1, "City park opens again")], [], "none", feeds)
  sameStoryState.set(
    new Map([
      [1, answerOf("City park opens", [9, 2])],
      [2, answerOf("City park opens again", [9, 2])],
    ]),
  )
  assert.equal(cardIdOf(9), 1)
  setTappedCopy(9, 2)
  assert.equal(cardIdOf(9), 2)
  sameStoryState.set(new Map([[1, answerOf("City park opens", [9, 2])]]))
  assert.equal(cardIdOf(9), 1, "a card that no longer lists it is not its card")
})

test("a copy hidden under another card keeps its own status", () => {
  const feeds = [1, 2, 3].map((id) => catalogFeed(id))
  const hidden = { ...copy(3, 3, "The new park"), status: "read" }
  start([copy(1, 1, "City park opens"), copy(2, 2, "The new park"), hidden], [], "title", feeds)
  sameStoryState.set(new Map([[1, answerOf("City park opens", [3, 3])]]))
  assert.equal(storyCopiesState.get().get(1)[0].status, "read")
})

test("reading a story leaves the arrays of the others alone; a source that leaves takes its copy", () => {
  const feeds = [1, 2, 3].map((id) => catalogFeed(id))
  const entries = [copy(1, 1, "City park opens"), copy(2, 1, "The ferry is late")]
  start(entries, [], "none", feeds)
  sameStoryState.set(
    new Map([
      [1, answerOf("City park opens", [8, 2])],
      [2, answerOf("The ferry is late", [9, 3])],
    ]),
  )
  const before = storyCopiesState.get()
  setEntries([entries[0], { ...entries[1], status: "read" }])
  assert.notEqual(storyCopiesState.get(), before)
  assert.equal(storyCopiesState.get().get(1), before.get(1))
  assert.equal(storyCopiesState.get().get(2), before.get(2))
  setFeedsData(feeds.slice(0, 2))
  assert.deepEqual([...storyCopiesState.get().keys()], [1])
})
