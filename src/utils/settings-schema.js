import {
  DEFAULT_SUMMARY_FOCUS,
  DEFAULT_SUMMARY_SECTIONS,
  isSummaryModelId,
  sanitizeSummaryFocus,
  sanitizeSummarySections,
  SUMMARY_FALLBACK_NONE,
  SUMMARY_LANGUAGE_OPTIONS,
  SUMMARY_LENGTHS,
  SUMMARY_MODEL_AUTO,
} from "@/utils/article-intelligence-profile"
import {
  DEFAULT_COMPACT_NAV_DESTINATIONS,
  sanitizeCompactNavDestinations,
} from "@/utils/compact-navigation"
import { MAX_ENTRIES_PER_PAGE, MIN_ENTRIES_PER_PAGE } from "@/utils/constants"
import {
  CONTENT_BROWSING_DIRECTION_LTR,
  CONTENT_BROWSING_DIRECTIONS,
} from "@/utils/content-browsing-direction"
import { DESK_CONTROLS_POSITIONS } from "@/utils/desk-posture"
import {
  DISCOVER_REFRESH_MINUTES,
  DISCOVER_REGIONS,
  DISCOVER_TOPICS,
  sanitizeDiscoverBlockedSources,
  sanitizeDiscoverCategoryId,
  sanitizeDiscoverRegions,
  sanitizeDiscoverTopics,
  sanitizeDiscoverWorldEditions,
} from "@/utils/discover"
import { DEFAULT_SWIPE_LEFT_ACTION, SWIPE_LEFT_ACTIONS } from "@/utils/entry-swipe"
import { sanitizeExcerptLines } from "@/utils/excerpt-lines"
import { createDefaultHomePages, sanitizeHomePages } from "@/utils/home-page"
import { DEFAULT_WIDE_SCREEN_MODE, WIDE_SCREEN_MODES } from "@/utils/immersive-reader"
import {
  DEFAULT_LIST_RAIL_BUTTONS,
  migrateListRailButtons,
  sanitizeListRailButtons,
} from "@/utils/list-rail-buttons"
import { DEFAULT_NOT_NEWS_MODES, sanitizeNotNewsModes } from "@/utils/not-news/verdict"
import { sanitizePanoramaScopes } from "@/utils/panorama-scopes"
import { sanitizePinnedSources } from "@/utils/pinned-sources"
import { READER_LINE_HEIGHTS, READER_THEME_AUTO, READER_THEMES } from "@/utils/reader-themes"
import {
  ARTICLE_LIST_LAYOUTS,
  FONT_FAMILIES,
  MAX_ARTICLE_FONT_SIZE,
  MAX_ARTICLE_WIDTH,
  MIN_ARTICLE_FONT_SIZE,
  MIN_ARTICLE_WIDTH,
  OFFLINE_ARTICLE_LIMITS,
  SWIPE_SENSITIVITIES,
  THEME_MODES,
  TITLE_ALIGNMENTS,
} from "@/utils/settings-options"
import {
  DEFAULT_SHORTCUT_NAME,
  sanitizeShortcutName,
  SUMMARY_ENGINE_SERVER,
  SUMMARY_ENGINES,
} from "@/utils/shortcut-summary"
import { sanitizeSourceTints } from "@/utils/source-tint"

const FONT_FAMILY_MIGRATIONS = {
  "'Noto Sans SC', sans-serif": "'Noto Sans', 'Noto Sans SC', sans-serif",
  "'Noto Serif SC', serif": "'Noto Serif', 'Noto Serif SC', serif",
}

// The interface ships in English (en-US) and Brazilian Portuguese (pt-BR). A browser language
// starting with "pt" defaults to pt-BR; any other browser language defaults to en-US. A saved
// value from a removed locale (de-DE, es-ES, fr-FR, ja-JP, zh-CN…) still resolves to en-US.
export const INTERFACE_LANGUAGES = Object.freeze(["en-US", "pt-BR"])
const FALLBACK_INTERFACE_LANGUAGE = "en-US"

export const defaultInterfaceLanguage = (browserLanguage) =>
  typeof browserLanguage === "string" && browserLanguage.toLowerCase().startsWith("pt")
    ? "pt-BR"
    : FALLBACK_INTERFACE_LANGUAGE

