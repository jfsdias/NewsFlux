const sourceOf = (entry) => {
  const id = entry.feed_id ?? entry.feed?.id
  return id == null ? null : String(id)
}
const storyOf = (entry, groups) => groups.get(entry.id) ?? `entry:${entry.id}`

// Input is the visible, focused snapshot after window and headline filtering.
export const countEligibleSourceStories = (entries, groups = new Map()) => {
  const stories = new Map()
  for (const entry of entries) {
    const source = sourceOf(entry)
    if (source === null) {
      continue
    }
    if (!stories.has(source)) {
      stories.set(source, new Set())
    }
    stories.get(source).add(storyOf(entry, groups))
  }
  return new Map([...stories].map(([source, ids]) => [source, ids.size]))
}

export const buildSourceDiversityPolicy = (frequency, groups) => {
  return {
    frequency,
    groups,
    quiet: new Set([...frequency].filter(([, n]) => n <= 2).map(([id]) => id)),
  }
}

export const selectDiverseStories = (ranked, { frequency, groups, quiet }) => {
  const selected = [],
    reasons = new Map(),
    relaxedConstraints = []
  const used = new Set(),
    categories = new Set(),
    counts = new Map()
  // Preserve the two discovery passes, then try bounded repeats before filling gaps.
  for (const [newCategory, limit] of [
    [true, 1],
    [false, 1],
    [false, 2],
    [false, Infinity],
  ]) {
    for (const { entry } of ranked) {
      const story = storyOf(entry, groups)
      const source = sourceOf(entry)
      const category = entry.feed?.category?.id
      const count = counts.get(source) ?? 0
      if (
        used.has(story) ||
        count >= limit ||
        (newCategory && category != null && categories.has(category))
      ) {
        continue
      }
      if (count === 2 && relaxedConstraints.length === 0) {
        relaxedConstraints.push("source-cap")
      }
      if (source !== null) {
        if (!count && quiet.has(source) && frequency.get(source) === 1) {
          reasons.set(entry.id, "balance_one")
        } else if (!count && counts.size > 0) {
          reasons.set(entry.id, "balance_more")
        }
        counts.set(source, count + 1)
      }
      used.add(story)
      categories.add(category)
      selected.push(entry)
      if (selected.length === 5) {
        return { selected, reasons, relaxedConstraints }
      }
    }
  }
  return { selected, reasons, relaxedConstraints }
}
