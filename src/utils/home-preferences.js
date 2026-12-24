// What the reader asked for in Home tools: more (1) or less (-1) from a source or a category in
// Essentials. Only ids and that number are kept, per account, on this device
// (docs/HOME_PREFERENCES_STORAGE.md). Pure: the store is src/store/homePreferencesState.js.

/**
 * @typedef {"sources" | "categories"} HomePreferenceKind
 * @typedef {Record<string, 1 | -1>} HomePreferenceValues
 * @typedef {{ sources: HomePreferenceValues, categories: HomePreferenceValues }} HomePreferences
 * @typedef {{ version: 1, accounts: { key: string, preferences: HomePreferences }[] }} HomePreferenceStorage
 */

/** @type {HomePreferenceKind[]} */
const KINDS = ["sources", "categories"]

/** @type {HomePreferences} */
export const EMPTY_HOME_PREFERENCES = Object.freeze({
  sources: Object.freeze({}),
  categories: Object.freeze({}),
})

const VALID_ID = /^[1-9]\d{0,15}$/u

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

/**
 * @param {unknown} value
 * @returns {HomePreferenceValues}
 */
const sanitizeValues = (value) => {
  /** @type {HomePreferenceValues} */
  const values = {}
  for (const [id, wanted] of Object.entries(isRecord(value) ? value : {})) {
    if (VALID_ID.test(id) && (wanted === 1 || wanted === -1)) {
      values[id] = wanted
    }
  }
  return values
}

/**
 * @param {unknown} value
 * @returns {HomePreferences}
 */
const sanitizePreferences = (value) => ({
  sources: sanitizeValues(isRecord(value) ? value.sources : null),
  categories: sanitizeValues(isRecord(value) ? value.categories : null),
})

/** @param {HomePreferences} preferences */
export const hasHomePreferences = (preferences) =>
  KINDS.some((kind) => Object.keys(preferences[kind]).length > 0)

/**
 * Anything unreadable is dropped, and so is an account with nothing left to keep.
 *
 * @param {unknown} value
 * @returns {HomePreferenceStorage}
 */
export const sanitizeHomePreferenceStorage = (value) => {
  /** @type {HomePreferenceStorage["accounts"]} */
  const accounts = []
  if (isRecord(value) && value.version === 1 && Array.isArray(value.accounts)) {
    const seen = new Set()
    for (const account of value.accounts) {
      const key = account?.key
      if (typeof key !== "string" || !key || seen.has(key)) {
        continue
      }
      const preferences = sanitizePreferences(account.preferences)
      if (hasHomePreferences(preferences)) {
        seen.add(key)
        accounts.push({ key, preferences })
      }
    }
  }
  return { version: 1, accounts }
}

/**
 * @param {HomePreferenceStorage} storage
 * @param {string} key
 */
export const getHomePreferences = (storage, key) =>
  storage.accounts.find((account) => account.key === key)?.preferences ?? EMPTY_HOME_PREFERENCES

/**
 * @param {HomePreferenceStorage} storage
 * @param {string} key
 * @param {HomePreferences} preferences
 */
export const setHomePreferences = (storage, key, preferences) =>
  sanitizeHomePreferenceStorage({
    version: 1,
    accounts: [...storage.accounts.filter((account) => account.key !== key), { key, preferences }],
  })

/**
 * `value` 0 takes the choice away.
 *
 * @param {HomePreferences} preferences
 * @param {HomePreferenceKind} kind
 * @param {string} id
 * @param {1 | 0 | -1} value
 * @returns {HomePreferences}
 */
export const withHomePreference = (preferences, kind, id, value) => {
  const { [id]: _previous, ...others } = preferences[kind]
  return { ...preferences, [kind]: value === 0 ? others : { ...others, [id]: value } }
}

/**
 * The saved choices as rows, sources first, in the order the catalog gives them. A source or
 * category that no longer exists has no name and no effect, so it has no row.
 *
 * @param {HomePreferences} preferences
 * @param {Record<HomePreferenceKind, { id: number | string, title: string }[]>} catalog
 */
export const listHomePreferences = (preferences, catalog) =>
  KINDS.flatMap((kind) =>
    catalog[kind]
      .filter(({ id }) => preferences[kind][String(id)] !== undefined)
      .map(({ id, title }) => ({
        kind,
        id: String(id),
        name: title,
        value: preferences[kind][String(id)],
      })),
  )
