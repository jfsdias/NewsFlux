// Node's direct tests require explicit sibling extensions.
import { isDiscoverBuildEnabled } from "./discover-api.js" // eslint-disable-line import/extensions

export const SETTINGS_TAB_KEYS = Object.freeze({
  GENERAL: "general",
  READING: "reading",
  AI_SUMMARIES: "ai-summaries",
  OFFLINE_DATA: "offline-data",
  APPEARANCE: "appearance",
  FEEDS: "feeds",
  CATEGORIES: "categories",
  HOTKEYS: "hotkeys",
  DISCOVER: "discover",
})

export const DEFAULT_SETTINGS_TAB = SETTINGS_TAB_KEYS.GENERAL

// The former Reading tab split into Reading & Gestures (the main tab, still keyed "reading"),
// AI & Summaries and Offline & Data. Deep links to the old "reading" key keep working: they
// resolve to the main tab, which kept the key.
export const SETTINGS_TAB_ALIASES = Object.freeze({
  reading: SETTINGS_TAB_KEYS.READING,
})

// A link to Settings: it opens the Settings dialog over Home.
export const SETTINGS_PATH = "/settings"

const SETTINGS_TAB_DEFINITIONS = Object.freeze([
  {
    key: SETTINGS_TAB_KEYS.GENERAL,
    labelKey: "settings.general",
    availableBelowMedium: true,
  },
  {
    // Reading & Gestures: reading, gestures and mutes. Keeps the old "reading" key so existing
    // deep links land on this main tab.
    key: SETTINGS_TAB_KEYS.READING,
    labelKey: "settings.reading",
    availableBelowMedium: true,
  },
  {
    // AI & Summaries: article intelligence and summaries, including the admin-only LiteLLM panels.
    // Only when the build enables Article Intelligence and the session has a provisioned API
    // key (isAiSummariesTabAvailable); otherwise the page would render empty.
    key: SETTINGS_TAB_KEYS.AI_SUMMARIES,
    labelKey: "settings.ai_summaries",
    availableBelowMedium: true,
    requiresAiSummaries: true,
  },
  {
    // Offline & Data: offline reading, data actions and "Your reading" (reading signals).
    key: SETTINGS_TAB_KEYS.OFFLINE_DATA,
    labelKey: "settings.offline_data",
    availableBelowMedium: true,
  },
  {
    key: SETTINGS_TAB_KEYS.APPEARANCE,
    labelKey: "settings.appearance",
    availableBelowMedium: true,
  },
  {
    key: SETTINGS_TAB_KEYS.FEEDS,
    labelKey: "settings.feeds",
    availableBelowMedium: false,
  },
  {
    key: SETTINGS_TAB_KEYS.CATEGORIES,
    labelKey: "settings.categories",
    availableBelowMedium: true,
  },
  {
    key: SETTINGS_TAB_KEYS.HOTKEYS,
    labelKey: "settings.hotkeys",
    availableBelowMedium: false,
  },
  {
    // Only in builds with Discover (VITE_DISCOVER). Turning Discover off keeps the tab, so it can be
    // turned back on.
    key: SETTINGS_TAB_KEYS.DISCOVER,
    labelKey: "settings.discover",
    availableBelowMedium: true,
    requiresDiscoverBuild: true,
  },
])

// aiSummariesAvailable is the app-side condition (isAiSummariesTabAvailable(authState.get()));
// it defaults to false so a forgotten caller hides the tab (never an empty page).
export const getVisibleSettingsTabs = (
  isBelowMedium,
  discoverBuild = isDiscoverBuildEnabled(),
  aiSummariesAvailable = false,
) =>
  SETTINGS_TAB_DEFINITIONS.filter(
    ({ availableBelowMedium, requiresAiSummaries, requiresDiscoverBuild }) =>
      (!isBelowMedium || availableBelowMedium) &&
      (!requiresDiscoverBuild || discoverBuild) &&
      (!requiresAiSummaries || aiSummariesAvailable),
  )

export const isSettingsTabAvailable = (tabKey, isBelowMedium, aiSummariesAvailable = false) =>
  getVisibleSettingsTabs(isBelowMedium, isDiscoverBuildEnabled(), aiSummariesAvailable).some(
    ({ key }) => key === tabKey,
  )

// Resolves a requested tab (including legacy aliases such as the old "reading" tab) to a visible
// tab, falling back to the default tab.
export const resolveSettingsTab = (tabKey, isBelowMedium, aiSummariesAvailable = false) => {
  const aliased = SETTINGS_TAB_ALIASES[tabKey] ?? tabKey
  return isSettingsTabAvailable(aliased, isBelowMedium, aiSummariesAvailable)
    ? aliased
    : DEFAULT_SETTINGS_TAB
}

// The compact Settings page: null is the category list. A page that is no longer visible —
// the AI & Summaries page once the API key is gone, say — resolves to the list (never to a
// stale page), so the caller can clear the selection instead of pointing at a page that no longer
// exists.
export const resolveSettingsCompactPage = (
  page,
  isBelowMedium,
  discoverBuild = isDiscoverBuildEnabled(),
  aiSummariesAvailable = false,
) => {
  const aliased = page ? (SETTINGS_TAB_ALIASES[page] ?? page) : null
  return aliased &&
    getVisibleSettingsTabs(isBelowMedium, discoverBuild, aiSummariesAvailable).some(
      ({ key }) => key === aliased,
    )
    ? aliased
    : null
}
