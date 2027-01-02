import assert from "node:assert/strict"
import test, { after, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()

const KEY = "highlights-v1"
const stored = new Map()
let refuse = false
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => stored.get(key) ?? null,
    removeItem: (key) => stored.delete(key),
    setItem: (key, value) => {
      if (refuse === true || refuse === key) {
        throw new Error("QuotaExceededError")
      }
      stored.set(key, String(value))
    },
  },
})

const {
  accountHighlightsState,
  addHighlight,
  highlightsState,
  importHighlights,
  removeHighlight,
  restoreHighlight,
  saveHighlightNote,
} = await dom.load("/src/store/highlightsState.js")
const { commitIdentityData } = await dom.load("/src/store/dataState.js")
const { clearSession } = await dom.load("/src/utils/session-state.js")
const { applySettingsBackup, buildSettingsBackup, parseSettingsBackup } = await dom.load(
  "/src/utils/settings-transfer.js",
)
const { MAX_HIGHLIGHTS, MAX_HIGHLIGHTS_SIZE } = await dom.load("/src/utils/highlights.js")

after(() => dom.close())

const ENTRY = {
  id: 10,
  url: "https://news.example/a",
  title: "A quiet vote",
  published_at: "2026-12-20T10:00:00Z",
  feed: { title: "Example Daily" },
}
const PASSAGE = { quote: "the budget passed", prefix: "a ", suffix: " b", position: 4 }
const read = () => JSON.parse(stored.get(KEY)).highlights
const add = (changes) => addHighlight(ENTRY, { ...PASSAGE, ...changes })
// The public way back in after writing storage directly: the storage event the store listens to.
const reloadFromStorage = () => {
  const event = new Event("storage")
  Object.defineProperty(event, "key", { value: KEY })
  globalThis.dispatchEvent(event)
}

beforeEach(() => {
  refuse = false
  stored.clear()
  reloadFromStorage()
  commitIdentityData({ id: 1, username: "reader" })
})

test("a highlight is written with a copy of what it needs from the story", () => {
  const { highlight, status } = add()

  assert.equal(status, "saved")
  assert.deepEqual(read(), [highlight])
  assert.deepEqual(accountHighlightsState.get(), [highlight])
  assert.equal(highlight.title, "A quiet vote")
  assert.equal(highlight.source, "Example Daily")
  assert.equal(highlight.account, "1:reader")
})

test("the same passage twice is one highlight", () => {
  const first = add().highlight

  assert.deepEqual(add(), { highlight: first, status: "saved" })
  assert.equal(read().length, 1)
})

test("a note is written, changed and taken away", () => {
  const { highlight } = add()

  assert.equal(saveHighlightNote(highlight, "Check the numbers "), "saved")
  assert.equal(read()[0].note, "Check the numbers")
  assert.ok(read()[0].updatedAt >= highlight.updatedAt)
  assert.equal(saveHighlightNote(highlight, "  "), "saved")
  assert.equal(read()[0].note, "")
})

test("deleting can be undone", () => {
  const { highlight } = add()
  saveHighlightNote(highlight, "Mine")

  const removed = removeHighlight(highlight.id)
  assert.equal(removed.note, "Mine")
  assert.deepEqual(read(), [])

  assert.equal(restoreHighlight(removed), "saved")
  assert.deepEqual(read(), [removed])
})

test("a change the device refuses is told, and nothing is shown as saved", () => {
  const { highlight } = add()
  refuse = true

  assert.equal(add({ quote: "another", position: 90 }).status, "failed")
  assert.equal(saveHighlightNote(highlight, "Lost?"), "failed")
  assert.equal(removeHighlight(highlight.id), null)
  assert.deepEqual(accountHighlightsState.get(), [highlight])
})

test("a full list refuses the next one instead of dropping the oldest", () => {
  const { highlight } = add()
  const many = Array.from({ length: MAX_HIGHLIGHTS }, (_, index) => ({
    ...highlight,
    id: `h${index}`,
    position: index + 100,
  }))
  stored.set(KEY, JSON.stringify({ version: 1, highlights: many }))
  reloadFromStorage()

  assert.equal(add({ quote: "one more" }).status, "full")
  assert.equal(read().length, MAX_HIGHLIGHTS)
})

test("the list may not take the room of the rest of the app", () => {
  const { highlight } = add()
  const note = "n".repeat(4000)
  const count = Math.floor(MAX_HIGHLIGHTS_SIZE / 4300)
  const many = Array.from({ length: count }, (_, index) => ({
    ...highlight,
    id: `h${index}`,
    note,
    quote: "q",
  }))
  stored.set(KEY, JSON.stringify({ version: 1, highlights: many }))
  reloadFromStorage()

  let status = "saved"
  for (let index = 0; index < 20 && status === "saved"; index += 1) {
    const added = add({ quote: `more ${index}`, position: 1000 + index })
    status = added.status === "saved" ? saveHighlightNote(added.highlight, note) : added.status
  }
  assert.equal(status, "full")
  assert.ok(stored.get(KEY).length <= MAX_HIGHLIGHTS_SIZE)
  // Less is always accepted.
  assert.equal(saveHighlightNote({ ...highlight, id: "h0" }, ""), "saved")
})

