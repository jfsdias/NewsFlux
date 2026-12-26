// A setting kept per source: a map from the source's id to what the reader chose for it. "Automatic"
// is the absence of an entry. Pure helpers only: native Node ESM tests import this file.
const isSourceKey = (key) => /^[1-9]\d*$/.test(key)

/** A valid map keeps its identity, so selectors only notify when a choice actually changes. */
export const sanitizeSourceChoices = (value, isStoredChoice, fallback = {}) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return fallback
  }
  const entries = Object.entries(value)
  const valid = entries.filter(([key, choice]) => isSourceKey(key) && isStoredChoice(choice))
  return valid.length === entries.length ? value : Object.fromEntries(valid)
}

export const setSourceChoice = (choices, sourceId, choice, isStoredChoice) => {
  const { [sourceId]: _previous, ...rest } = choices ?? {}
  return isStoredChoice(choice) ? { ...rest, [sourceId]: choice } : rest
}
