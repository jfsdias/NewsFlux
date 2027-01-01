/**
 * Whether the browser still holds something readable under a key. What the reader emptied leaves an
 * empty record behind; a missing or damaged one is not their doing.
 */
export const hasStoredRecord = (key) => {
  try {
    const raw = globalThis.localStorage.getItem(key)
    return raw !== null && typeof JSON.parse(raw) === "object"
  } catch {
    return false
  }
}
