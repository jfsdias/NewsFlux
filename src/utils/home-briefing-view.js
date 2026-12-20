/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { buildDeterministicBriefing } from "./home-deterministic-briefing.js"
/* eslint-enable import/extensions */

/**
 * The wiring between the Home Essentials view model (useHomeEssentialsModel) and the pure
 * deterministic briefing projection (home-deterministic-briefing.js): the same resolvers Home
 * itself uses for source and category labels, and the snapshot's `now` as the briefing clock, so
 * the sheet is stable until the Home snapshot refreshes. Pure: no store, no fetch, no clock.
 */

// The category label as Home names it (the entry's own feed category title), null when absent.
export const resolveBriefingCategoryLabel = (entry) => {
  const title = entry?.feed?.category?.title
  return typeof title === "string" && title.trim() !== "" ? title.trim() : null
}

// Projects the Essentials items (buildEssentialItems output) into the briefing model the sheet
// shows. `resolveSourceName` is Home's source-name resolver (useHomeSourceNames), so the sheet
// names sources exactly like the Essentials list does.
export const buildHomeBriefingView = (items, { now, resolveSourceName }) =>
  buildDeterministicBriefing(items, {
    now,
    resolveSource: (entry) => resolveSourceName(entry),
    resolveCategory: resolveBriefingCategoryLabel,
  })

// Every entry behind the items (each story's entry and its coverage members), by id, so the
// sheet's "Read" actions can open the same entries Essentials links to.
export const indexEntriesById = (items) => {
  const byId = new Map()
  for (const item of items ?? []) {
    if (item?.entry?.id != null) {
      byId.set(String(item.entry.id), item.entry)
    }
    for (const other of item?.others ?? []) {
      if (other?.id != null) {
        byId.set(String(other.id), other)
      }
    }
  }
  return byId
}
