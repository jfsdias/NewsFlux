import { Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback } from "react"

import { updateEntriesStatusInBatches } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import {
  contentState,
  invalidateArticleList,
  setActiveContent,
  setEntries,
} from "@/store/contentState"
import {
  getDataSessionRevision,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { resolveArticleListStatus } from "@/utils/article-list-status"
import {
  createBulkReadFeedback,
  getBulkReadScopeLabel,
  getBulkReadSourceName,
} from "@/utils/bulk-read-feedback"
import { showBulkReadUndo } from "@/utils/bulk-read-undo-notice"
import { runEntryMutation } from "@/utils/entry-mutation-state"
import { markAllReadOperationCoordinator } from "@/utils/mark-all-read-undo"
import markRelativeEntriesAsRead from "@/utils/mark-relative-read"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"

const updateEntriesAsRead = (entryIds) => {
  const content = contentState.get()
  const { activeContent } = content
  // What the list keeps after a mark follows the status of the list now, not always the saved one.
  const showStatus = resolveArticleListStatus(content, settingsState.get().showStatus)
  const markedEntryIds = new Set(entryIds)
  if (activeContent && markedEntryIds.has(activeContent.id)) {
    setActiveContent({ ...activeContent, status: "read" })
  }
  setEntries((prev) => reconcileEntriesAfterMarkRead(prev, markedEntryIds, showStatus))
}

const getListIdentity = () =>
  createArticleListRequestKey({
    content: contentState.get(),
    settings: settingsState.get(),
    sessionRevision: getDataSessionRevision(),
  })

/**
 * Marks some loaded stories as read: an explicit set of ids, reported and undone together. A mark
 * that succeeds has the lasting Undo of every bulk mark (showBulkReadUndo). `direction`
 * ("above" | "below") says where they stand from the story the reader chose, when it was one that
 * set them apart.
 */
const useMarkIdsRead = () => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const refreshCounts = useRefreshCounts()

  const offerUndo = useCallback(
    /**
     * @param {{ acknowledgedIds: Array<string | number>, content?: string,
     *   feedback: { notificationType: string, titleKey: string, titleParams: Object },
     *   sessionRevision: number, sourceName: string }} options
     */
    ({ acknowledgedIds, content, feedback, sessionRevision, sourceName }) => {
      showBulkReadUndo({
        sourceName,
        entryIds: acknowledgedIds,
        sessionRevision,
        polyglot,
        refreshCounts,
        content,
        message: polyglot.t(feedback.titleKey, feedback.titleParams),
        errorKey: "article_list.mark_relative_as_read_error",
        type: feedback.notificationType,
      })
    },
    [polyglot, refreshCounts],
  )

  return useCallback(
    async (targetIds, direction = "") => {
      const content = contentState.get()
      if (targetIds.length === 0) {
        return
      }
      const scope = getBulkReadScopeLabel({
        from: content.infoFrom,
        id: content.infoId,
        isFiltered: hasArticleListFilters(content),
        categories,
        feeds,
        polyglot,
      })
      const sourceName = getBulkReadSourceName({
        from: content.infoFrom,
        id: content.infoId,
        categories,
        feeds,
        polyglot,
      })
      const feedbackFor = ({ acknowledgedIds, requestedCount, status }) =>
        createBulkReadFeedback({
          operation: direction ? "relative" : "listed",
          status,
          acknowledgedIds,
          requestedCount,
          scope,
          direction: direction && polyglot.t(`article_list.bulk_read_direction_${direction}`),
        })

      const sessionRevision = getDataSessionRevision()
      const listIdentity = getListIdentity()
      const isCurrentSession = () => sessionRevision === getDataSessionRevision()
      const isCurrentList = () => isCurrentSession() && listIdentity === getListIdentity()

      const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
      if (operationLease === null) {
        return
      }

      try {
        const result = await runEntryMutation(() =>
          markRelativeEntriesAsRead({
            entryIds: targetIds,
            sessionRevision,
            updateEntriesStatusInBatches,
            onBatchAcknowledged: (entryIds) => {
              if (isCurrentList()) {
                updateEntriesAsRead(entryIds)
              }
            },
          }),
        )

        if (!isCurrentSession()) {
          return
        }

        if (result.acknowledgedIds.length > 0) {
          await refreshCounts({ force: true })
          if (!isCurrentSession()) {
            return
          }
        }

        if (result.status === "success") {
          offerUndo({
            acknowledgedIds: result.acknowledgedIds,
            feedback: feedbackFor(result),
            sessionRevision,
            sourceName,
          })
          return
        }

        console.error("Failed to mark articles as read:", result.error)
        if (result.acknowledgedIds.length === 0) {
          await refreshCounts({ force: true })
        }
        if (isCurrentList()) {
          invalidateArticleList()
        }
        if (!isCurrentSession()) {
          return
        }

        if (result.status === "partial") {
          offerUndo({
            acknowledgedIds: result.acknowledgedIds,
            content: result.error?.message,
            feedback: feedbackFor(result),
            sessionRevision,
            sourceName,
          })
        } else {
          const { titleKey, titleParams } = feedbackFor(result)
          Notification.error({
            title: polyglot.t(titleKey, titleParams),
            content: result.error?.message,
          })
        }
      } finally {
        markAllReadOperationCoordinator.release(operationLease)
      }
    },
    [categories, feeds, offerUndo, polyglot, refreshCounts],
  )
}

export default useMarkIdsRead
