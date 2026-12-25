// On-tap AI briefing of the Home Essentials. Pure and node-testable.
// The Essentials themselves stay deterministic and AI-free; this only decides which of them a
// briefing may cite and caches a finished briefing per Essentials snapshot, in memory only: a
// reload, sign-out or a new snapshot starts empty. Nothing is written to storage.
import { MAX_BRIEFING_ENTRIES, MIN_BRIEFING_ENTRIES } from "./ai-task-contract.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.
import { MODEL_SETTING_KEYS } from "./article-intelligence-profile.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const MAX_CACHED = 10
const cache = new Map()

// The first (at most eight) Essentials, in their shown order; fewer than two make no briefing.
export const selectBriefingEntries = (items) => {
  const entries = []
  const seen = new Set()
  for (const item of items ?? []) {
    const id = Number(item?.entry?.id)
    if (Number.isSafeInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id)
      entries.push(item.entry)
    }
    if (entries.length === MAX_BRIEFING_ENTRIES) {
      break
    }
  }
  return entries.length >= MIN_BRIEFING_ENTRIES ? entries : []
}

// One snapshot = the same signed-in session, the same stories in the same order with the same
// Miniflux versions, and the same model and language choice.
export const briefingSnapshotKey = ({ authSessionKey, sessionRevision, entries, settings }) => {
  if (!authSessionKey || !Number.isSafeInteger(sessionRevision) || entries.length === 0) {
    return null
  }
  return JSON.stringify([
    authSessionKey,
    sessionRevision,
    entries.map((entry) => [Number(entry.id), entry.hash ?? ""]),
    MODEL_SETTING_KEYS.map((name) => settings?.[name] ?? null),
    settings?.aiSummaryLanguage ?? null,
  ])
}

export const peekCachedBriefing = (key) => (key ? (cache.get(key) ?? null) : null)

export const storeCachedBriefing = (key, value) => {
  if (!key || value?.briefing?.status !== "partial") {
    return
  }
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > MAX_CACHED) {
    cache.delete(cache.keys().next().value)
  }
}

export const clearBriefingCache = () => cache.clear()

// Each bullet with the Essentials it cites, in Essentials order (numbered like the list).
export const resolveBriefingCitations = (bullets, items) => {
  const byId = new Map()
  for (const item of items ?? []) {
    byId.set(Number(item.entry.id), item)
  }
  return (bullets ?? []).map((bullet, index) => ({
    key: `bullet-${index}`,
    text: bullet.text,
    citations: bullet.entry_ids
      .map((id) => byId.get(id))
      .filter(Boolean)
      .toSorted((left, right) => left.number - right.number),
  }))
}
