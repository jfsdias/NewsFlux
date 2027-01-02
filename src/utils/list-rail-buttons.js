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

// Default: the two used most; the other five are in the rail's More, by name.
export const DEFAULT_LIST_RAIL_BUTTONS = Object.freeze([
  LIST_RAIL_BUTTONS.SEARCH,
  LIST_RAIL_BUTTONS.MARK_ALL,
])

const LIST_RAIL_BUTTON_SET = /** @type {Set<string>} */ (new Set(LIST_RAIL_BUTTON_ORDER))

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
 * Sanitizes the stored `listTools` setting: unknown keys and duplicates are dropped; a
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

/**
 * The choice kept under the old key, `listRailButtons`. All seven was its default, stored in many
 * devices without anyone having chosen it, so the full set gives the new default; a smaller set was
 * chosen by hand and stays.
 *
 * @param {unknown} value
 * @returns {string[] | undefined} Nothing where the old key is not there.
 */
export const migrateListRailButtons = (value) => {
  if (!Array.isArray(value)) {
    return
  }
  const keys = pickValidButtonKeys(value)
  return keys.length === LIST_RAIL_BUTTON_ORDER.length ? [...DEFAULT_LIST_RAIL_BUTTONS] : keys
}

/**
 * What the rail of this list draws and what its More holds. A button that does not apply to the
 * list today is in neither. Beside an open story on an open book (`docked`) the rail is not drawn:
 * everything but Mark all, which stands in the bar, is in More.
 *
 * @param {unknown} buttons The owner's choice.
 * @param {{ source: string, date: boolean, select: boolean, docked?: boolean }} list
 * @returns {{ visible: string[], menu: string[] }}
 */
export const resolveListRailTools = (buttons, { source, date, select, docked = false }) => {
  const isHistory = source === "history"
  const applies = { date, select, older: !isHistory, "mark-all": !isHistory }
  const applicable = LIST_RAIL_BUTTON_ORDER.filter((key) => applies[key] ?? true)
  const chosen = new Set(resolveListRailVisibleButtons(buttons))
  return {
    visible: docked ? [] : applicable.filter((key) => chosen.has(key)),
    menu: applicable.filter((key) => (docked ? key !== "mark-all" : !chosen.has(key))),
  }
}
