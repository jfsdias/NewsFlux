import { persistentAtom } from "@nanostores/persistent"
import { atom } from "nanostores"

import { activeSmartViewState, pendingSmartViewState } from "@/store/smartViewsState"
import { withoutAutomaticSummaryConsent } from "@/utils/article-summary-consent"
import { getBrowserLanguage } from "@/utils/locales"
import { selectStore, shallowEqual } from "@/utils/nanostores"
import { isFullWidthArticleListLayout } from "@/utils/settings-options"
import {
  createDefaultSettings,
  decodeSettings,
  encodeSettings,
  followDeviceLanguageUnlessChosen,
  sanitizeSettings,
} from "@/utils/settings-schema"
import nextStarredStatusSession from "@/utils/starred-status"

const browserLanguage = getBrowserLanguage()
const defaultSettings = createDefaultSettings(browserLanguage)

// The user's own status while Starred shows All in memory (see syncStarredStatus).
const starredStatusBaselineState = atom(/** @type {{ showStatus: string } | null} */ (null))

// An active Smart View, and Starred opening with All, apply their status/sort in memory only.
// Anything that persists or exports settings must see the user's own preferences, never theirs.
export const withoutViewOverrides = (settings) => ({
  ...settings,
  ...activeSmartViewState.get()?.baseline,
  ...starredStatusBaselineState.get(),
})

export const settingsState = persistentAtom("settings", defaultSettings, {
  encode: (settings) => encodeSettings(withoutViewOverrides(settings), defaultSettings),
  // A stored language that was never picked in the selector follows the device language.
  decode: (storedSettings) =>
    followDeviceLanguageUnlessChosen(
      decodeSettings(storedSettings, defaultSettings),
      browserLanguage,
    ),
})

export const getSettings = (key) => settingsState.get()[key]
export const getDefaultSettings = () => ({ ...defaultSettings })

const selectShallowSettings = (selector) => selectStore(settingsState, selector, shallowEqual)

export const articleEntryInteractionSettingsState = selectShallowSettings(
  ({ enableContextMenu, markReadOnScroll, swipeLeftAction }) => ({
    enableContextMenu,
    markReadOnScroll,
    swipeLeftAction,
  }),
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
  ({
    showCardSummary,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  }) => ({
    showCardSummary,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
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

// The bottom bar's picked destinations (DESIGN.md §6.1). The array identity only changes when
// the pick changes, so Object.is equality is enough for the computed store.
export const compactNavDestinationsState = selectStore(
  settingsState,
  ({ compactNavDestinations }) => compactNavDestinations,
)

// The list rail's picked buttons (wide windows). Same identity rule as the bottom bar's pick.
export const listToolsState = selectStore(settingsState, ({ listTools }) => listTools)

// The folders marked for the Home panorama band. Same identity rule.
export const panoramaScopesState = selectStore(
  settingsState,
  ({ panoramaScopes }) => panoramaScopes,
)

// The sources pinned to the top of the list title picker. Same identity rule.
export const pinnedSourcesState = selectStore(settingsState, ({ pinnedSources }) => pinnedSources)

export const showCountsState = selectStore(settingsState, ({ hideCounts }) => !hideCounts)

// The colours and the excerpt lines the reader chose for sources. Same identity rule.
export const sourceTintsState = selectStore(settingsState, ({ sourceTints }) => sourceTints)

export const excerptLinesBySourceState = selectStore(
  settingsState,
  ({ excerptLinesBySource }) => excerptLinesBySource,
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
    immersiveReader,
    lightboxSlideAnimation,
    markReadBy,
    readerLineHeight,
    readerWideMode,
    showFeedIcon,
    titleAlignment,
  }) => ({
    articleWidth,
    contentBrowsingDirection,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    immersiveReader,
    lightboxSlideAnimation,
    markReadBy,
    readerLineHeight,
    readerWideMode,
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

/**
 * Starred is a collection: it opens with All even when other views show unread only, without
 * changing the status stored for them. Call with the list's source whenever it changes.
 */
export const syncStarredStatus = (source) => {
  const next = nextStarredStatusSession({
    baseline: starredStatusBaselineState.get(),
    showStatus: settingsState.get().showStatus,
    smartView: Boolean(activeSmartViewState.get() || pendingSmartViewState.get()),
    source,
  })
  if (!next) {
    return
  }
  if (next.baseline) {
    // The baseline must be set first so storage never receives the in-memory All.
    starredStatusBaselineState.set(next.baseline)
    updateSettings({ showStatus: next.showStatus })
  } else {
    updateSettings({ showStatus: next.showStatus })
    starredStatusBaselineState.set(null)
  }
}
