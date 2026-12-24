import { persistentAtom } from "@nanostores/persistent"
import { computed } from "nanostores"

import { homeIdentityState } from "@/store/homePageState"
import { getHomeIdentityKey } from "@/utils/home-page"
import {
  getHomePreferences,
  sanitizeHomePreferenceStorage,
  setHomePreferences,
} from "@/utils/home-preferences"

/** @type {import("@/utils/home-preferences").HomePreferenceStorage} */
const empty = { version: 1, accounts: [] }

// Device-local, like Smart Views and mutes: never synchronized and never written to Miniflux. Kept
// per account, because a source or category id means something else in another one.
const homePreferencesState = persistentAtom("home-preferences-v1", empty, {
  encode: (value) => JSON.stringify(sanitizeHomePreferenceStorage(value)),
  decode: (value) => {
    try {
      return sanitizeHomePreferenceStorage(JSON.parse(value))
    } catch {
      return empty
    }
  },
})

export const currentHomePreferencesState = computed(
  [homePreferencesState, homeIdentityState],
  (storage, identity) => getHomePreferences(storage, getHomeIdentityKey(identity)),
)

/**
 * Keeps the choices of the signed-in account. False when they could not be kept: the account is not
 * known yet, or the browser refused to write.
 *
 * @param {import("@/utils/home-preferences").HomePreferences} preferences
 */
export const saveCurrentHomePreferences = (preferences) => {
  const key = getHomeIdentityKey(homeIdentityState.get())
  if (!key) {
    return false
  }
  try {
    homePreferencesState.set(setHomePreferences(homePreferencesState.get(), key, preferences))
    return true
  } catch {
    return false
  }
}
