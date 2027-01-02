// eslint-disable-next-line import/extensions -- Node ESM tests require the explicit extension.
import { resolveArticleListStatus } from "./article-list-status.js"

const articleListContentKeyFields = [
  "articleListRevision",
  "filterDate",
  "filterString",
  "infoFrom",
  "infoId",
  "searchStatus",
]

const articleListSettingsKeyFields = [
  "orderBy",
  "orderDirection",
  "pageSize",
  "removeDuplicates",
  "showHiddenFeeds",
  "showStatus",
]

const pickFields = (source, fields) => {
  const picked = {}

  for (const field of fields) {
    picked[field] = source[field]
  }

  return picked
}

/**
 * @param {{ content: Object, settings: Object, info?: { from: string, id: string | null } | null, sessionRevision: number }} options
 */
const createArticleListRequestKey = ({ content, settings, info, sessionRevision }) => {
  const contentKey = pickFields(content, articleListContentKeyFields)
  const settingsKey = pickFields(settings, articleListSettingsKeyFields)
  // The list asks with the status of the list now: a search has one of its own.
  settingsKey.showStatus = resolveArticleListStatus(contentKey, settings.showStatus)

  if (info) {
    contentKey.infoFrom = info.from
    contentKey.infoId = info.id
  }
  if (contentKey.infoFrom === "home") {
    return JSON.stringify({
      articleListRevision: contentKey.articleListRevision,
      infoFrom: contentKey.infoFrom,
      infoId: contentKey.infoId,
      pageSize: settings.pageSize,
      showHiddenFeeds: settings.showHiddenFeeds,
      sessionRevision,
    })
  }

  if (["starred", "history"].includes(contentKey.infoFrom)) {
    settingsKey.orderBy = null
    settingsKey.removeDuplicates = null
  }
  if (contentKey.infoFrom === "feed") {
    settingsKey.showHiddenFeeds = null
  }

  return JSON.stringify({ ...contentKey, ...settingsKey })
}

export default createArticleListRequestKey
