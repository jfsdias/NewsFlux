// The groups of the Home panorama band (NF-0906): the reader marks folders in Settings as local,
// national or world, and a story goes to the group most of its outlets are in. The app cannot tell
// a local outlet from a national one by itself, and it never guesses. Pure, no I/O.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { outletOf } from "./story-outlets.js"
/* eslint-enable import/extensions */

// From near to far: the order on Home, and the order that settles a tie.
export const PANORAMA_SCOPES = Object.freeze(["local", "national", "world"])

const isScope = (value) => PANORAMA_SCOPES.includes(value)
const isFolderId = (key) => /^[1-9]\d*$/u.test(key)

/**
 * The `panoramaScopes` setting: `{ [folder id]: scope }`. Unknown keys and scopes are dropped, and
 * a valid value is returned as it is, so its identity changes only with the choice.
 */
export const sanitizePanoramaScopes = (value, fallback = {}) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return fallback
  }
  const entries = Object.entries(value)
  const valid = entries.filter(([key, scope]) => isFolderId(key) && isScope(scope))
  return valid.length === entries.length ? value : Object.fromEntries(valid)
}

/** The setting with one folder marked, or unmarked with a null scope. */
export const withFolderScope = (scopes, folderId, scope) => {
  const { [String(folderId)]: _previous, ...rest } = scopes
  return isScope(scope) ? { ...rest, [String(folderId)]: scope } : rest
}

/**
 * Feed id -> scope for the feeds of marked folders. Null when no feed has one (nothing marked, or
 * only folders that are gone or hidden): the band is then a single list.
 */
export const panoramaScopeByFeed = (feedsById, scopes) => {
  const scopeByFeed = new Map()
  for (const [id, feed] of feedsById) {
    const scope = scopes[String(feed?.category?.id)]
    if (isScope(scope)) {
      scopeByFeed.set(String(id), scope)
    }
  }
  return scopeByFeed.size > 0 ? scopeByFeed : null
}

/**
 * The group of a story, from its members as `{ siteUrl, feedId }`: the scope with the most distinct
 * outlets, a tie going to the nearer one. Outlets of unmarked folders do not count; null when every
 * outlet is one of them.
 */
export const storyScope = (members, scopeByFeed) => {
  const outletsByScope = new Map(PANORAMA_SCOPES.map((scope) => [scope, new Set()]))
  for (const member of members) {
    outletsByScope.get(scopeByFeed.get(String(member.feedId)))?.add(outletOf(member))
  }
  /** @type {string | null} */
  let best = null
  let most = 0
  for (const [scope, { size }] of outletsByScope) {
    if (size > most) {
      best = scope
      most = size
    }
  }
  return best
}
