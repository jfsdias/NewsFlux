import { atom, computed } from "nanostores"

import { forgetOwnerSamples, OWNER_MARK_NEWS, ownerMarksState, toSample } from "./ownerMarksState"
import { settingsState } from "./settingsState"

import { learnFrom, sourceOf } from "@/utils/not-news/learn"
import { detectOnce } from "@/utils/not-news/verdict"

// What the reader's corrections teach (utils/not-news/learn.js), all of it on the device. Next to the
// corrections (ownerMarksState) it keeps the stories of the same source that were around them and
// that the reader left alone, under "not-news-left:v1": `{ version, stories: [{ id, source, kind,
// sample }] }`, `kind` being what the rules had said. With the switch off nothing more is kept and
// nothing is used.

const LEFT_KEY = "not-news-left:v1"
const LEFT_CAP = 800
const LEFT_PER_CORRECTION = 25
const TRAIN_DELAY_MS = 300

const readLeft = () => {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(LEFT_KEY) ?? "null")
    return stored?.version === 1 && Array.isArray(stored.stories)
      ? stored.stories.filter((story) => story?.id && story.source && story.sample)
      : []
  } catch {
    return []
  }
}

let left = readLeft()

// The source with the most stories gives up its oldest ones, so none loses its lesson to another.
const withinCap = (stories) => {
  const bySource = new Map()
  for (const story of stories) {
    bySource.set(story.source, [...(bySource.get(story.source) ?? []), story])
  }
  for (let over = stories.length - LEFT_CAP; over > 0; over -= 1) {
    let most = []
    for (const some of bySource.values()) {
      most = some.length > most.length ? some : most
    }
    most.shift()
  }
  const kept = new Set([...bySource.values()].flat())
  return stories.filter((story) => kept.has(story))
}

const setLeft = (stories) => {
  left = withinCap(stories)
  try {
    globalThis.localStorage?.setItem(LEFT_KEY, JSON.stringify({ version: 1, stories: left }))
  } catch {
    // Private mode or a full quota: it still learns until the app closes.
  }
}

/**
 * What the lists go by now, or null: see `learnFrom`. It changes only when a list loads, so no story
 * leaves its place because another one was corrected.
 */
export const learnedState = atom(
  /** @type {import("@/utils/not-news/learn").Learned | null} */ (null),
)

const correctionsState = computed(ownerMarksState, ({ marks }) =>
  Object.values(marks).filter(({ feedId, sample }) => feedId && sample),
)
export const correctionCountState = computed(correctionsState, ({ length }) => length)

const learn = () => {
  if (!settingsState.get().learnNotNews) {
    return null
  }
  const { marks } = ownerMarksState.get()
  return learnFrom({
    corrections: correctionsState.get().map(({ feedId, kind, mark, sample }) => ({
      sample,
      source: feedId,
      kind: mark === OWNER_MARK_NEWS ? null : (kind ?? "clickbait"),
    })),
    left: left.filter(({ id }) => !marks[id]),
  })
}

/** @type {{ learned: import("@/utils/not-news/learn").Learned | null } | null} */
let waiting = null
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer

const learnNow = () => {
  clearTimeout(timer)
  timer = undefined
  waiting = { learned: learn() }
}

/** Puts in force what the latest corrections taught, also those of an instant ago. Called as a list loads. */
export const applyLearned = () => {
  if (timer !== undefined) {
    learnNow()
  }
  if (waiting) {
    learnedState.set(waiting.learned)
    waiting = null
  }
}

const learnSoon = () => {
  clearTimeout(timer)
  timer = setTimeout(learnNow, TRAIN_DELAY_MS)
}

/** Keeps the stories of the same source nearest to each corrected one, seen and not corrected. Returns its Undo. */
export const keepLeftAlone = (corrected, list) => {
  const before = left
  if (!settingsState.get().learnNotNews) {
    return () => {}
  }
  const { marks } = ownerMarksState.get()
  const kept = new Map(left.map((story) => [story.id, story]))
  for (const entry of corrected) {
    const source = sourceOf(entry)
    if (!source) {
      continue
    }
    const place = list.findIndex(({ id }) => id === entry.id)
    const around = list
      .map((other, index) => ({ other, distance: Math.abs(index - place) }))
      .filter(({ other }) => sourceOf(other) === source && !marks[String(other.id)])
      .toSorted((a, b) => a.distance - b.distance)
      .slice(0, LEFT_PER_CORRECTION)
    for (const { other } of around) {
      const id = String(other.id)
      kept.delete(id)
      kept.set(id, { id, source, kind: detectOnce(other)?.kind ?? null, sample: toSample(other) })
    }
  }
  setLeft([...kept.values()])
  return () => setLeft(before)
}

/** Forgets the lesson, not the reader's word on each story. Returns its Undo. */
export const forgetLearned = () => {
  const before = left
  const undoSamples = forgetOwnerSamples()
  setLeft([])
  learnNow()
  applyLearned()
  return () => {
    undoSamples()
    setLeft(before)
    learnNow()
    applyLearned()
  }
}

// The first lesson of a session is in force at once: the corrections it comes from are old.
if (correctionCountState.get() > 0) {
  timer = setTimeout(() => {
    learnNow()
    applyLearned()
  }, 0)
}
ownerMarksState.listen(learnSoon)

let isOn = settingsState.get().learnNotNews
settingsState.listen(({ learnNotNews }) => {
  if (learnNotNews !== isOn) {
    isOn = learnNotNews
    learnNow()
    applyLearned()
  }
})
