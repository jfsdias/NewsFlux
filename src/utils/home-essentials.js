// View model for the Home "Essentials" section. Pure, no I/O: it only reshapes what
// `buildBriefing` and `groupHomeStories` already computed, so nothing here ranks or scores.

const sourceKey = (entry) => String(entry?.feed_id ?? entry?.feed?.id ?? "")

// Each item is one headline plus every other article of the same story (other sources and copies
// from its own source alike, in the order the story group lists them, each once) and why they were
// grouped (`reason`, "duplicate" or "headline"; null for a lone article). Home hides those
// articles elsewhere, so this list is how they stay reachable.
export const buildEssentialItems = (briefingEntries, storyGroups) => {
  const groupByEntryId = new Map()
  for (const group of storyGroups) {
    for (const entry of group.entries) {
      groupByEntryId.set(entry.id, group)
    }
  }
  return briefingEntries.map((entry, index) => {
    const seen = new Set([entry.id])
    const others = []
    for (const member of groupByEntryId.get(entry.id)?.entries ?? []) {
      if (!seen.has(member.id)) {
        seen.add(member.id)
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

export const formatHomeDate = (date = new Date(), language) => {
  const options = /** @type {Intl.DateTimeFormatOptions} */ ({
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  if (language === "pt-BR") {
    return new Intl.DateTimeFormat("pt-BR", options).format(date)
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", options)
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.weekday}, ${parts.day} ${parts.month}`
}
