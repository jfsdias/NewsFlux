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
  mutedProjectionState,
  resetContent,
  setActiveContent,
  setArticleListSource,
  setEntries,
} = await load("store/contentState.js")
const { addMuteRule, muteClockState, muteState, pruneExpiredMutes, unmute } =
  await load("store/muteState.js")
const { updateSettings } = await load("store/settingsState.js")
const { applySettingsBackup, buildSettingsBackup, parseSettingsBackup } = await load(
  "utils/settings-transfer.js",
)

const entries = [
  { id: 1, title: "Storm warning", status: "unread" },
  { id: 2, title: "Calm day", status: "unread" },
  { id: 3, title: "Garden tips", status: "unread" },
]
const displayedIds = () => displayedEntriesState.get().map(({ id }) => id)

const start = (source = "all") => {
  resetContent()
  muteState.set([])
  updateSettings({ removeDuplicates: "none" })
  setArticleListSource({ from: source, id: null })
  setEntries(entries)
}

test("a word mute hides entries from the displayed list and unmuting restores them", () => {
  start()
  addMuteRule({ kind: "word", term: "storm", duration: "week" })
  assert.deepEqual(displayedIds(), [2, 3])
  assert.equal(mutedProjectionState.get().hidden.length, 1)
  unmute(muteState.get()[0].id)
  assert.deepEqual(displayedIds(), [1, 2, 3])
})

test("muting never changes the canonical entries or their read state", () => {
  start()
  const before = structuredClone(entries)
  addMuteRule({ kind: "word", term: "storm", duration: "day" })
  assert.deepEqual(entries, before)
  assert.deepEqual(
    contentState.get().entries.map(({ id, status }) => [id, status]),
    [
      [1, "unread"],
      [2, "unread"],
      [3, "unread"],
    ],
  )
})

test("expired mutes stop applying and are cleaned up", () => {
  start()
  // Adding a mute ticks the clock; the old mute expired just before that tick. Anchor to the
  // store's clock, not Date.now(): wall time keeps moving after the tick.
  addMuteRule({ kind: "word", term: "calm", duration: "week" })
  muteState.set([
    {
      id: "old",
      kind: "word",
      term: "storm",
      createdAt: 0,
      expiresAt: muteClockState.get() - 1,
    },
  ])
  assert.deepEqual(displayedIds(), [1, 2, 3])
  assert.equal(muteState.get().length, 1)
  pruneExpiredMutes()
  assert.deepEqual(muteState.get(), [])
})

test("starred and history are never filtered", () => {
  for (const source of ["starred", "history"]) {
    start(source)
    addMuteRule({ kind: "word", term: "storm", duration: "week" })
    assert.deepEqual(displayedIds(), [1, 2, 3], source)
  }
})

test("the settings backup carries active mutes and old backups leave them alone", () => {
  start()
  addMuteRule({ kind: "word", term: "storm", duration: "week" })
  const backup = buildSettingsBackup()
  assert.equal(JSON.parse(backup).data.mutes[0].term, "storm")

  muteState.set([])
  applySettingsBackup(parseSettingsBackup(backup))
  assert.equal(muteState.get()[0].term, "storm")

  const legacy = JSON.parse(backup)
  delete legacy.data.mutes
  applySettingsBackup(parseSettingsBackup(JSON.stringify(legacy)))
  assert.equal(muteState.get().length, 1)
})

test("opening and closing a story reuse the mute projection until a list input changes", () => {
  start()
  addMuteRule({ kind: "word", term: "storm", duration: "week" })
  const projection = mutedProjectionState.get()
  assert.deepEqual(
    projection.visible.map(({ id }) => id),
    [2, 3],
  )
  setActiveContent(entries[1])
  assert.equal(mutedProjectionState.get(), projection)
  setActiveContent(null)
  assert.equal(mutedProjectionState.get(), projection)

  setArticleListSource({ from: "history", id: null })
  assert.equal(mutedProjectionState.get().visible, entries)
  setArticleListSource({ from: "all", id: null })
  muteClockState.set(muteState.get()[0].expiresAt + 1)
  assert.equal(mutedProjectionState.get().visible, entries)
})
