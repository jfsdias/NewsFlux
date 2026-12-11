// Node's direct tests require explicit sibling extensions.
import { isDiscoverBuildEnabled } from "./discover-api.js" // eslint-disable-line import/extensions

export const SETTINGS_TAB_KEYS = Object.freeze({
  GENERAL: "general",
  READING: "reading",
  APPEARANCE: "appearance",
  FEEDS: "feeds",
  CATEGORIES: "categories",
  HOTKEYS: "hotkeys",
  DISCOVER: "discover",
})

export const DEFAULT_SETTINGS_TAB = SETTINGS_TAB_KEYS.GENERAL

// A link to Settings: it opens the Settings dialog over Home.
export const SETTINGS_PATH = "/settings"

const SETTINGS_TAB_DEFINITIONS = Object.freeze([
  {
    key: SETTINGS_TAB_KEYS.GENERAL,
    labelKey: "settings.general",
    availableBelowMedium: true,
  },
  {
    key: SETTINGS_TAB_KEYS.READING,
    labelKey: "settings.reading",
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

export const getVisibleSettingsTabs = (isBelowMedium, discoverBuild = isDiscoverBuildEnabled()) =>
  SETTINGS_TAB_DEFINITIONS.filter(
    ({ availableBelowMedium, requiresDiscoverBuild }) =>
      (!isBelowMedium || availableBelowMedium) && (!requiresDiscoverBuild || discoverBuild),
  )

export const isSettingsTabAvailable = (tabKey, isBelowMedium) =>
  getVisibleSettingsTabs(isBelowMedium).some(({ key }) => key === tabKey)

export const resolveSettingsTab = (tabKey, isBelowMedium) =>
  isSettingsTabAvailable(tabKey, isBelowMedium) ? tabKey : DEFAULT_SETTINGS_TAB