const booleanSetting = (defaultValue) => ({
  defaultValue,
  sanitize: (value, fallback) => (typeof value === "boolean" ? value : fallback),
})

const enumSetting = (defaultValue, values, migrations) => {
  const allowedValues = new Set(values)

  return {
    defaultValue,
    sanitize: (value, fallback) => {
      if (typeof value !== "string") {
        return fallback
      }

      const migratedValue = migrations?.[value] ?? value
      return allowedValues.has(migratedValue) ? migratedValue : fallback
    },
  }
}

/**
 * @param {number} defaultValue
 * @param {number} min
 * @param {number} max
 * @param {{ integer?: boolean, precision?: number | null }} [options]
 */
const numberSetting = (defaultValue, min, max, { integer = false, precision = null } = {}) => ({
  defaultValue,
  sanitize: (value, fallback) => {
    if (!Number.isFinite(value)) {
      return fallback
    }

    const clampedValue = Math.min(max, Math.max(min, value))

    if (integer) {
      return Math.trunc(clampedValue)
    }
    if (precision === null) {
      return clampedValue
    }
    return Number(clampedValue.toFixed(precision))
  },
})

const nearestNumberSetting = (defaultValue, values) => ({
  defaultValue,
  sanitize: (value, fallback) => {
    const fallbackValue = values.includes(fallback) ? fallback : defaultValue
    if (!Number.isFinite(value)) {
      return fallbackValue
    }

    let nearest = values[0]
    for (const candidate of values.slice(1)) {
      const candidateDistance = Math.abs(candidate - value)
      const nearestDistance = Math.abs(nearest - value)
      if (
        candidateDistance < nearestDistance ||
        (candidateDistance === nearestDistance &&
          Math.abs(candidate - defaultValue) < Math.abs(nearest - defaultValue))
      ) {
        nearest = candidate
      }
    }
    return nearest
  },
})

const sanitizeLanguage = (value, fallback) => {
  if (INTERFACE_LANGUAGES.includes(value)) {
    return value
  }
  // A saved value from a removed locale maps to en-US, never to a missing file.
  if (typeof value === "string") {
    return FALLBACK_INTERFACE_LANGUAGE
  }
  return fallback
}

// The settings a reading style is made of ("Aa" sheet), each with its own rule.
const READER_STYLE_SCHEMA = {
  articleWidth: numberSetting(69, MIN_ARTICLE_WIDTH, MAX_ARTICLE_WIDTH, { precision: 2 }),
  fontFamily: enumSetting("system-ui", FONT_FAMILIES, FONT_FAMILY_MIGRATIONS),
  fontSize: numberSetting(1.125, MIN_ARTICLE_FONT_SIZE, MAX_ARTICLE_FONT_SIZE, {
    precision: 2,
  }),
  readerLineHeight: enumSetting("default", READER_LINE_HEIGHTS),
  // Reader colour scheme; "auto" follows the app theme exactly.
  readerTheme: enumSetting(READER_THEME_AUTO, READER_THEMES),
}

// The style made by hand that a ready-made one replaced, whole or not at all.
const sanitizeReaderOwnStyle = (value, fallback) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return value === null ? null : fallback
  }
  const style = Object.fromEntries(
    Object.entries(READER_STYLE_SCHEMA).map(([name, { sanitize }]) => [
      name,
      sanitize(value[name], null),
    ]),
  )
  return Object.values(style).includes(null) ? fallback : style
}

