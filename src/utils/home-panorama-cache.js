// The device copy of the panorama band's headline rows (NF-0906): the last 24 hours of entries
// without their text, so the band can be rebuilt offline and a later load asks only for what is
// new. One key per account; `clearSession` removes it, so headlines never reach the next account.
// The rows are the `panoramaRow` shape of home-panorama.js, nothing more.

export const PANORAMA_CACHE_KEY = "nf-home-panorama-v1"

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null // disabled storage
  }
}

// A stored row must be a usable panorama row: an id, a string title, a valid date, a read state.
const isStoredRow = (row) =>
  row != null &&
  typeof row === "object" &&
  row.id != null &&
  typeof row.title === "string" &&
  Number.isFinite(Date.parse(row.published_at)) &&
  (row.status === "read" || row.status === "unread")

const isCacheValue = (value) =>
  value != null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  typeof value.account === "string" &&
  value.account !== "" &&
  (value.maxId === null || Number.isFinite(value.maxId)) &&
  Array.isArray(value.rows)

/**
 * The cached `{ account, maxId, rows }` for `account` (with `cutAt`, when a day was too full to keep
 * whole), or null for another account, a broken
 * value or no storage. Invalid rows are dropped; anything else broken discards the whole value.
 */
export const readPanoramaCache = (account, storage = defaultStorage()) => {
  if (!storage || typeof account !== "string" || account === "") {
    return null
  }
  let raw = /** @type {string | null} */ (null)
  try {
    raw = storage.getItem(PANORAMA_CACHE_KEY)
  } catch {
    return null
  }
  if (raw == null) {
    return null
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isCacheValue(value) || value.account !== account) {
    return null
  }
  const rows = value.rows.filter((row) => isStoredRow(row))
  return rows.length === value.rows.length ? value : { ...value, rows }
}

/**
 * Writes the cache. Quota errors and disabled storage are swallowed and the key is removed, so a
 * full device never keeps a stale copy that a later load would trust.
 */
export const writePanoramaCache = (value, storage = defaultStorage()) => {
  if (!storage || !isCacheValue(value)) {
    return
  }
  try {
    storage.setItem(PANORAMA_CACHE_KEY, JSON.stringify(value))
  } catch {
    clearPanoramaCache(storage)
  }
}

/** Removes the cache (sign-out, or the setting turned off). */
export const clearPanoramaCache = (storage = defaultStorage()) => {
  if (!storage) {
    return
  }
  try {
    storage.removeItem(PANORAMA_CACHE_KEY)
  } catch {
    // disabled storage: nothing was kept anyway
  }
}
