import { computed } from "nanostores"

import { contentState, listStatusState } from "./contentState"
import { dataState } from "./dataState"

import resolveArticleListEmptyState from "@/utils/article-list-empty-state"

const articleListEmptyState = computed(
  [contentState, dataState, listStatusState],
  (content, data, listStatus) =>
    resolveArticleListEmptyState({
      articleListError: content.articleListError,
      catalogLoadState: data.loadState.catalog,
      entryCount: content.entries.length,
      feedCount: data.feedsData.length,
      filterDate: content.filterDate,
      filterString: content.filterString,
      infoFrom: content.infoFrom,
      isArticleListReady: content.isArticleListReady,
      showStatus: listStatus,
      starredCount: data.starredCount,
    }),
)

export default articleListEmptyState
