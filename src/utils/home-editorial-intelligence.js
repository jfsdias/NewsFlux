// Local, view-only calculations over the entries already loaded on Home.
export const getEditorialTitle = (entry, fallback) =>
  typeof entry?.title === "string" && entry.title.trim() ? entry.title : fallback
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
// The current Home data has no verified event identity. Leave coverage ungrouped until a
// separately evaluated source of same-event evidence is available.
export const groupHomeStories = () => []

export const projectFocus = (entries, feedId) =>
  feedId === "" ? entries : entries.filter((entry) => String(sourceId(entry)) === feedId)
const EMPTY_BRIEFING = Object.freeze({
  entries: Object.freeze([]),
  recentCount: 0,
  sourceCount: 0,
  unreadCount: 0,
})
export const buildBriefing = (
  entries,
  { now = Date.now(), preferences = {}, categoryPreferences = {} } = {},
) => {
  const recent = entries.filter((entry) => {
    const time = Date.parse(entry.published_at)
    return Number.isFinite(time) && time <= now && now - time <= 86_400_000
  })
  const sourceFrequency = new Map()
  for (const entry of recent) {
    const source = sourceId(entry)
    if (source != null) {
      sourceFrequency.set(String(source), (sourceFrequency.get(String(source)) ?? 0) + 1)
    }
  }
  const ranked = recent
    .map((entry, index) => ({
      entry,
      index,
      frequency: sourceFrequency.get(String(sourceId(entry))) ?? Number.POSITIVE_INFINITY,
      score:
        (preferences[String(sourceId(entry))] ?? 0) +
        (categoryPreferences[String(entry.feed?.category?.id)] ?? 0),
    }))
    .toSorted((a, b) => b.score - a.score || a.frequency - b.frequency || a.index - b.index)
  const chosen = []
  const usedSources = new Set()
  const usedCategories = new Set()
  const stories = groupHomeStories(recent)
  const storyById = new Map(
    stories.flatMap((group, index) => group.entries.map((entry) => [entry.id, index])),
  )
  const usedStories = new Set()
  for (const requireNewCategory of [true, false]) {
    for (const item of ranked) {
      const source = sourceId(item.entry)
      const category = item.entry.feed?.category?.id
      const story = storyById.get(item.entry.id)
      if (
        chosen.includes(item.entry) ||
        (source != null && usedSources.has(source)) ||
        (story != null && usedStories.has(story)) ||
        (requireNewCategory && category != null && usedCategories.has(category))
      ) {
        continue
      }
      chosen.push(item.entry)
      if (source != null) {
        usedSources.add(source)
      }
      if (category != null) {
        usedCategories.add(category)
      }
      if (story != null) {
        usedStories.add(story)
      }
      if (chosen.length === 5) {
        break
      }
    }
    if (chosen.length === 5) {
      break
    }
  }
  return {
    entries: chosen,
    recentCount: recent.length,
    sourceCount: new Set(entries.map((entry) => sourceId(entry)).filter((id) => id != null)).size,
    unreadCount: entries.filter((entry) => entry.status === "unread").length,
  }
}

// The briefing is only displayed while the editorial tools are enabled, so skip the work otherwise.
export const selectBriefing = (enabled, entries, options, build = buildBriefing) =>
  enabled ? build(entries, options) : EMPTY_BRIEFING
