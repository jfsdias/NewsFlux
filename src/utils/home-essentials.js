// View model for the Home "Essentials" section. Pure, no I/O: it only reshapes what
// `buildBriefing` and `groupHomeStories` already computed, so nothing here ranks or scores.

const sourceKey = (entry) => String(entry?.feed_id ?? entry?.feed?.id ?? "")

// Each item is one headline plus the other sources that cover the same story (distinct sources,
// never the headline's own source, in the order the story group lists them) and why they were
// grouped (`reason`, "duplicate" or "headline"; null for a lone article).
export const buildEssentialItems = (briefingEntries, storyGroups) => {
  const groupByEntryId = new Map()
  for (const group of storyGroups) {
    for (const entry of group.entries) {
      groupByEntryId.set(entry.id, group)
    }
  }
  return briefingEntries.map((entry, index) => {
    const seen = new Set([sourceKey(entry)])
    const others = []
    for (const member of groupByEntryId.get(entry.id)?.entries ?? []) {
      const key = sourceKey(member)
      if (member.id !== entry.id && !seen.has(key)) {
        seen.add(key)
        others.push(member)
      }
    }
    return {
      entry,
      number: index + 1,
      others,
      reason: others.length > 0 ? (groupByEntryId.get(entry.id)?.reason ?? null) : null,
    }
  })
}

// Essentials ranks an entry as read by the status it had when it first loaded on Home, so reading
// an Essential (or one being marked read on scroll) does not reorder the list under the reader.
// Returns `seen` itself when no entry is new, so it can be kept in React state without loops.
export const rememberFirstSeenStatus = (seen, entries) => {
  let next = seen
  for (const entry of entries) {
    if (entry?.id != null && !next.has(entry.id)) {
      if (next === seen) {
        next = new Map(seen)
      }
      next.set(entry.id, entry.status)
    }
  }
  return next
}

export const readAtFirstSight = (seen) =>
  new Set([...seen].filter(([, status]) => status === "read").map(([id]) => id))

export const countEssentialSources = (items) => {
  const sources = new Set()
  for (const { entry, others } of items) {
    sources.add(sourceKey(entry))
    for (const member of others) {
      sources.add(sourceKey(member))
    }
  }
  sources.delete("")
  return sources.size
}

export const formatHomeDate = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "long" })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.weekday}, ${parts.day} ${parts.month}`
}
