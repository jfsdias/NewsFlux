/* eslint-disable import/extensions -- Node ESM tests require file extensions. */
import { titleTokens } from "./title-match.js"
const key = "nf-prominence-read-v1"
function recent(storage) {
  const cutoff = Date.now() - 30 * 86_400_000
  const records = JSON.parse((storage ?? globalThis.localStorage).getItem(key) ?? "[]")
  return Array.isArray(records)
    ? records.filter((r) => typeof r?.title === "string" && r.at >= cutoff).slice(-300)
    : []
}
export function readRecordsForLearning(enabled, storage) {
  if (!enabled) {
    return []
  }
  try {
    return recent(storage)
  } catch {
    return []
  }
}
export function readTitlesForLearning(enabled, storage) {
  return readRecordsForLearning(enabled, storage).map((record) => record.title)
}
export function recordReadToEnd(title, enabled = true, storage) {
  if (!enabled || !title) {
    return
  }
  try {
    const target = storage ?? globalThis.localStorage
    target.setItem(key, JSON.stringify([...recent(target), { title, at: Date.now() }].slice(-300)))
  } catch {
    // Private browsing can disable storage.
  }
}
export function affinityScore(title, { readTitles = [], starredTitles = [] }) {
  const tokens = titleTokens(title)
  if (tokens.length === 0) {
    return 0
  }
  const counts = new Map()
  for (const item of [...readTitles, ...starredTitles]) {
    for (const token of titleTokens(item)) {
      counts.set(token, (counts.get(token) ?? 0) + 1)
    }
  }
  return tokens.filter((token) => counts.get(token) >= 2).length / tokens.length
}
