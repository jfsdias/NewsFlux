/**
 * Whether the browser still holds something readable under a key. What the reader emptied leaves an
 * empty record behind; a missing or damaged one is not their doing.
 *
 * @param {string} key
 * @param {(record: any) => boolean} hasItsShape
 */
export const hasStoredRecord = (key, hasItsShape) => {
  try {
    const record = JSON.parse(globalThis.localStorage.getItem(key) ?? "null")
    return record !== null && typeof record === "object" && hasItsShape(record)
  } catch {
    return false
  }
}
