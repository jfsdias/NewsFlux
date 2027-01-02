import { exportHighlights, importHighlights, keepHighlights } from "@/store/highlightsState"
import { hotkeysState, replaceHotkeys } from "@/store/hotkeysState"
import { muteState, replaceMutes } from "@/store/muteState"
import { replaceSettings, settingsState, withoutViewOverrides } from "@/store/settingsState"
import { expandedCategoriesState, replaceExpandedCategories } from "@/store/sidebarState"
import { CONTENT_BROWSING_DIRECTION_LTR } from "@/utils/content-browsing-direction"
import { createDefaultHomePages } from "@/utils/home-page"
import { createDefaultHotkeys, sanitizeHotkeys } from "@/utils/hotkeys-schema"
import { getActiveMutes, sanitizeMutes } from "@/utils/mutes"
import {
  createDefaultSettings,
  INTERFACE_LANGUAGES,
  sanitizeSettings,
} from "@/utils/settings-schema"
import { sanitizeExpandedCategories } from "@/utils/sidebar-schema"

const SETTINGS_BACKUP_FORMAT = "reactflux-settings"
const SETTINGS_BACKUP_SCHEMA_VERSION = 3
const HOTKEYS_REPRESENTATION_SCHEMA_VERSION = 3
const HOTKEYS_REPRESENTATION = "physical"
const SUPPORTED_SETTINGS_BACKUP_SCHEMA_VERSIONS = new Set([1, 2, SETTINGS_BACKUP_SCHEMA_VERSION])

// Highlights alone may hold MAX_HIGHLIGHTS_SIZE characters, some of two or three bytes.
export const MAX_SETTINGS_BACKUP_FILE_SIZE = 6 * 1024 * 1024

export const SETTINGS_IMPORT_ERROR_CODES = {
  INVALID_FILE: "invalid-file",
  UNSUPPORTED_VERSION: "unsupported-version",
  // The highlights of the backup do not fit beside the ones here: nothing was imported.
  HIGHLIGHTS_FULL: "highlights-full",
}

class SettingsImportError extends Error {
  constructor(code) {
    super(code)
    this.code = code
    this.name = "SettingsImportError"
  }
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

const padNumber = (value) => String(value).padStart(2, "0")

export const formatSettingsBackupFilename = (date = new Date()) => {
  const year = date.getFullYear()
  const month = padNumber(date.getMonth() + 1)
  const day = padNumber(date.getDate())
  const hours = padNumber(date.getHours())
  const minutes = padNumber(date.getMinutes())

  return `newsflux-settings-${year}${month}${day}-${hours}${minutes}.json`
}

const sanitizeSnapshot = (
  { settings, hotkeys, expandedCategories, mutes },
  schemaVersion = SETTINGS_BACKUP_SCHEMA_VERSION,
) => {
  const fallbackSettings = createDefaultSettings(settings?.language)
  // A backup from before the language selector existed carries a `language` with no
  // `languageChosen`: restoring it keeps that language, so the import counts as chosen.
  const importedSettings =
    isObject(settings) &&
    !Object.hasOwn(settings, "languageChosen") &&
    INTERFACE_LANGUAGES.includes(settings.language)
      ? { ...settings, languageChosen: true }
      : settings
  const settingsWithHomePages =
    schemaVersion === 1
      ? { ...importedSettings, homePages: createDefaultHomePages() }
      : importedSettings
  const settingsWithBrowsingDirection =
    schemaVersion < HOTKEYS_REPRESENTATION_SCHEMA_VERSION
      ? {
          ...settingsWithHomePages,
          contentBrowsingDirection: CONTENT_BROWSING_DIRECTION_LTR,
        }
      : settingsWithHomePages
  const sanitizedSettings = sanitizeSettings(settingsWithBrowsingDirection, fallbackSettings)
  const fallbackHotkeys = createDefaultHotkeys(sanitizedSettings.contentBrowsingDirection)

  return {
    settings: sanitizedSettings,
    hotkeys: sanitizeHotkeys(hotkeys, fallbackHotkeys),
    expandedCategories: sanitizeExpandedCategories(expandedCategories),
    // Backups from before mutes carry none: importing one leaves this device's mutes alone.
    mutes: Array.isArray(mutes) ? getActiveMutes(sanitizeMutes(mutes), Date.now()) : undefined,
  }
}

const getCurrentSnapshot = () =>
  sanitizeSnapshot({
    settings: withoutViewOverrides(settingsState.get()),
    hotkeys: hotkeysState.get(),
    expandedCategories: expandedCategoriesState.get(),
    mutes: muteState.get(),
  })

const replaceSnapshot = ({ settings, hotkeys, expandedCategories, mutes }) => {
  replaceSettings(settings)
  replaceHotkeys(hotkeys)
  replaceExpandedCategories(expandedCategories)
  if (mutes) {
    replaceMutes(mutes)
  }
}

// Learning is consent-bound to this browser and is never carried by a backup (NF-0903).
/**
 * Strips the legacy keys the current schema no longer writes; snapshots from older backups may
 * still carry them, so they are optional here.
 *
 * @param {Object} settings
 */
const getExportableSettings = ({
  homePage: _legacyHomePage,
  listRailButtons: _legacyListRailButtons,
  learnFromReading: _learnFromReading,
  ...exportableSettings
}) => exportableSettings

export const buildSettingsBackup = () => {
  const { settings, hotkeys, expandedCategories, mutes } = getCurrentSnapshot()
  const backup = {
    format: SETTINGS_BACKUP_FORMAT,
    schemaVersion: SETTINGS_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      settings: getExportableSettings(settings),
      hotkeys,
      hotkeysRepresentation: HOTKEYS_REPRESENTATION,
      sidebar: { expandedCategories },
      mutes,
      highlights: exportHighlights(),
    },
  }

