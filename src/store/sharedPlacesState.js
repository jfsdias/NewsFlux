import { persistentAtom } from "@nanostores/persistent"

import { sanitizePlaces } from "@/utils/shared-places"

// The places that pass between devices (ADR 0006), of one account, and the list the server held when
// this device last heard of it. The record exists only while sharing is on.
export const SHARED_PLACES_KEY = "shared-places-v1"

/**
 * @typedef {import("@/utils/shared-places").SharedPlace} SharedPlace
 * @typedef {{ version: 1, account: string, places: SharedPlace[], agreed: SharedPlace[] }} PlacesRecord
 */

/** @returns {PlacesRecord | undefined} */
const sanitizeRecord = (value) =>
  value?.version === 1 && typeof value.account === "string"
    ? {
        version: 1,
        account: value.account,
        places: sanitizePlaces(value.places),
        agreed: sanitizePlaces(value.agreed),
      }
    : undefined

/** @type {PlacesRecord | undefined} */
const NOTHING_KEPT = undefined

export const sharedPlacesState = persistentAtom(SHARED_PLACES_KEY, NOTHING_KEPT, {
  encode: (value) => value && JSON.stringify(value),
  decode: (value) => {
    try {
      return sanitizeRecord(JSON.parse(value))
    } catch {
      return
    }
  },
})

/**
 * @param {string} account
 * @returns {PlacesRecord}
 */
const read = (account) => {
  const record = sharedPlacesState.get()
  return record?.account === account ? record : { version: 1, account, places: [], agreed: [] }
}

export const getSharedPlaces = (account) => read(account).places
export const getAgreedPlaces = (account) => read(account).agreed

export const setSharedPlaces = (account, places) =>
  sharedPlacesState.set({ ...read(account), places: sanitizePlaces(places) })

export const setAgreedPlaces = (account, agreed) =>
  sharedPlacesState.set({ ...read(account), agreed: sanitizePlaces(agreed) })

export const removeSharedPlaces = () => {
  // The store deletes the key itself, and not every storage takes the deleting of one not there.
  if (localStorage.getItem(SHARED_PLACES_KEY) !== null) {
    sharedPlacesState.set(undefined)
  }
}
