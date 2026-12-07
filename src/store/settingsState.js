import { persistentAtom } from "@nanostores/persistent"

import { activeSmartViewState } from "@/store/smartViewsState"
import { withoutAutomaticSummaryConsent } from "@/utils/article-summary-consent"
import { getBrowserLanguage } from "@/utils/locales"
import { selectStore, shallowEqual } from "@/utils/nanostores"
import { isFullWidthArticleListLayout } from "@/utils/settings-options"
import {
  createDefaultSettings,
  decodeSettings,
  encodeSettings,
  sanitizeSettings,
} from "@/utils/settings-schema"

const defaultSettings = createDefaultSettings(getBrowserLanguage())

// An active Smart View applies its status/sort in memory only. Anything that persists or exports
// settings must see the user's own preferences, never the view's.
export const withoutActiveSmartView = (settings) => ({
  ...settings,
  ...activeSmartViewState.get()?.baseline,
})

export const settingsState = persistentAtom("settings", defaultSettings, {
  encode: (settings) => encodeSettings(withoutActiveSmartView(settings), defaultSettings),
  decode: (storedSettings) => decodeSettings(storedSettings, defaultSettings),
})

export const getSettings = (key) => settingsState.get()[key]
export const getDefaultSettings = () => ({ ...defaultSettings })

const selectShallowSettings = (selector) => selectStore(settingsState, selector, shallowEqual)

export const articleEntryInteractionSettingsState = selectShallowSettings(
  ({ enableContextMenu, markReadOnScroll }) => ({ enableContextMenu, markReadOnScroll }),
)

export const articleCardSettingsState = selectShallowSettings(
  ({
    coverDisplayMode,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  }) => ({
    coverDisplayMode,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  }),
)

export const articleGridCardSettingsState = selectShallowSettings(
  ({ showCardSummary, showDetailedRelativeTime, showEstimatedReadingTime, showFeedIcon }) => ({
    showCardSummary,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
  }),
)

export const articleListItemSettingsState = selectShallowSettings(
  ({ showDetailedRelativeTime, showEstimatedReadingTime, showFeedIcon, showListSummary }) => ({
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    showListSummary,
  }),
)

export const articleListLayoutState = selectStore(
  settingsState,
  ({ articleListLayout }) => articleListLayout,
)

// Card, list and editorial lists fill the content area; the reader opens over them.
export const isFullWidthArticleListLayoutState = selectStore(
  articleListLayoutState,
  isFullWidthArticleListLayout,
)

export const articleDetailSettingsState = selectShallowSettings(
  ({
    articleWidth,
    contentBrowsingDirection,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    lightboxSlideAnimation,
    markReadBy,
    showFeedIcon,
    titleAlignment,
  }) => ({
    articleWidth,
    contentBrowsingDirection,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    lightboxSlideAnimation,
    markReadBy,
    showFeedIcon,
    titleAlignment,
  }),
)

export const contentGestureSettingsState = selectShallowSettings(
  ({ contentBrowsingDirection, enableSwipeGesture, swipeSensitivity }) => ({
    contentBrowsingDirection,
    enableSwipeGesture,
    swipeSensitivity,
  }),
)

export const articleListRequestSettingsState = selectShallowSettings(
  ({ orderBy, orderDirection, pageSize, removeDuplicates, showHiddenFeeds, showStatus }) => ({
    orderBy,
    orderDirection,
    pageSize,
    removeDuplicates,
    showHiddenFeeds,
    showStatus,
  }),
)

export const articleFontFamilyState = selectStore(settingsState, ({ fontFamily }) => fontFamily)
export const articleFontSizeState = selectStore(settingsState, ({ fontSize }) => fontSize)

export const updateSettings = (settingsChanges) => {
  const currentSettings = settingsState.get()
  const canMergeChanges =
    settingsChanges !== null &&
    typeof settingsChanges === "object" &&
    !Array.isArray(settingsChanges)
  if (canMergeChanges && Object.hasOwn(settingsChanges, "contentBrowsingDirection")) {
    throw new TypeError(
      "Use setContentBrowsingDirection() to keep directional shortcuts synchronized",
    )
  }

  const nextSettings = canMergeChanges
    ? { ...currentSettings, ...settingsChanges }
    : currentSettings

  settingsState.set(sanitizeSettings(nextSettings, currentSettings))
}

export const replaceSettings = (settings) =>
  settingsState.set(withoutAutomaticSummaryConsent(sanitizeSettings(settings, defaultSettings)))
