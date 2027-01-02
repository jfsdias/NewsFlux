// Node's direct tests require explicit sibling extensions.
import { isDiscoverBuildEnabled } from "./discover-api.js" // eslint-disable-line import/extensions

export const SETTINGS_TAB_KEYS = Object.freeze({
  GENERAL: "general",
  READING: "reading",
  AI_SUMMARIES: "ai-summaries",
  OFFLINE_DATA: "offline-data",
  APPEARANCE: "appearance",
  LISTS: "lists",
  STORY: "story",
  FEEDS: "feeds",
  CATEGORIES: "categories",
  HOTKEYS: "hotkeys",
  DISCOVER: "discover",
})

export const DEFAULT_SETTINGS_TAB = SETTINGS_TAB_KEYS.APPEARANCE

// The former Reading tab split into Reading & Gestures (the main tab, still keyed "reading"),
// AI & Summaries and Offline & Data. Deep links to the old "reading" key keep working: they
// resolve to the main tab, which kept the key.
export const SETTINGS_TAB_ALIASES = Object.freeze({
  reading: SETTINGS_TAB_KEYS.READING,
})

// A link to Settings: it opens the Settings dialog over Home.
export const SETTINGS_PATH = "/settings"

/**
 * @typedef {{
 *   key: string,
 *   labelKey: string,
 *   mediumAndUp?: boolean,
 *   requiresAiSummaries?: boolean,
 *   requiresDiscoverBuild?: boolean,
 * }} SettingsTabDefinition
 * @typedef {{
 *   labelKey: string,
 *   tabs: SettingsTabDefinition[],
 * }} SettingsGroupDefinition
 */

/** @type {readonly SettingsGroupDefinition[]} */
const SETTINGS_GROUP_DEFINITIONS = Object.freeze([
  {
    labelKey: "settings.group_appearance",
    tabs: [
      { key: SETTINGS_TAB_KEYS.APPEARANCE, labelKey: "settings.appearance" },
      { key: SETTINGS_TAB_KEYS.LISTS, labelKey: "settings.lists" },
    ],
  },
  {
    labelKey: "settings.group_reading",
    tabs: [
      { key: SETTINGS_TAB_KEYS.STORY, labelKey: "settings.story" },
      { key: SETTINGS_TAB_KEYS.READING, labelKey: "settings.reading" },
      {
        // The AI build and a provisioned API key are both needed to show this page.
        key: SETTINGS_TAB_KEYS.AI_SUMMARIES,
        labelKey: "settings.ai_summaries",
        requiresAiSummaries: true,
      },
      { key: SETTINGS_TAB_KEYS.HOTKEYS, labelKey: "settings.hotkeys", mediumAndUp: true },
    ],
  },
  {
    labelKey: "settings.group_sources_sync",
    tabs: [
      { key: SETTINGS_TAB_KEYS.FEEDS, labelKey: "settings.feeds", mediumAndUp: true },
      { key: SETTINGS_TAB_KEYS.CATEGORIES, labelKey: "settings.categories" },
      {
        // Disabling Discover keeps the page available so it can be turned back on.
        key: SETTINGS_TAB_KEYS.DISCOVER,
        labelKey: "settings.discover",
        requiresDiscoverBuild: true,
      },
      { key: SETTINGS_TAB_KEYS.OFFLINE_DATA, labelKey: "settings.offline_data" },
      { key: SETTINGS_TAB_KEYS.GENERAL, labelKey: "settings.general" },
    ],
  },
])

const SETTINGS_TAB_DEFINITIONS = SETTINGS_GROUP_DEFINITIONS.flatMap(({ tabs }) => tabs)

export const groupSettingsTabs = (visibleTabs) => {
  const visible = new Set(visibleTabs.map(({ key }) => key))
  return SETTINGS_GROUP_DEFINITIONS.map(({ labelKey, tabs }) => ({
    labelKey,
    tabs: tabs.filter(({ key }) => visible.has(key)),
  })).filter(({ tabs }) => tabs.length > 0)
}

// aiSummariesAvailable is the app-side condition (isAiSummariesTabAvailable(authState.get()));
// it defaults to false so a forgotten caller hides the tab (never an empty page).
export const getVisibleSettingsTabs = (
  isBelowMedium,
  discoverBuild = isDiscoverBuildEnabled(),
  aiSummariesAvailable = false,
) =>
  SETTINGS_TAB_DEFINITIONS.filter(
    ({ mediumAndUp, requiresAiSummaries, requiresDiscoverBuild }) =>
      (!isBelowMedium || !mediumAndUp) &&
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
