// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { WINDOW_CLASSES } from "./window-class.js"

export const COMPACT_NAV_DESTINATIONS = Object.freeze({
  HOME: "home",
  ALL: "all",
  TODAY: "today",
  STARRED: "starred",
  HIGHLIGHTS: "highlights",
  SOURCES: "sources",
})

// The bar's canonical order, independent of the order the owner picked the destinations in.
export const COMPACT_NAV_DESTINATION_ORDER = Object.freeze([
  COMPACT_NAV_DESTINATIONS.HOME,
  COMPACT_NAV_DESTINATIONS.ALL,
  COMPACT_NAV_DESTINATIONS.TODAY,
  COMPACT_NAV_DESTINATIONS.STARRED,
  COMPACT_NAV_DESTINATIONS.HIGHLIGHTS,
  COMPACT_NAV_DESTINATIONS.SOURCES,
])

// DESIGN.md §6.1: the bottom bar shows at most 4 destinations, picked by the owner in Settings;
// the bar keeps at least 2 so navigation never collapses to a single tab.
export const COMPACT_NAV_MAX_DESTINATIONS = 4
export const COMPACT_NAV_MIN_DESTINATIONS = 2

export const DEFAULT_COMPACT_NAV_DESTINATIONS = Object.freeze([
  COMPACT_NAV_DESTINATIONS.HOME,
  COMPACT_NAV_DESTINATIONS.TODAY,
  COMPACT_NAV_DESTINATIONS.STARRED,
  COMPACT_NAV_DESTINATIONS.SOURCES,
])

const COMPACT_NAV_DESTINATION_SET = /** @type {Set<string>} */ (
  new Set(COMPACT_NAV_DESTINATION_ORDER)
)

const pickValidDestinationKeys = (value) => {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set()
  const keys = []
  for (const entry of value) {
    if (typeof entry === "string" && COMPACT_NAV_DESTINATION_SET.has(entry) && !seen.has(entry)) {
      seen.add(entry)
      keys.push(entry)
    }
  }
  return keys
}

/**
 * Sanitizes the stored `compactNavDestinations` setting: unknown keys and duplicates are
 * dropped; a result outside the 2..4 window (or a non-array) falls back to the default.
 * The returned array keeps the stored pick order; the bar renders in canonical order anyway.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export const sanitizeCompactNavDestinations = (value) => {
  const keys = pickValidDestinationKeys(value)
  if (keys.length >= COMPACT_NAV_MIN_DESTINATIONS && keys.length <= COMPACT_NAV_MAX_DESTINATIONS) {
    return keys
  }
  return [...DEFAULT_COMPACT_NAV_DESTINATIONS]
}

/**
 * The destinations the bottom bar renders, always in canonical order (Home, All, Today,
 * Saved, Highlights, Sources) regardless of pick order, capped at the §6.1 maximum of 4.
 *
 * @param {unknown} destinations
 * @returns {string[]}
 */
export const resolveCompactNavVisibleDestinations = (destinations) => {
  const picked = new Set(pickValidDestinationKeys(destinations))
  return COMPACT_NAV_DESTINATION_ORDER.filter((key) => picked.has(key)).slice(
    0,
    COMPACT_NAV_MAX_DESTINATIONS,
  )
}

/**
 * The destinations the bottom bar does NOT show, in canonical order. On compact widths these
 * are the rows the list title picker lists at its top (BAR-PICK reachability); "all" is
 * included here when hidden, and the picker skips it because its own "All folders" row covers
 * that route.
 *
 * @param {unknown} destinations
 * @returns {string[]}
 */
export const resolveCompactNavHiddenDestinations = (destinations) => {
  // Sanitize first so a corrupted raw value hides exactly what the (default) bar would not show.
  const visible = new Set(
    resolveCompactNavVisibleDestinations(sanitizeCompactNavDestinations(destinations)),
  )
  return COMPACT_NAV_DESTINATION_ORDER.filter((key) => !visible.has(key))
}

/**
 * Toggles one destination in the picked set. Returns the next array, or null when the toggle
 * is locked (unchecking would drop below the 2-destination minimum, checking would exceed the
 * 4-destination maximum) — the picker disables those rows instead.
 *
 * @param {string[]} selected
 * @param {string} key
 * @returns {string[] | null}
 */
export const toggleCompactNavDestination = (selected, key) => {
  if (!COMPACT_NAV_DESTINATION_SET.has(key)) {
    return null
  }
  const current = sanitizeCompactNavDestinations(selected)
  if (current.includes(key)) {
    if (current.length <= COMPACT_NAV_MIN_DESTINATIONS) {
      return null
    }
    return current.filter((candidate) => candidate !== key)
  }
  if (current.length >= COMPACT_NAV_MAX_DESTINATIONS) {
    return null
  }
  return [...current, key]
}

/**
 * Resolves which compact bottom navigation item is active based on the current URL pathname.
 *
 * @param {string} pathname
 * @returns {string | null}
 */
export const resolveCompactNavActiveKey = (pathname) => {
  if (!pathname || typeof pathname !== "string") {
    return null
  }
  const cleanPath = pathname.split(/[?#]/, 1)[0]
  if (cleanPath === "/" || cleanPath.startsWith("/entry/")) {
    return COMPACT_NAV_DESTINATIONS.HOME
  }
  if (cleanPath === "/all" || cleanPath.startsWith("/all/")) {
    return COMPACT_NAV_DESTINATIONS.ALL
  }
  if (cleanPath === "/today" || cleanPath.startsWith("/today/")) {
    return COMPACT_NAV_DESTINATIONS.TODAY
  }
  if (cleanPath === "/starred" || cleanPath.startsWith("/starred/")) {
    return COMPACT_NAV_DESTINATIONS.STARRED
  }
  if (cleanPath === "/highlights") {
    return COMPACT_NAV_DESTINATIONS.HIGHLIGHTS
  }
  if (
    cleanPath === "/sources" ||
    cleanPath.startsWith("/feed/") ||
    cleanPath.startsWith("/category/")
  ) {
    return COMPACT_NAV_DESTINATIONS.SOURCES
  }
  return null
}

/**
 * Determines whether the compact navigation renderer should be visible.
 *
 * Contract:
 * - Only visible in COMPACT window class.
 * - Suppressed during reader viewing (activeContent is present) to preserve single-pane reading focus and avoid competing bars.
 * - Never visible in MEDIUM or DESKTOP.
 *
 * @param {{ windowClass: string, isReaderActive: boolean }} params
 * @returns {boolean}
 */
export const shouldRenderCompactNavigation = ({ windowClass, isReaderActive }) => {
  return windowClass === WINDOW_CLASSES.COMPACT && !isReaderActive
}
