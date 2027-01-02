// Coverage metadata for Home story groups, plus a session-only split projection. Pure, no I/O and
// no UI: it only reads what `groupHomeStories`/`projectStoryGroups` already produced (a group is
// `{ entries, reason }`, see storyGroupsOf in home-editorial-intelligence.js) and the evidence the
// matcher already decided, so nothing here ranks, scores or re-matches with new thresholds.
/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { duplicateKey } from "./duplicate-projection.js"
import { storyLink } from "./home-editorial-intelligence.js"
import { headlineSignature } from "./story-headline-match.js"
/* eslint-enable import/extensions */

// The feed an entry came from, read the way the rest of Home reads it.
const sourceIdOf = (entry) => entry?.feed_id ?? entry?.feed?.id

// Same fallback as useHomeSourceNames when no resolver is passed: the entry's own feed title.
const fallbackResolveSource = (entry) => ({
  feed: entry?.feed ?? {},
  name: entry?.feed?.title || String(sourceIdOf(entry) ?? ""),
})

// The matcher's view of one entry: the candidate shape `storyLink` reads. A story group does not
// record the duplicate option it was grouped under, so it defaults to the app's default
// removeDuplicates value ("url", settings-schema.js) and can be passed explicitly.
const candidateOf = (entry, duplicateOption) => ({
  duplicate: duplicateKey(entry, duplicateOption),
  source: sourceIdOf(entry) == null ? null : String(sourceIdOf(entry)),
  time: Date.parse(entry?.published_at),
  words: headlineSignature(typeof entry?.title === "string" ? entry.title : ""),
})

const isEvidence = (value) => value === "duplicate" || value === "headline"

// Upper bound on cross-link `storyLink` calls for one group. Matcher groups hold at most ten
// members (45 pairs), so every real matcher group is evaluated exactly; only a composition-merged
// flood with many members across several links can reach it (see pairEvidenceKinds).
export const HOME_COVERAGE_PAIR_BUDGET = 2000

// The evidence the matcher decided across the group's members (`storyLink`, reused as is): every
// relation, not just the representative's. Members are bucketed by duplicate key in one pass
// (members without a key are their own bucket). Two members of one bucket are copies (storyLink's
// first rule), so a bucket of two or more proves "duplicate" and its inner pairs are never
// visited. Headline evidence can only sit between different buckets, so only cross-bucket pairs
// are walked, stopping once both kinds are known. Cost is O(n) plus at most `budget` calls.
//
// When the budget runs out before a headline relation is found, the group still holds members
// from several links. Members with different links only share a Home group because the matcher
// linked them by headline (composition merges by entry id, matcher story or duplicate key, see
// createKeysOf in home-composition.js, and a matcher link between different keys is a headline), so with copies present the
// honest reading is "mixed"; without copies it stays "headline". `link` is injectable for tests.
export const pairEvidenceKinds = (
  candidates,
  { link = storyLink, budget = HOME_COVERAGE_PAIR_BUDGET } = {},
) => {
  const kinds = new Set()
  const bucketByKey = new Map()
  const buckets = []
  for (const candidate of candidates) {
    if (candidate.duplicate === null) {
      buckets.push([candidate])
      continue
    }
    const bucket = bucketByKey.get(candidate.duplicate)
    if (bucket) {
      bucket.push(candidate)
      kinds.add("duplicate")
    } else {
      const created = [candidate]
      bucketByKey.set(candidate.duplicate, created)
      buckets.push(created)
    }
  }
  let calls = 0
  for (let left = 0; left < buckets.length; left += 1) {
    for (let right = left + 1; right < buckets.length; right += 1) {
      for (const a of buckets[left]) {
        for (const b of buckets[right]) {
          if (kinds.size === 2) {
            return kinds
          }
          if (calls >= budget) {
            kinds.add("headline")
            return kinds
          }
          calls += 1
          const kind = link(a, b, true)
          if (isEvidence(kind)) {
            kinds.add(kind)
          }
        }
      }
    }
  }
  return kinds
}

// The reason a set of relations carries: "duplicate" (copies) when every relation is a duplicate,
// "headline" when every relation is headline-only, "mixed" when both kinds exist anywhere;
// `fallback` when no relation carries evidence.
const reasonOfKinds = (kinds, fallback = null) =>
  kinds.size === 0 ? fallback : kinds.size === 1 ? [...kinds][0] : "mixed"

/**
 * Honest coverage metadata for one Home story group: how many articles it holds, from how many
 * distinct feeds, the evidence each member carries and the ordered members. The representative
 * (the entry `representativeId` names) comes first, then the group's own order. Member evidence
 * is the matcher's decision against the representative (`storyLink`, reused as is); the
 * representative itself carries the reason the group already holds. The group's own evidence is
 * decided across ALL member pairs, so a duplicate relation between two non-representatives still
 * makes the group "mixed". Pure: the group is never mutated and titles pass through unchanged.
 *
 * @param {Object} group
 * @param {{ representativeId?: string | number | null, resolveSource?: Function,
 *   duplicateOption?: string }} [options]
 */