  return `${JSON.stringify(backup, null, 2)}\n`
}

export const parseSettingsBackup = (value) => {
  let backup

  try {
    backup = JSON.parse(value)
  } catch {
    throw new SettingsImportError(SETTINGS_IMPORT_ERROR_CODES.INVALID_FILE)
  }

  if (!isObject(backup) || backup.format !== SETTINGS_BACKUP_FORMAT) {
    throw new SettingsImportError(SETTINGS_IMPORT_ERROR_CODES.INVALID_FILE)
  }

  if (!SUPPORTED_SETTINGS_BACKUP_SCHEMA_VERSIONS.has(backup.schemaVersion)) {
    throw new SettingsImportError(SETTINGS_IMPORT_ERROR_CODES.UNSUPPORTED_VERSION)
  }

  const { data } = backup
  if (
    !isObject(data) ||
    !isObject(data.settings) ||
    !isObject(data.hotkeys) ||
    !isObject(data.sidebar) ||
    !Array.isArray(data.sidebar.expandedCategories) ||
    (backup.schemaVersion >= HOTKEYS_REPRESENTATION_SCHEMA_VERSION &&
      data.hotkeysRepresentation !== HOTKEYS_REPRESENTATION)
  ) {
    throw new SettingsImportError(SETTINGS_IMPORT_ERROR_CODES.INVALID_FILE)
  }

  const snapshot = sanitizeSnapshot(
    {
      settings: Object.hasOwn(data.settings, "articleListLayout")
        ? { ...data.settings, articleListLayoutChosen: true }
        : data.settings,
      hotkeys: data.hotkeys,
      expandedCategories: data.sidebar.expandedCategories,
      mutes: data.mutes,
    },
    backup.schemaVersion,
  )
  return Array.isArray(data.highlights) ? { ...snapshot, highlights: data.highlights } : snapshot
}

export const applySettingsBackup = (snapshot) => {
  const sanitizedSnapshot = sanitizeSnapshot(snapshot)
  const previousSnapshot = getCurrentSnapshot()

  // Added to the ones here, never in their place, and first: when they do not fit nothing changes.
  const putHighlightsBack = keepHighlights()
  const highlightsStatus = importHighlights(snapshot.highlights)
  if (highlightsStatus !== "saved") {
    throw highlightsStatus === "full"
      ? new SettingsImportError(SETTINGS_IMPORT_ERROR_CODES.HIGHLIGHTS_FULL)
      : new Error("The highlights were not saved")
  }

  try {
    replaceSnapshot(sanitizedSnapshot)
  } catch (error) {
    try {
      putHighlightsBack()
    } catch (highlightsError) {
      console.error("The highlights were not put back:", highlightsError)
    }
    try {
      replaceSnapshot(previousSnapshot)
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Failed to import or restore settings")
    }

    throw error
  }
}
