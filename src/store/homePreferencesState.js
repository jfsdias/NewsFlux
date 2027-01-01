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

// Kept on the device, like Smart Views and mutes, and shared only when the reader turns that on
// (docs/CHOICES_SYNC.md); never written to Miniflux. Kept per account, because a source or category
// id means something else in another one.
const STORE = "home-preferences-v1"
/** @param {import("@/utils/home-preferences").HomePreferenceStorage} value */
const encode = (value) => JSON.stringify(sanitizeHomePreferenceStorage(value))
const homePreferencesState = persistentAtom(STORE, empty, {
  encode,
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
  const next = setHomePreferences(homePreferencesState.get(), key, preferences)
  try {
    // Written here first: a write refused inside the store is tried again when it next mounts, and
    // would throw there.
    localStorage.setItem(STORE, encode(next))
    homePreferencesState.set(next)
    return true
  } catch {
    return false
  }
}
