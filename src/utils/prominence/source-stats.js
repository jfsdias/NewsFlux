import { plainText, wordCount } from "../feed-triage/normalize.js"
const key = "nf-prominence-stats-v1"
export const plainWordCount = (html) => wordCount(plainText(html))
const fields = ["seen", "words", "publishedAt", "scores"]
export function updateSourceStats(stats, entries) {
  const next = Object.fromEntries(fields.map((k) => [k, [...(stats?.[k] ?? [])]]))
  for (const entry of entries) {
    const id = String(entry.id)
    if (next.seen.includes(id)) continue
    next.seen.push(id)
    next.words.push(plainWordCount(entry.content))
    const time = Date.parse(entry.published_at)
    next.publishedAt.push(Number.isFinite(time) ? time : null)
    next.scores.push(Number.isFinite(entry.score) ? entry.score : null)
    for (const k of fields) if (next[k].length > 100) next[k].shift()
  }
  return next
}
const sorted = (a) => a.filter(Number.isFinite).sort((a, b) => a - b)
function median(values) {
  const a = sorted(values),
    n = a.length
  return n ? (a[Math.floor(n / 2)] + a[Math.floor((n - 1) / 2)]) / 2 : 0
}
export function wordStats({ words = [] } = {}) {
  const center = median(words)
  return {
    median: center,
    mad: median(words.map((x) => Math.abs(x - center))),
    samples: words.length,
  }
}
export function medianGapHours({ publishedAt = [] } = {}) {
  const times = sorted(publishedAt)
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .filter((x) => x > 0)
  return gaps.length < 3 ? null : median(gaps) / 3600000
}
export function percentile70({ scores = [] } = {}, excludeScore) {
  const a = sorted(scores)
  if (a.length < 10) return null
  const i = a.indexOf(excludeScore)
  if (i >= 0) a.splice(i, 1)
  return a[Math.ceil(a.length * 0.7) - 1]
}
export function loadSourceStats(storage) {
  try {
    return new Map(
      JSON.parse((storage ?? globalThis.localStorage).getItem(key) ?? "[]")
        .slice(-300)
        .filter(([, s]) => fields.every((k) => Array.isArray(s[k]))),
    )
  } catch {
    return new Map()
  }
}
export function saveSourceStats(map) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify([...map].slice(-300)))
  } catch {
    // Storage may be disabled or full.
  }
}
