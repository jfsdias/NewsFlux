import { computed } from "nanostores"

import { contentState } from "./contentState"
import { dataState } from "./dataState"
import { settingsState } from "./settingsState"

import resolveArticleListEmptyState from "@/utils/article-list-empty-state"

const articleListEmptyState = computed(
  [contentState, dataState, settingsState],
  (content, data, settings) =>
    resolveArticleListEmptyState({
      articleListError: content.articleListError,
      catalogLoadState: data.loadState.catalog,
      entryCount: content.entries.length,
      feedCount: data.feedsData.length,
      filterDate: content.filterDate,
      filterString: content.filterString,
      infoFrom: content.infoFrom,
      isArticleListReady: content.isArticleListReady,
      showStatus: settings.showStatus,
      starredCount: data.starredCount,
    }),
)

export default articleListEmptyState
