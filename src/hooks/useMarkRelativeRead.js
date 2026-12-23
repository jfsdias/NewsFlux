import { Button, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { createElement, useCallback } from "react"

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
import { visibleEntriesState } from "@/store/feedTriageState"
import { settingsState } from "@/store/settingsState"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { createBulkReadFeedback, getBulkReadScopeLabel } from "@/utils/bulk-read-feedback"
import { runEntryMutation } from "@/utils/entry-mutation-state"
import {
  getMarkAllReadUndoNotificationId,
  MARK_ALL_READ_UNDO_DURATION_MS,
  markAllReadOperationCoordinator,
  markAllReadUndoActions,
  performCoordinatedMarkAllReadUndo,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "@/utils/mark-all-read-undo"
import markRelativeEntriesAsRead from "@/utils/mark-relative-read"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"
import { getRelativeUnreadTargetIds } from "@/utils/relative-read-targets"
import { dismissUndoNotice, showUndoNotice } from "@/utils/undo-notice"

const updateEntriesAsRead = (entryIds) => {
  const { activeContent } = contentState.get()
  const { showStatus } = settingsState.get()
  const markedEntryIds = new Set(entryIds)
  if (activeContent && markedEntryIds.has(activeContent.id)) {
    setActiveContent({ ...activeContent, status: "read" })
  }
  setEntries((prev) => reconcileEntriesAfterMarkRead(prev, markedEntryIds, showStatus))
}

const getListIdentity = () =>
  createArticleListRequestKey({ content: contentState.get(), settings: settingsState.get() })

// BULK-03A: marks the loaded, unread entries strictly above/below an anchor as read. The write is
// an explicit entry-ID set and Undo reuses the shared one-shot Mark All Undo store/coordinator.
const useMarkRelativeRead = () => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const refreshCounts = useRefreshCounts()

  const handleUndo = useCallback(
    async (token) => {
      await performCoordinatedMarkAllReadUndo({
        token,
        getCurrentSessionRevision: getDataSessionRevision,
        updateEntriesStatusInBatches,
        refreshCounts,
        invalidateArticleList,
        onConsume: (consumedToken) =>
          dismissUndoNotice(getMarkAllReadUndoNotificationId(consumedToken)),
        onError: () => {
          Notification.error({
            title: polyglot.t("article_list.mark_relative_as_read_error"),
          })
        },
      })
    },
    [polyglot, refreshCounts],
  )

  const offerUndo = useCallback(
    ({ acknowledgedIds, content, feedback, sessionRevision }) => {
      const previousUndoToken = markAllReadUndoActions.getCurrentToken()
      markAllReadUndoActions.clear()
      if (previousUndoToken !== null) {
        dismissUndoNotice(getMarkAllReadUndoNotificationId(previousUndoToken))
      }

      let token
      token = markAllReadUndoActions.replace(
        { entryIds: acknowledgedIds, sessionRevision },
        {
          durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
          onExpire: () => dismissUndoNotice(getMarkAllReadUndoNotificationId(token)),
        },
      )
      const notification = {
        id: getMarkAllReadUndoNotificationId(token),
        className: UNDO_SNACKBAR_CLASS_NAME,
        duration: MARK_ALL_READ_UNDO_DURATION_MS,
        btn: createElement(
          Button,
          { className: UNDO_BUTTON_CLASS_NAME, onClick: () => void handleUndo(token) },
          polyglot.t("actions.undo"),
        ),
        onClose: () => markAllReadUndoActions.clear(token),
      }
      if (feedback.notificationType === "warning") {
        // A warning with an error text to read stays an Arco notice with its Undo, unchanged.
        Notification.warning({
          ...notification,
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
          ...(content && { content }),
        })
      } else {
        showUndoNotice({
          id: getMarkAllReadUndoNotificationId(token),
          message: polyglot.t(feedback.titleKey, feedback.titleParams),
          duration: MARK_ALL_READ_UNDO_DURATION_MS,
          undoLabel: polyglot.t("actions.undo"),
          onUndo: () => void handleUndo(token),
          onClose: () => markAllReadUndoActions.clear(token),
        })
      }
    },
    [handleUndo, polyglot],
  )

  return useCallback(
    async (anchorId, direction) => {
      const content = contentState.get()
      const targetIds = getRelativeUnreadTargetIds(visibleEntriesState.get(), anchorId, direction)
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
      const directionLabel = polyglot.t(`article_list.bulk_read_direction_${direction}`)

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
            feedback: createBulkReadFeedback({
              operation: "relative",
              status: result.status,
              acknowledgedIds: result.acknowledgedIds,
              requestedCount: result.requestedCount,
              scope,
              direction: directionLabel,
            }),
            sessionRevision,
          })
          return
        }

        console.error("Failed to mark relative articles as read:", result.error)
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
            feedback: createBulkReadFeedback({
              operation: "relative",
              status: result.status,
              acknowledgedIds: result.acknowledgedIds,
              requestedCount: result.requestedCount,
              scope,
              direction: directionLabel,
            }),
            sessionRevision,
          })
        } else {
          Notification.error({
            title: polyglot.t("article_list.mark_relative_as_read_error_scoped", {
              scope,
              direction: directionLabel,
            }),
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

export default useMarkRelativeRead