export const describeHomeCoverage = (
  group,
  { representativeId, resolveSource, duplicateOption = "url" } = {},
) => {
  const entries = Array.isArray(group?.entries) ? group.entries : []
  const resolve = resolveSource ?? fallbackResolveSource
  const carried = isEvidence(group?.reason) ? group.reason : null
  const repId = representativeId == null ? null : String(representativeId)
  const isRepresentative = (entry) => repId !== null && entry != null && String(entry.id) === repId
  // The representative first, then the existing order of the group; stable, entry id last.
  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .toSorted((left, right) => {
      const leftRep = isRepresentative(left.entry)
      const rightRep = isRepresentative(right.entry)
      if (leftRep !== rightRep) {
        return leftRep ? -1 : 1
      }
      if (left.index !== right.index) {
        return left.index - right.index
      }
      return String(left.entry?.id ?? "").localeCompare(String(right.entry?.id ?? ""))
    })
  const anchor = ordered.find(({ entry }) => isRepresentative(entry))?.entry ?? entries[0] ?? null
  const anchorCandidate = anchor == null ? null : candidateOf(anchor, duplicateOption)
  const candidates = ordered.map(({ entry }) => candidateOf(entry, duplicateOption))
  const members = ordered.map(({ entry }, memberIndex) => {
    let evidence = /** @type {string | null} */ (null)
    if (carried === "duplicate") {
      // storyGroupsOf reports "duplicate" only when every member is the same article under the
      // grouping's duplicate setting, so every member carries that evidence.
      evidence = "duplicate"
    } else if (anchor !== null && anchorCandidate !== null && entry !== anchor) {
      evidence = storyLink(anchorCandidate, candidates[memberIndex], true) ?? carried
    } else if (anchor !== null && anchorCandidate !== null && ordered.length > 1) {
      // The representative itself: the reason the group carries, else its link to the rest.
      const other = ordered.find(({ entry: candidate }) => candidate !== anchor)?.entry
      evidence =
        carried ??
        (other == null
          ? null
          : storyLink(anchorCandidate, candidateOf(other, duplicateOption), true))
    } else {
      evidence = carried
    }
    return {
      entryId: entry?.id,
      sourceId: sourceIdOf(entry),
      sourceLabel: resolve(entry)?.name ?? "",
      title: entry?.title,
      publishedAt: entry?.published_at,
      isRepresentative: isRepresentative(entry),
      evidence,
    }
  })
  // The group's evidence comes from every member pair, so a relation between two
  // non-representatives (e.g. a shared duplicate link) counts too; the members' own evidence is
  // kept as the fallback when no pair carries any (hand-built groups only).
  const kinds = new Set(
    members.map((member) => member.evidence).filter((value) => isEvidence(value)),
  )
  for (const kind of pairEvidenceKinds(candidates)) {
    kinds.add(kind)
  }
  const evidence = reasonOfKinds(kinds, carried)
  // Distinct feed IDs only; no publisher normalization. Same-source copies do not add a source.
  const sourceCount = new Set(
    members
      .map((member) => member.sourceId)
      .filter((id) => id != null && id !== "")
      .map(String),
  ).size
  return { articleCount: members.length, sourceCount, evidence, members }
}

/**
 * Session-only split projection over story groups. Every entry in `excludedEntryIds` leaves its
 * group and becomes its own single-entry group, placed right after the group it left; a group
 * left with one member becomes a single too. No entry is ever lost or duplicated and the input is
 * never mutated: an empty exclusion set returns the groups unchanged, which is the undo of a
 * split session. The split does not re-run the matcher, but a kept group's reason is recomputed
 * from the members that remain, across all their pairs (same `storyLink` signals, no new
 * thresholds): splitting one member out can change the group's provenance, e.g. a mixed group
 * leaves copies behind. Singles carry no reason.
 */
export const splitHomeCoverage = (groups, excludedEntryIds, { duplicateOption = "url" } = {}) => {
  const excluded = excludedEntryIds ?? new Set()
  const isExcluded = (entry) => {
    const id = entry?.id
    return excluded.has(id) || (id != null && excluded.has(String(id)))
  }
  const result = []
  for (const group of Array.isArray(groups) ? groups : []) {
    const entries = Array.isArray(group?.entries) ? group.entries : []
    const kept = []
    const removed = []
    for (const entry of entries) {
      if (isExcluded(entry)) {
        removed.push(entry)
      } else {
        kept.push(entry)
      }
    }
    if (removed.length === 0) {
      result.push(group)
      continue
    }
    if (kept.length >= 2) {
      const reason = reasonOfKinds(
        pairEvidenceKinds(kept.map((entry) => candidateOf(entry, duplicateOption))),
        group?.reason ?? null,
      )
      result.push({ ...group, entries: kept, reason })
    } else if (kept.length === 1) {
      result.push({ entries: [kept[0]], reason: null })
    }
    for (const entry of removed) {
      result.push({ entries: [entry], reason: null })
    }
  }
  return result
}
