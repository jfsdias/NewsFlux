import { Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback, useRef, useState } from "react"

import { updateEntriesStatusInBatches } from "@/apis"
import useAppData from "@/hooks/useAppData"
import { polyglotState } from "@/hooks/useLanguage"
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
import { resolveArticleListStatus } from "@/utils/article-list-status"
import { getSelectedUnreadIds } from "@/utils/article-selection"
import {
  createBulkReadFeedback,
  getBulkReadScopeLabel,
  getBulkReadSourceName,
} from "@/utils/bulk-read-feedback"
import { showBulkReadUndo } from "@/utils/bulk-read-undo-notice"
import { runEntryMutation } from "@/utils/entry-mutation-state"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"
import runSelectedReadBatches from "@/utils/selected-read-operation"

const useMarkSelectedRead = (selection) => {
  const { polyglot } = useStore(polyglotState)
  const { refreshCounts } = useAppData()
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const [isBusy, setIsBusy] = useState(false)
  const busyRef = useRef(false)

  const offerUndo = useCallback(
    (acknowledgedIds, sessionRevision, countsError, result, { scope, sourceName }) => {
      const feedback = createBulkReadFeedback({
        operation: "selected",
        status: result.status,
        acknowledgedIds,
        requestedCount: result.requestedCount,
        scope,
      })

      const partial = result.status === "partial"
      if (!partial && countsError) {
        // The stories are marked all the same: the error is told apart and the Undo stays.
        Notification.error({
          title: polyglot.t("article_selection.counts_refresh_error_scoped", {
            smart_count: acknowledgedIds.length,
            scope,
          }),
          content: countsError.message,
        })
      }
      showBulkReadUndo({
        entryIds: acknowledgedIds,
        sessionRevision,
        sourceName,
        polyglot,
        refreshCounts: async (options) => {
          const counts = await refreshCounts({ ...options, includeEntrySummary: true })
          if (counts?.error) {
            throw new Error(counts.error)
          }
        },
        message: polyglot.t(feedback.titleKey, feedback.titleParams),
        errorKey: "article_selection.undo_error",
        type: partial ? "warning" : "success",
        content: countsError?.message ?? result.error?.message,
      })
    },
    [polyglot, refreshCounts],
  )

  const markSelectedRead = useCallback(async () => {
    if (busyRef.current) {
      return { status: "busy" }
    }

    const content = contentState.get()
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
    const sessionRevision = getDataSessionRevision()
    const scopeKey = selection.getCurrentScopeKey()
    if (!selection.isSelectionMode || content.activeContent || selection.scopeKey !== scopeKey) {
      return { status: "stale" }
    }

    const entryIds = getSelectedUnreadIds(selection.selectedIds, content.entries)
    if (entryIds.length === 0) {
      return { status: "empty" }
    }

    const isCurrentSession = () => sessionRevision === getDataSessionRevision()
    const isCurrentScope = () => scopeKey === selection.getCurrentScopeKey()
    busyRef.current = true
    setIsBusy(true)
    selection.setSelectionLocked(true)

    try {
      return await runSelectedReadBatches({
        entryIds,
        sessionRevision,
        getCurrentSessionRevision: getDataSessionRevision,
        updateEntriesStatusInBatches: (ids, status, options) =>
          runEntryMutation(() => updateEntriesStatusInBatches(ids, status, options)),
        onBatchAcknowledged: (acknowledgedIds) => {
          if (!isCurrentSession() || !isCurrentScope()) {
            return
          }
          const { activeContent } = contentState.get()
          if (activeContent && acknowledgedIds.includes(activeContent.id)) {
            setActiveContent({ ...activeContent, status: "read" })
          }
          setEntries((previousEntries) =>
            reconcileEntriesAfterMarkRead(
              previousEntries,
              acknowledgedIds,
              resolveArticleListStatus(contentState.get(), settingsState.get().showStatus),
            ),
          )
          selection.removeAcknowledgedIds(acknowledgedIds, scopeKey)
        },
        onResult: async (result) => {
          if (!isCurrentSession()) {
            return
          }

          invalidateArticleList()
          let countsError = /** @type {Error | null} */ (null)
          try {
            const refreshResult = await refreshCounts({
              force: true,
              includeEntrySummary: true,
            })
            if (refreshResult?.error) {
              throw new Error(refreshResult.error)
            }
          } catch (error) {
            countsError = error instanceof Error ? error : new Error(String(error))
          }

          if (!isCurrentSession()) {
            return
          }
          invalidateArticleList()

          if (result.acknowledgedIds.length > 0) {
            offerUndo(result.acknowledgedIds, sessionRevision, countsError, result, {
              scope,
              sourceName,
            })
            if (result.status === "success" && isCurrentScope()) {
              selection.exitSelectionMode({
                restoreFocus: !contentState.get().activeContent,
              })
            }
            return
          }

          if (result.status === "failure") {
            Notification.error({
              title: polyglot.t("article_selection.read_error_scoped", { scope }),
              content: countsError?.message ?? result.error?.message,
            })
          }
        },
      })
    } finally {
      busyRef.current = false
      selection.setSelectionLocked(false)
      setIsBusy(false)
    }
  }, [categories, feeds, offerUndo, polyglot, refreshCounts, selection])

  return { isBusy, markSelectedRead }
}

export default useMarkSelectedRead
