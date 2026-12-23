import { computed } from "nanostores"

import {
  catalogFeedsByIdState,
  globallyHiddenFeedIdsState,
  visibleCategoriesState,
} from "@/store/dataState"
import { panoramaScopesState, settingsState } from "@/store/settingsState"
import { selectStore } from "@/utils/nanostores"
import { panoramaScopeByFeed } from "@/utils/panorama-scopes"

const showHiddenFeedsState = selectStore(settingsState, ({ showHiddenFeeds }) => showHiddenFeeds)

// The feeds the Home panorama band knows: the catalog, minus the globally hidden ones unless they
// are shown. These do not change with the unread counters, so counting does not regroup.
export const panoramaFeedsByIdState = computed(
  [catalogFeedsByIdState, globallyHiddenFeedIdsState, showHiddenFeedsState],
  (catalogFeedsById, hiddenFeedIds, showHiddenFeeds) =>
    new Map(
      [...catalogFeedsById].filter(([, feed]) => showHiddenFeeds || !hiddenFeedIds.has(feed.id)),
    ),
)

/** Feed id -> local, national or world, or null while no folder is marked. */
export const panoramaScopeByFeedState = computed(
  [panoramaFeedsByIdState, panoramaScopesState],
  panoramaScopeByFeed,
)

/** The folders the reader can mark: the visible ones that have sources. */
export const panoramaFoldersState = computed(visibleCategoriesState, (categories) =>
  categories.filter(({ feedCount }) => feedCount > 0),
)
