// Which round buttons stay in the list's control rail on wide windows (docs/design/list-views.md).
// The owner picks in Settings > Appearance > List buttons; the others move to the rail's More
// button. Pure helpers, in the manner of compact-navigation.js.

export const LIST_RAIL_BUTTONS = Object.freeze({
  SEARCH: "search",
  DATE: "date",
  SORT: "sort",
  SELECT: "select",
  OLDER: "older",
  REFRESH: "refresh",
  MARK_ALL: "mark-all",
})

// The rail's canonical order, independent of the order the owner picked the buttons in.
export const LIST_RAIL_BUTTON_ORDER = Object.freeze([
  LIST_RAIL_BUTTONS.SEARCH,
  LIST_RAIL_BUTTONS.DATE,
  LIST_RAIL_BUTTONS.SORT,
  LIST_RAIL_BUTTONS.SELECT,
  LIST_RAIL_BUTTONS.OLDER,
  LIST_RAIL_BUTTONS.REFRESH,
  LIST_RAIL_BUTTONS.MARK_ALL,
])

// Default: all seven, so nothing changes until the owner chooses.
export const DEFAULT_LIST_RAIL_BUTTONS = Object.freeze([...LIST_RAIL_BUTTON_ORDER])

const LIST_RAIL_BUTTON_SET = new Set(LIST_RAIL_BUTTON_ORDER)

const pickValidButtonKeys = (value) => {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set()
  const keys = []
  for (const entry of value) {
    if (typeof entry === "string" && LIST_RAIL_BUTTON_SET.has(entry) && !seen.has(entry)) {
      seen.add(entry)
      keys.push(entry)
    }
  }
  return keys
}

/**
 * Sanitizes the stored `listRailButtons` setting: unknown keys and duplicates are dropped; a
 * non-array gives the default. An EMPTY array is valid (every button moves to More). The returned
 * array keeps the stored pick order; the rail renders in canonical order anyway.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export const sanitizeListRailButtons = (value) => {
  if (!Array.isArray(value)) {
    return [...DEFAULT_LIST_RAIL_BUTTONS]
  }
  return pickValidButtonKeys(value)
}

/**
 * The buttons the rail renders, always in canonical order (search, date, sort, select, older,
 * refresh, mark all) regardless of pick order.
 *
 * @param {unknown} buttons
 * @returns {string[]}
 */
export const resolveListRailVisibleButtons = (buttons) => {
  const picked = new Set(sanitizeListRailButtons(buttons))
  return LIST_RAIL_BUTTON_ORDER.filter((key) => picked.has(key))
}

/**
 * Toggles one button in the picked set. Returns the next array, or null for an unknown key. There
 * is no minimum: an empty pick is valid, the rail then shows only More.
 *
 * @param {string[]} selected
 * @param {string} key
 * @returns {string[] | null}
 */
export const toggleListRailButton = (selected, key) => {
  if (!LIST_RAIL_BUTTON_SET.has(key)) {
    return null
  }
  const current = sanitizeListRailButtons(selected)
  if (current.includes(key)) {
    return current.filter((candidate) => candidate !== key)
  }
  return [...current, key]
}
