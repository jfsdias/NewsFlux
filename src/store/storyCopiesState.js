import { atom, computed } from "nanostores"

import { activeContentIdState, contentState, duplicateProjectionState } from "./contentState"
import { catalogFeedsByIdState } from "./dataState"
import { feedTriageProjectionState, visibleEntriesState } from "./feedTriageState"
import { sameStoryState } from "./sameStoryState"

import { selectStore } from "@/utils/nanostores"
import { sameStoriesOf } from "@/utils/same-story/rule"

const isHomeState = selectStore(contentState, ({ infoFrom }) => infoFrom === "home")
const loadedEntriesState = selectStore(contentState, ({ entries }) => entries)

const sourceId = (entry) => String(entry.feed_id ?? entry.feed?.id ?? "")

// An answer of the index is one object until it changes: what passed the rule is kept with it, or every story read in a
// long list would compare all its headlines again.
const passedByAnswer = new WeakMap()

export const otherSourcesOf = (story, answer, feedsById) => {
  const asked = [story.title, story.published_at, sourceId(story)].join("\n")
  const known = passedByAnswer.get(answer)
  if (known?.asked === asked && known.feedsById === feedsById) {
    return known.copies
  }
  const copies = sameStoriesOf({
    answer,
    entry: story,
    entryFeed: feedsById.get(sourceId(story)) ?? story.feed,
    feedOf: (other) => feedsById.get(sourceId(other)), // a source that is gone takes its copies with it
  })
  passedByAnswer.set(answer, { asked, copies, feedsById })
  return copies
}

const isSameList = (a, b) => a?.length === b.length && b.every((item, index) => item === a[index])

/** @type {Map<number, any[]>} */
let lastCopies = new Map()

/**
 * The other versions of each story on screen: those the list hides under its card, as whole entries, then those the
 * index knows in other sources, which have only `id`, `feed_id`, `published_at` and `title` when they are not loaded.
 * Home has its own coverage line. Triage sees the representatives of the first projection: the copies of each member
 * go forward even when that member is itself hidden by triage. A story keeps its array while nothing in it changes,
 * so that an answer draws again only the cards it is about.
 */
export const storyCopiesState = computed(
  [
    visibleEntriesState,
    duplicateProjectionState,
    feedTriageProjectionState,
    loadedEntriesState,
    sameStoryState,
    catalogFeedsByIdState,
    isHomeState,
  ],
  (shown, { copies }, { membersByRep }, loaded, answers, feedsById, isHome) => {
    const result = new Map()
    const byId = new Map(isHome ? [] : loaded.map((entry) => [entry.id, entry]))
    for (const story of isHome ? [] : shown) {
      const members = membersByRep.get(Number(story.id))
      const answer = answers.get(story.id)
      if (!members && !answer && !copies.has(story.id)) {
        continue
      }
      const versions = new Map()
      for (const member of [story, ...(members ?? []).map((id) => byId.get(id))]) {
        for (const version of member ? [member, ...(copies.get(member.id) ?? [])] : []) {
          versions.set(version.id, version)
        }
      }
      for (const other of answer ? otherSourcesOf(story, answer, feedsById) : []) {
        if (!versions.has(other.id)) {
          versions.set(other.id, byId.get(other.id) ?? other)
        }
      }
      versions.delete(story.id)
      if (versions.size > 0) {
        const list = [...versions.values()]
        const last = lastCopies.get(story.id)
        result.set(story.id, isSameList(last, list) ? last : list)
      }
    }
    lastCopies = result
    return result
  },
)

// The card whose sheet a copy was opened from: two cards of one source may both list it.
const tappedCopyState = atom({ cardId: null, copyId: null })
export const setTappedCopy = (copyId, cardId) => tappedCopyState.set({ cardId, copyId })

/**
 * The card where a story stands in the list: its own, or the card that lists it among its copies. A copy opened from
 * the sheet has no card, and the list, its focus and the reader's previous and next go on from there.
 */
export const cardIdOf = (
  id,
  shown = visibleEntriesState.get(),
  storyCopies = storyCopiesState.get(),
) => {
  if (id === null || shown.some((entry) => entry.id === id)) {
    return id
  }
  const cards = [...storyCopies.keys()].filter((cardId) =>
    storyCopies.get(cardId).some((copy) => copy.id === id),
  )
  const tapped = tappedCopyState.get()
  return tapped.copyId === id && cards.includes(tapped.cardId) ? tapped.cardId : (cards[0] ?? id)
}

/** A story and its copies as the sheet lists them: for a copy opened from there, the card and the other ones. */
export const versionsOnScreen = (id) => {
  const shown = visibleEntriesState.get()
  const storyCopies = storyCopiesState.get()
  const cardId = cardIdOf(id, shown, storyCopies)
  const card = shown.find((entry) => entry.id === cardId)
  const versions = card ? [card, ...(storyCopies.get(cardId) ?? [])] : []
  return {
    copies: versions.filter((version) => version.id !== id),
    source: versions.find((version) => version.id === id)?.feed_id,
  }
}

export const openCardIdState = computed(
  [activeContentIdState, visibleEntriesState, storyCopiesState],
  cardIdOf,
)

export const createCardOpenState = (entryId) =>
  computed(openCardIdState, (openCardId) => openCardId === entryId)

export const groupStoryCopies = (story, copies) => {
  const bySource = new Map()
  for (const copy of copies.toSorted(
    (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at),
  )) {
    const id = sourceId(copy)
    if (!bySource.has(id)) {
      bySource.set(id, [])
    }
    bySource.get(id).push(copy)
  }
  const versions = bySource.get(sourceId(story)) ?? []
  bySource.delete(sourceId(story))
  return { sources: [...bySource.values()], versions }
}

export const storyCopiesLabel = (t, count, name) =>
  count === 1 && name && [...name].length <= 18
    ? t("article_card.also_in", { name })
    : t("article_card.also_in_sources", { smart_count: count })

const normalizeHeadline = (title) =>
  (title ?? "").toLowerCase().replaceAll(/\p{P}/gu, "").trim().replaceAll(/\s+/gu, " ")
export const differentHeadline = (a, b) => normalizeHeadline(a) !== normalizeHeadline(b)
