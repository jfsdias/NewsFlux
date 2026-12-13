import { computed } from "nanostores"

import { contentState } from "./contentState"
import { dataState } from "./dataState"
import { articleListRequestSettingsState } from "./settingsState"

import createArticleListSnapshotIdentity from "@/utils/article-list-snapshot-identity"

// Where the article list is in loading, for controls that act on the loaded entries:
// "loading" (first load of this view, or waiting for it), "error" (the load failed and there is
// nothing current to show), "ready" (entries or an empty state are shown, a stale-refresh error
// included).
const articleListLoadPhaseState = computed(
  [contentState, dataState, articleListRequestSettingsState],
  (content, data, settings) => {
    const identity = createArticleListSnapshotIdentity({
      content,
      settings,
      info: { from: content.infoFrom, id: content.infoId },
      sessionRevision: data.sessionRevision,
    })
    const hasCurrentSnapshot = identity !== null && content.articleListSnapshotIdentity === identity
    if (hasCurrentSnapshot) {
      return "ready"
    }
    if (!content.isArticleListReady) {
      return "loading"
    }
    return content.articleListError ? "error" : "ready"
  },
)

export default articleListLoadPhaseState