test("a note for a highlight that another tab deleted is not reported as kept", () => {
  const { highlight } = add()
  stored.set(KEY, JSON.stringify({ version: 1, highlights: [] }))

  assert.equal(saveHighlightNote(highlight, "Typed after it was gone"), "failed")
  assert.deepEqual(read(), [])
})

test("a note typed while the session ended is still written to its highlight", () => {
  const { highlight } = add()
  clearSession()

  assert.equal(saveHighlightNote(highlight, "Almost lost"), "saved")
  assert.equal(read()[0].note, "Almost lost")
})

test("a record nobody can read is set aside, not lost, when the next highlight is written", () => {
  stored.set(KEY, "{ not json")
  reloadFromStorage()

  assert.equal(add().status, "saved")
  assert.equal(stored.get(`${KEY}-unreadable`), "{ not json")
})

test("with no room to set it aside, an unreadable record is left alone and the change refused", () => {
  stored.set(KEY, "{ not json")
  reloadFromStorage()
  refuse = `${KEY}-unreadable`

  assert.equal(add().status, "failed")
  assert.equal(stored.get(KEY), "{ not json")
  assert.deepEqual(highlightsState.get(), [])
})

test("what another tab wrote is kept", () => {
  add()
  const other = { ...read()[0], id: "other-tab", position: 70 }
  stored.set(KEY, JSON.stringify({ version: 1, highlights: [...read(), other] }))

  add({ quote: "mine", position: 9 })

  assert.equal(read().length, 3)
  assert.equal(highlightsState.get().length, 3)
})

test("signing out keeps them, and only that account sees them again", () => {
  const { highlight } = add()

  clearSession()
  assert.deepEqual(accountHighlightsState.get(), [])
  assert.deepEqual(read(), [highlight])

  commitIdentityData({ id: 2, username: "guest" })
  assert.deepEqual(accountHighlightsState.get(), [])

  // The same person at another address of the server.
  commitIdentityData({ id: 1, username: "reader" })
  assert.deepEqual(accountHighlightsState.get(), [highlight])
})

test("nothing is written before the account is known", () => {
  clearSession()

  assert.equal(add().status, "failed")
  assert.equal(importHighlights([{ id: "from-backup", quote: "there" }]), "failed")
  assert.equal(stored.has(KEY), false)
})

test("a backup is added to this account's highlights", () => {
  const { highlight } = add()
  const { account: _account, ...portable } = { ...highlight, id: "from-backup", quote: "there" }

  assert.equal(importHighlights([portable, { broken: true }]), "saved")
  assert.deepEqual(
    read().map(({ account, id }) => [account, id]),
    [
      ["1:reader", highlight.id],
      ["1:reader", "from-backup"],
    ],
  )
})

test("the settings backup carries them without the account, and adds them back", () => {
  const { highlight } = add()
  saveHighlightNote(highlight, "Check the numbers")
  const backup = buildSettingsBackup()
  assert.equal(backup.includes("1:reader"), false)

  removeHighlight(highlight.id)
  const { highlight: later } = add({ quote: "written since", position: 70 })
  applySettingsBackup(parseSettingsBackup(backup))

  assert.deepEqual(
    read().map(({ account, id, note }) => [account, id, note]),
    [
      ["1:reader", later.id, ""],
      ["1:reader", highlight.id, "Check the numbers"],
    ],
  )
})

test("a backup from before highlights leaves them alone", () => {
  const { highlight } = add()
  const backup = JSON.parse(buildSettingsBackup())
  delete backup.data.highlights

  applySettingsBackup(parseSettingsBackup(JSON.stringify(backup)))
  assert.deepEqual(read(), [highlight])
})

test("a backup that does not fit changes nothing", () => {
  const { highlight } = add()
  const backup = JSON.parse(buildSettingsBackup())
  backup.data.highlights = Array.from({ length: MAX_HIGHLIGHTS }, (_, index) => ({
    ...highlight,
    id: `b${index}`,
  }))

  assert.throws(() => applySettingsBackup(parseSettingsBackup(JSON.stringify(backup))), {
    code: "highlights-full",
  })
  assert.deepEqual(read(), [highlight])
})

test("a record this version cannot read is never written over", () => {
  stored.set(KEY, JSON.stringify({ version: 2, highlights: { shape: "new" } }))
  reloadFromStorage()

  assert.equal(add().status, "failed")
  assert.equal(JSON.parse(stored.get(KEY)).version, 2)
})
