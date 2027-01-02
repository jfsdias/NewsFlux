import { persistentAtom } from "@nanostores/persistent"
import { atom } from "nanostores"

import { getSmartViews, sanitizeSmartViewStorage, setSmartViews } from "@/utils/smart-views"

/**
 * A saved Smart View, as `sanitizeSmartView` in utils/smart-views.js returns it.
 *
 * @typedef {Object} SmartView
 * @property {string} id
 * @property {string} name
 * @property {string} query
 * @property {string} source
 * @property {number | null} sourceId
 * @property {string} showStatus
 * @property {string} orderBy
 * @property {string} orderDirection
 * @property {string | null} filterDate
 */

/**
 * A Smart View session: the open request waiting for its route (`pendingSmartViewState`) or the
 * view the list is applying (`activeSmartViewState`, which also carries the user's own status/sort
 * captured as `baseline` before the view opened).
 *
 * @typedef {Object} SmartViewSession
 * @property {string} key
 * @property {SmartView} view
 * @property {number} sessionRevision
 * @property {Record<string, any>} [baseline]
 * @property {string} [targetPath]
 * @property {string} [originPath]
 */

const empty = { version: 1, accounts: [] }
export const smartViewsState = persistentAtom("smart-views-v1", empty, {
  encode: (value) => JSON.stringify(sanitizeSmartViewStorage(value)),
  decode: (value) => {
    try {
      return sanitizeSmartViewStorage(JSON.parse(value))
    } catch {
      return empty
    }
  },
})
export const pendingSmartViewState = atom(/** @type {SmartViewSession | null} */ (null))
// Session-only (never persisted): the Smart View currently applied to the list and the
// user's own status/sort preferences captured before it opened.
export const activeSmartViewState = atom(/** @type {SmartViewSession | null} */ (null))
export const updateSmartViews = (key, update) => {
  const current = smartViewsState.get()
  smartViewsState.set(setSmartViews(current, key, update(getSmartViews(current, key))))
}