const SETTINGS_SCHEMA = {
  ...READER_STYLE_SCHEMA,
  // Discover (ADR 0004). Device-local like every setting here, so it travels in the settings backup.
  // Blocked sources are { host, name } pairs; the follow folder is a Miniflux category id.
  discoverAutoRefresh: booleanSetting(false),
  discoverBlockedSources: { defaultValue: [], sanitize: sanitizeDiscoverBlockedSources },
  discoverEnabled: booleanSetting(true),
  discoverFollowCategoryId: { defaultValue: null, sanitize: sanitizeDiscoverCategoryId },
  discoverRefreshMinutes: nearestNumberSetting(60, DISCOVER_REFRESH_MINUTES),
  discoverRegions: { defaultValue: [...DISCOVER_REGIONS], sanitize: sanitizeDiscoverRegions },
  discoverTopics: { defaultValue: [...DISCOVER_TOPICS], sanitize: sanitizeDiscoverTopics },
  discoverWorldEditions: { defaultValue: ["US"], sanitize: sanitizeDiscoverWorldEditions },
  // Article Intelligence preferences: closed identifiers only, never prompts, keys or articles.
  aiSummaryFocus: { defaultValue: DEFAULT_SUMMARY_FOCUS, sanitize: sanitizeSummaryFocus },
  // Summaries default to Brazilian Portuguese (the owner's choice); a stored choice is kept.
  aiSummaryLanguage: enumSetting("pt-BR", SUMMARY_LANGUAGE_OPTIONS),
  aiSummaryLength: enumSetting("standard", SUMMARY_LENGTHS),
  // Where summaries are made: the NewsFlux Summary API, or an iOS Shortcut on this device.
  aiSummaryEngine: enumSetting(SUMMARY_ENGINE_SERVER, SUMMARY_ENGINES),
  aiSummaryShortcutName: { defaultValue: DEFAULT_SHORTCUT_NAME, sanitize: sanitizeShortcutName },
  // Dynamic catalog: any well-formed catalog ID is kept (even if the model later disappears, so
  // it is never silently replaced); availability is checked against the server catalog.
  aiSummaryModel: {
    defaultValue: SUMMARY_MODEL_AUTO,
    sanitize: (value, fallback) =>
      value === SUMMARY_MODEL_AUTO || isSummaryModelId(value) ? value : fallback,
  },
  aiSummarySections: { defaultValue: DEFAULT_SUMMARY_SECTIONS, sanitize: sanitizeSummarySections },
  // No longer read: automatic summaries on open were removed (a tap on Summarize is the only way
  // a summary is made). Kept so stored settings decode unchanged.
  aiSummaryAutoOnOpen: booleanSetting(false),
  aiSummaryAutoConsent: booleanSetting(false),
  // Fallback is off by default; consent for paid or cross-provider fallback is explicit.
  aiSummaryFallbackEnabled: booleanSetting(false),
  aiSummaryFallbackModel: {
    defaultValue: SUMMARY_FALLBACK_NONE,
    sanitize: (value, fallback) =>
      value === SUMMARY_FALLBACK_NONE || isSummaryModelId(value) ? value : fallback,
  },
  aiSummaryFallbackAllowPaid: booleanSetting(false),
  aiSummaryFallbackAllowCrossProvider: booleanSetting(false),
  // Which similarity profile the story ranker uses. Only ids the server declares in /v1/profiles are
  // valid; null means "the server default", which keeps the deployment's current behavior.
  similarityProfile: {
    defaultValue: null,
    // null is a real choice (the server default), not a missing value: keeping the fallback here
    // made the server-default option impossible to select once another profile was stored.
    sanitize: (value, fallback) =>
      value === null || (typeof value === "string" && value.trim()) ? value : fallback,
  },
  // Unread and item totals in lists and navigation (DESIGN.md §5.2).
  hideCounts: booleanSetting(false),
  // The unread total on the installed app's icon (Badging API). Opt-in.
  appIconBadge: booleanSetting(false),
  articleListLayout: enumSetting("editorial", ARTICLE_LIST_LAYOUTS),
  articleListLayoutChosen: booleanSetting(false),
  checkForUpdates: booleanSetting(false),
  // Which destinations the compact bottom bar shows (DESIGN.md §6.1: at most 4, picked by the
  // owner in Settings). Decoding drops unknown keys and duplicates and falls back to the
  // default outside the 2..4 window, so a corrupted stored value can never break the bar.
  compactNavDestinations: {
    defaultValue: [...DEFAULT_COMPACT_NAV_DESTINATIONS],
    sanitize: (value) => sanitizeCompactNavDestinations(value),
  },
  compactSidebarGroups: booleanSetting(true),
  contentBrowsingDirection: enumSetting(
    CONTENT_BROWSING_DIRECTION_LTR,
    CONTENT_BROWSING_DIRECTIONS,
  ),
  // Half-folded (laptop) posture in Catch up: which half holds the big buttons; the stories take
  // the other half. "bottom" is the original layout.
  deskControlsPosition: enumSetting("bottom", DESK_CONTROLS_POSITIONS),
  coverDisplayMode: enumSetting("auto", ["auto", "banner", "thumbnail", "none"]),
  edgeToEdgeImages: booleanSetting(false),
  enableContextMenu: booleanSetting(true),
  enableSwipeGesture: booleanSetting(true),
  // Source ids with the excerpt lines the reader chose; the others follow each layout.
  excerptLinesBySource: { defaultValue: {}, sanitize: sanitizeExcerptLines },
  feedTriage: booleanSetting(true),
  notNewsModes: { defaultValue: { ...DEFAULT_NOT_NEWS_MODES }, sanitize: sanitizeNotNewsModes },
  // Learn from the types the reader corrects; all of it stays on the device.
  learnNotNews: booleanSetting(true),
  // Reading a story also reads its copies in the other sources.
  readCopiesToo: booleanSetting(true),
  // Opt-in, OFF by default: keep the LLM triage-review verdicts locally as distillation
  // candidates (localStorage only, never sent anywhere).
  triageReviewKeepCandidates: booleanSetting(false),
  // Which round buttons stay in the list's control rail on wide windows; the others move to the
  // rail's More button. Decoding drops unknown keys and duplicates; a non-array gives the default;
  // an empty array is valid (only More stays). The rail renders in canonical order anyway.
  // Legacy migration/import input only. The rail reads listTools.
  listRailButtons: {
    defaultValue: [],
    sanitize: (value) => (Array.isArray(value) ? sanitizeListRailButtons(value) : []),
  },
  listTools: {
    defaultValue: [...DEFAULT_LIST_RAIL_BUTTONS],
    sanitize: (value) => sanitizeListRailButtons(value),
  },
  // Legacy migration/import input only. Post-login targets and migration markers use homePages.
  homePage: enumSetting("all", ["all", "today", "starred", "history"]),
  homePages: {
    defaultValue: createDefaultHomePages(),
    sanitize: sanitizeHomePages,
  },
  groupHomeStories: booleanSetting(true),
  // The Home panorama band (NF-0906): stories three or more outlets published in the last 24 h.
  // Keeps the last day's headlines on this device.
  homePanorama: booleanSetting(true),
  // Which folders are local, national or world for that band: { [Miniflux category id]: scope }.
  panoramaScopes: { defaultValue: {}, sanitize: sanitizePanoramaScopes },
  homeQuietSourceDiversity: booleanSetting(false),
  homeLearnedWeight: booleanSetting(true),
  // The immersive reader (full-bleed hero, image tint, side rail) is the default presentation;
  // off restores the classic reader with its top and bottom bars.
  immersiveReader: booleanSetting(true),
  // Interface language: en-US or pt-BR. The static default is en-US; the browser-aware default
  // (pt-BR for pt* browsers) is resolved in createDefaultSettings.
  language: {
    defaultValue: FALLBACK_INTERFACE_LANGUAGE,
    sanitize: sanitizeLanguage,
  },
  // Whether `language` was explicitly picked in Settings → Appearance → Language. Installs from
  // before the selector existed stored a `language` (en-US) without ever choosing it; on decode
  // such an unchosen language follows the device language (followDeviceLanguageUnlessChosen).
  languageChosen: booleanSetting(false),
  learnFromReading: booleanSetting(false),
  lightboxSlideAnimation: booleanSetting(true),
  markAllReadJumpToNext: booleanSetting(false),
  markReadBy: enumSetting("view", ["view", "manually"]),
  markReadOnScroll: booleanSetting(false),
  offlineArticleLimit: nearestNumberSetting(100, OFFLINE_ARTICLE_LIMITS),
  openSourceOnCardClick: booleanSetting(false),
  orderBy: enumSetting("created_at", ["created_at", "published_at"]),
  orderDirection: enumSetting("desc", ["desc", "asc"]),
  pageSize: numberSetting(100, MIN_ENTRIES_PER_PAGE, MAX_ENTRIES_PER_PAGE, {
    integer: true,
  }),
  // Source ids pinned to the top of the list title picker, in the order they were pinned.
  pinnedSources: { defaultValue: [], sanitize: sanitizePinnedSources },
  readerOwnStyle: { defaultValue: null, sanitize: sanitizeReaderOwnStyle },
  // How the immersive reader uses a wide screen beside its text column.
  readerWideMode: enumSetting(DEFAULT_WIDE_SCREEN_MODE, WIDE_SCREEN_MODES),
  removeDuplicates: enumSetting("url", ["none", "hash", "title", "url"]),
  showCardSummary: booleanSetting(true),
  showDetailedRelativeTime: booleanSetting(false),
  // Source ids whose colour the reader chose or turned off; the others take it from their icon.
  sourceTints: { defaultValue: {}, sanitize: sanitizeSourceTints },
  summaryLines: numberSetting(4, 0, 4, { integer: true }),
  showEstimatedReadingTime: booleanSetting(false),
  showFeedIcon: booleanSetting(true),
  showHiddenFeeds: booleanSetting(false),
  showListSummary: booleanSetting(true),
  showStatus: enumSetting("unread", ["unread", "all", "starred"]),
  showUnreadFeedsOnly: booleanSetting(false),
  skipMarkAllReadConfirmation: booleanSetting(true),
  // List rows on touch: what a swipe to the left does; a swipe to the right does the other one.
  swipeLeftAction: enumSetting(DEFAULT_SWIPE_LEFT_ACTION, SWIPE_LEFT_ACTIONS),
  swipeSensitivity: nearestNumberSetting(1, SWIPE_SENSITIVITIES),
  themeColor: enumSetting("Blue", ["Red", "Orange", "Yellow", "Green", "Blue", "Violet"]),
  pureBlack: booleanSetting(false),
  themeMode: enumSetting("system", THEME_MODES),
  titleAlignment: enumSetting("center", TITLE_ALIGNMENTS),
  updateContentOnFetch: booleanSetting(false),
}

