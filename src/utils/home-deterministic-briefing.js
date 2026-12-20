// Read-only projection of the Home Essentials selection into a deterministic briefing model, for
// the "View briefing" sheet a later PR adds. Pure and node-testable: no store, no fetch, no clock
// and no text generation of any kind — it only reshapes what buildEssentialItems
// (home-essentials.js) already selected, keeping exactly that order. The optional AI briefing
// (EssentialsBriefing.jsx) is a separate feature and is never used or called here.

const DEFAULT_WINDOW_MS = 24 * 3_600_000
const DEFAULT_FUTURE_TOLERANCE_MS = 15 * 60_000
const SAFE_ORIGINAL_PROTOCOLS = new Set(["http:", "https:"])

// The entry's original article URL, but only when it is an absolute http(s) URL that parses:
// javascript:, data:, relative and empty values are rejected, and no URL is ever synthesized.
export const resolveBriefingOriginal = (entry) => {
  const url = entry?.url
  if (typeof url !== "string" || url.trim() === "") {
    return null
  }
  try {
    const parsed = new URL(url)
    return SAFE_ORIGINAL_PROTOCOLS.has(parsed.protocol) ? parsed.href : null
  } catch {
    return null
  }
}

// The same recency window the Essentials ranking uses (home-editorial-intelligence.js): the last
// `windowMs` up to `now`, edges included, plus a little future tolerance for feeds whose clock
// runs ahead. An unparseable date is never in the window.
const inWindow = (entry, windowStart, now, futureToleranceMs) => {
  const time = Date.parse(entry?.published_at)
  return Number.isFinite(time) && time >= windowStart && time <= now + futureToleranceMs
}

const isCountableLabel = (label) => label != null && label !== ""

// Projects one Essentials item (the output of buildEssentialItems) into a briefing story. The
// story itself always stays — Essentials already selected it — but its coverage members outside
// the window are dropped. `publishedAt` is the entry's `published_at` value, passed through
// unchanged; titles pass through unchanged too and are never truncated.
export const buildDeterministicBriefing = (
  items,
  {
    now,
    windowMs = DEFAULT_WINDOW_MS,
    futureToleranceMs = DEFAULT_FUTURE_TOLERANCE_MS,
    resolveSource,
    resolveCategory,
  },
) => {
  const windowStart = now - windowMs
  const sources = new Set()
  const categories = new Set()
  const stories = []
  for (const item of items ?? []) {
    const entry = item?.entry
    const sourceLabel = resolveSource(entry)
    const categoryLabel = resolveCategory(entry)
    if (isCountableLabel(sourceLabel)) {
      sources.add(sourceLabel)
    }
    if (isCountableLabel(categoryLabel)) {
      categories.add(categoryLabel)
    }
    const coverage = []
    for (const member of item?.others ?? []) {
      if (!inWindow(member, windowStart, now, futureToleranceMs)) {
        continue
      }
      const memberSourceLabel = resolveSource(member)
      const memberCategoryLabel = resolveCategory(member)
      if (isCountableLabel(memberSourceLabel)) {
        sources.add(memberSourceLabel)
      }
      if (isCountableLabel(memberCategoryLabel)) {
        categories.add(memberCategoryLabel)
      }
      coverage.push({
        entryId: member?.id,
        title: member?.title,
        sourceLabel: memberSourceLabel,
        publishedAt: member?.published_at,
        originalUrl: resolveBriefingOriginal(member),
      })
    }
    stories.push({
      entryId: entry?.id,
      title: entry?.title,
      sourceLabel,
      categoryLabel,
      publishedAt: entry?.published_at,
      originalUrl: resolveBriefingOriginal(entry),
      coverage,
    })
  }
  return {
    stories,
    sourceCount: sources.size,
    categoryCount: categories.size,
    windowStart,
    asOf: now,
  }
}
