import { computed } from "nanostores"

import { activeContentIdState, contentState, duplicateProjectionState } from "./contentState"
import { feedTriageProjectionState, visibleEntriesState } from "./feedTriageState"

import { selectStore } from "@/utils/nanostores"

const isHomeState = selectStore(contentState, ({ infoFrom }) => infoFrom === "home")

// Home has its own coverage line and its own order. Triage sees the representatives of the first projection. Carry the copies of each
// member forward, even when that member is itself hidden by triage.
export const storyCopiesState = computed(
  [duplicateProjectionState, feedTriageProjectionState, isHomeState],
  ({ entries, copies }, { entries: visible, membersByRep }, isHome) => {
    const result = new Map()
    if (isHome) {
      return result
    }
    const byId = new Map(entries.map((entry) => [Number(entry.id), entry]))
    for (const story of visible) {
      const members = membersByRep.get(Number(story.id))
      if (!members && !copies.has(story.id)) {
        continue
      }
      const hidden = new Map()
      for (const member of [story, ...(members ?? []).map((id) => byId.get(id))]) {
        if (!member) {
          continue
        }
        hidden.set(member.id, member)
        for (const copy of copies.get(member.id) ?? []) {
          hidden.set(copy.id, copy)
        }
      }
      hidden.delete(story.id)
      if (hidden.size > 0) {
        result.set(story.id, [...hidden.values()])
      }
    }
    return result
  },
)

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
  for (const [cardId, copies] of storyCopies) {
    if (copies.some((copy) => copy.id === id)) {
      return cardId
    }
  }
  return id
}

export const openCardIdState = computed(
  [activeContentIdState, visibleEntriesState, storyCopiesState],
  cardIdOf,
)

export const createCardOpenState = (entryId) =>
  computed(openCardIdState, (openCardId) => openCardId === entryId)

const sourceId = (entry) => String(entry.feed_id ?? "")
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
