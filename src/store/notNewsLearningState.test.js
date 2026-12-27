import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { setTimeout as wait } from "node:timers/promises"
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

const stored = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => stored.get(key) ?? null,
    key: (index) => [...stored.keys()][index] ?? null,
    get length() {
      return stored.size
    },
    removeItem: (key) => stored.delete(key),
    setItem: (key, value) => stored.set(key, String(value)),
  },
})

const load = (file) => import(pathToFileURL(path.join(sourceRoot, file)).href)
const { commitArticleListSnapshot, contentState, notNewsProjectionState } =
  await load("store/contentState.js")
const { correctionCountState, forgetLearned, keepLeftAlone, learnedState } = await load(
  "store/notNewsLearningState.js",
)
const { ownerMarksState, restoreOwnerMarks, setStoriesKind } = await load(
  "store/ownerMarksState.js",
)
const { settingsState, updateSettings } = await load("store/settingsState.js")

const LEFT_KEY = "not-news-left:v1"
// Longer than the pause before a lesson.
const LESSON_MS = 400

const story = (id, title, folder, source = 1) => ({
  id,
  title,
  status: "unread",
  url: `https://paper.example/${folder}/${id}.html`,
  feed: { id: source },
})
const NEWS = [
  "Council approves the new bridge over the river",
  "Rail strike called off hours before the first train",
  "Heavy rain closes two highways in the south",
  "Teachers and city hall reach a deal after nine days",
  "Port workers vote to keep the night ferry",
  "Museum returns forty carved doors to the village",
].map((title, index) => story(100 + index, title, "city"))
const FINDS = [
  "A lamp that follows the light of the day",
  "The quiet fan everyone in the office wants",
  "This backpack survived a whole year of rain",
  "The coffee grinder that made mornings simple",
  "A chair for people who work at the kitchen table",
  "Six mugs that keep the tea warm",
].map((title, index) => story(200 + index, title, "finds"))
const NEXT = story(300, "A kettle with a very long memory", "finds")

const show = (entries) => {
  contentState.set({ ...contentState.get(), infoFrom: "feed", infoId: 1, isArticleListReady: true })
  commitArticleListSnapshot({
    entries,
    loadMoreVisible: false,
    snapshotIdentity: "list",
    temporalPaginationState: null,
    total: entries.length,
  })
}
const correct = (entries, kind) => {
  setStoriesKind(entries, kind, {
    isLearning: settingsState.get().learnNotNews,
    learned: learnedState.get(),
  })
  return keepLeftAlone(entries, contentState.get().entries)
}
const aside = () => notNewsProjectionState.get().aside.map(({ entry }) => entry.id)
const left = () => JSON.parse(stored.get(LEFT_KEY) ?? '{"stories":[]}').stories

beforeEach(() => {
  restoreOwnerMarks({})
  updateSettings({ learnNotNews: true, removeDuplicates: "none", showStatus: "all" })
  forgetLearned()
})

test("corrections teach the next list, not the one on screen", async () => {
  show([...NEWS, ...FINDS])
  assert.deepEqual(aside(), [])
  correct(FINDS, "deal")
  await wait(LESSON_MS)
  assert.equal(correctionCountState.get(), FINDS.length)
  contentState.setKey("entries", [...NEWS, ...FINDS, NEXT])
  assert.deepEqual(aside(), [], "nothing moves under the finger")

  show([...NEWS, ...FINDS, NEXT])
  assert.deepEqual(
    aside(),
    [...FINDS, NEXT].map(({ id }) => id),
  )
  const { reasons } = notNewsProjectionState.get().aside.at(-1)
  assert.deepEqual(reasons, [{ code: "learned", value: "/finds/", count: FINDS.length }])
})

test("a list that loads right after the corrections already goes by them", () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  show([...NEWS, ...FINDS, NEXT])
  assert.equal(aside().includes(NEXT.id), true)
})

test("a list that loads as the app opens goes by the old corrections, and keeps them", async () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  const file = pathToFileURL(path.join(sourceRoot, "store/notNewsLearningState.js"))
  const opened = await import(`${file.href}?opened`)
  opened.applyLearned()
  const learned = opened.learnedState.get()
  assert.equal(learned.count, FINDS.length)
  await wait(20)
  assert.equal(opened.learnedState.get(), learned)
})

test("a learned mistake is one tap away: the word of the reader is kept and heard", async () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  await wait(LESSON_MS)
  show([...NEWS, ...FINDS, NEXT])
  // The rules call it news as well, so without the lesson this would need no mark.
  correct([NEXT], null)
  assert.equal(ownerMarksState.get().marks[NEXT.id].mark, "not-clickbait")
  assert.equal(aside().includes(NEXT.id), false)
})

test("only stories of the same source that the reader did not correct are kept, and only a sample", () => {
  const elsewhere = story(400, "Mayor vetoes the parking bill", "city", 2)
  show([...NEWS, ...FINDS, elsewhere].map((entry) => ({ ...entry, content: "<p>Long text</p>" })))
  correct(FINDS.slice(0, 2), "deal")
  assert.deepEqual(
    left()
      .map(({ id }) => Number(id))
      .toSorted((a, b) => a - b),
    [...NEWS, ...FINDS.slice(2)].map(({ id }) => id),
  )
  assert.deepEqual(Object.keys(left()[0].sample), ["title", "url", "tags", "author"])
})

test("Undo takes back what a correction kept, and a busy source leaves the others their lesson", () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  const before = left()
  show(
    Array.from({ length: 1000 }, (_, index) =>
      story(1000 + index, `Item ${index} on the shelf`, "shop", 2),
    ),
  )
  const { entries } = contentState.get()
  const undo = correct(
    entries.filter((_entry, index) => index % 20 === 0),
    "deal",
  )
  assert.equal(left().length, 800)
  assert.equal(left().filter(({ source }) => source === "1").length, before.length)
  undo()
  assert.deepEqual(left(), before)
})

test("switched off, it keeps nothing new and the rules answer alone", async () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  await wait(LESSON_MS)
  show([...NEWS, ...FINDS, NEXT])
  assert.equal(aside().includes(NEXT.id), true)

  updateSettings({ learnNotNews: false })
  assert.equal(aside().includes(NEXT.id), false)
  const before = stored.get(LEFT_KEY)
  const count = correctionCountState.get()
  correct([NEXT], "guide")
  assert.equal(stored.get(LEFT_KEY), before)
  assert.equal(ownerMarksState.get().marks[NEXT.id].kind, "guide")
  assert.equal(correctionCountState.get(), count)
})

test("forgetting starts over, leaves the reader's types alone and can be undone", async () => {
  show([...NEWS, ...FINDS])
  correct(FINDS, "deal")
  await wait(LESSON_MS)
  show([...NEWS, ...FINDS, NEXT])

  const undo = forgetLearned()
  assert.equal(correctionCountState.get(), 0)
  assert.deepEqual(left(), [])
  assert.deepEqual(
    aside(),
    FINDS.map(({ id }) => id),
  )
  undo()
  assert.equal(correctionCountState.get(), FINDS.length)
  assert.equal(aside().includes(NEXT.id), true)
})