const DEFAULT_SETTINGS = Object.fromEntries(
  Object.entries(SETTINGS_SCHEMA).map(([key, definition]) => [key, definition.defaultValue]),
)

const isSettingsObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/**
 * @param {unknown} browserLanguage
 * @returns {Record<string, any>} the default value of every schema key, plus the interface language
 */
export const createDefaultSettings = (browserLanguage) => ({
  ...DEFAULT_SETTINGS,
  language: defaultInterfaceLanguage(browserLanguage),
})

export const sanitizeSettings = (value, fallbackSettings = DEFAULT_SETTINGS) => {
  const settings = isSettingsObject(value) ? value : {}
  const fallbacks = isSettingsObject(fallbackSettings) ? fallbackSettings : DEFAULT_SETTINGS
  const sanitizedSettings = {}

  for (const [key, { defaultValue, sanitize }] of Object.entries(SETTINGS_SCHEMA)) {
    const fallback = sanitize(fallbacks[key], defaultValue)
    sanitizedSettings[key] = sanitize(settings[key], fallback)
  }

  // The old key is read once: from the first save on, listTools is there.
  if (!Array.isArray(settings.listTools)) {
    sanitizedSettings.listTools =
      migrateListRailButtons(settings.listRailButtons) ?? sanitizedSettings.listTools
  }

  if (settings.hideClickbait === true && !Object.hasOwn(settings, "notNewsModes")) {
    sanitizedSettings.notNewsModes = { ...DEFAULT_NOT_NEWS_MODES, clickbait: "hide" }
  }

  return sanitizedSettings
}

export const decodeSettings = (storedSettings, fallbackSettings = DEFAULT_SETTINGS) => {
  try {
    const decoded = sanitizeSettings(JSON.parse(storedSettings), fallbackSettings)
    return decoded.articleListLayout === "column" && !decoded.articleListLayoutChosen
      ? { ...decoded, articleListLayout: "editorial" }
      : decoded
  } catch {
    return sanitizeSettings(fallbackSettings)
  }
}

// Decode path for stored settings: a stored `language` counts only when the user picked it in
// the language selector (`languageChosen: true`). Every build before the selector existed wrote
// en-US without a choice behind it, so an unchosen stored language follows the device language
// instead, once, without touching `languageChosen`. Pure: the browser language is passed in.
export const followDeviceLanguageUnlessChosen = (settings, browserLanguage) =>
  settings.languageChosen === true
    ? settings
    : { ...settings, language: defaultInterfaceLanguage(browserLanguage) }

export const encodeSettings = (settings, fallbackSettings = DEFAULT_SETTINGS) =>
  JSON.stringify(sanitizeSettings(settings, fallbackSettings))
