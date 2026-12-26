import { Button, Form, Modal, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { createElement, useState } from "react"

import {
  getCategoryEntries,
  getFeedEntries,
  markEntriesAsReadInBatches,
  updateEntriesStatusInBatches,
} from "@/apis"
import { refreshCategoryFeed } from "@/apis/categories"
import useAppData from "@/hooks/useAppData"
import useCategoryOperations from "@/hooks/useCategoryOperations"
import { useFeedOperations } from "@/hooks/useFeedOperations"
import useHomePage from "@/hooks/useHomePage"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import {
  contentState,
  invalidateArticleList,
  invalidateArticleListForFeed,
  setActiveContent,
  setEntries,
} from "@/store/contentState"
import {
  feedsGroupedByIdState,
  getDataSessionRevision,
  isEntryScopeFullyVisible,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { pinnedSourcesState, settingsState, updateSettings } from "@/store/settingsState"
import { createBulkReadFeedback, getBulkReadScopeLabel } from "@/utils/bulk-read-feedback"
import { confirmDialogProps } from "@/utils/confirm-dialog"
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
import { togglePinnedSource } from "@/utils/pinned-sources"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"
import {
  isSidebarSourceListAffected,
  markSidebarSourceEntriesAsRead,
  requestSidebarMarkAllRead,
} from "@/utils/sidebar-mark-all-read"
import { dismissUndoNotice, showUndoNotice } from "@/utils/undo-notice"

export const toggleFeedPin = (feed) => {
  updateSettings({ pinnedSources: togglePinnedSource(pinnedSourcesState.get(), feed.id) })
}

const updateEntriesAsRead = (entryIds) => {
  const { activeContent } = contentState.get()
  const { showStatus } = settingsState.get()
  const markedEntryIds = new Set(entryIds)
  if (activeContent && markedEntryIds.has(activeContent.id)) {
    setActiveContent({ ...activeContent, status: "read" })
  }
  setEntries((previous) => reconcileEntriesAfterMarkRead(previous, markedEntryIds, showStatus))
}

const isCurrentListAffected = (scope, sourceId) => {
  const { infoFrom, infoId } = contentState.get()
  return isSidebarSourceListAffected({
    scope,
    sourceId,
    infoFrom,
    infoId,
    feedsByCategory: feedsGroupedByIdState.get(),
  })
}

// Feed and category actions shared by the Sidebar and the compact Sources page: edit, refresh,
// mark all as read, delete, set as home page. `containerSelector` scopes focus return after a
// modal closes. Render <SourceActionModals {...modalProps} /> once next to the list.
const useSourceActions = ({ containerSelector }) => {
  const { polyglot } = useStore(polyglotState)
  const visibleFeeds = useStore(visibleFeedsState)
  const visibleCategories = useStore(visibleCategoriesState)
  const pinnedSources = useStore(pinnedSourcesState)

  const [categoryModalVisible, setCategoryModalVisible] = useState(false)
  const [feedModalVisible, setFeedModalVisible] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedFeed, setSelectedFeed] = useState(null)
  const [focusFeedUrl, setFocusFeedUrl] = useState(false)
  const [categoryForm] = Form.useForm()
  const [feedForm] = Form.useForm()

  const {
    disableFeed,
    handleDeleteFeed,
    refreshSingleFeed,
    resumeFeed,
    retryFeedHealth,
    retryingFeedIds,
  } = useFeedOperations(true)
  const { handleDeleteCategory } = useCategoryOperations(true)

  const { refreshFeedData } = useAppData()
  const refreshCounts = useRefreshCounts()
  const {
    identityReady: homeIdentityReady,
    setTarget: setHomePageTarget,
    target: homeTarget,
    visibilityReady: homeVisibilityReady,
  } = useHomePage()
  const homePageReady = homeIdentityReady && homeVisibilityReady

  const createUndoButton = (token) =>
    createElement(
      Button,
      { className: UNDO_BUTTON_CLASS_NAME, onClick: () => void handleUndoMarkAllRead(token) },
      polyglot.t("actions.undo"),
    )

  const handleUndoMarkAllRead = async (token) => {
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
          title: polyglot.t("article_list.mark_all_as_read_error"),
        })
      },
    })
  }

  const performSidebarMarkAllAsRead = async (scope, source) => {
    const sourceId = source.id
    const scopeLabel = getBulkReadScopeLabel({
      from: scope,
      id: sourceId,
      categories: visibleCategories,
      feeds: visibleFeeds,
      polyglot,
    })
    const sessionRevision = getDataSessionRevision()
    const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
    if (operationLease === null) {
      return
    }

    const markedEntryIds = new Set()
    const isCurrentSession = () => sessionRevision === getDataSessionRevision()

    try {
      await runEntryMutation(() =>
        markSidebarSourceEntriesAsRead({
          scope,
          sourceId,
          isEntryScopeFullyVisible,
          getFeedEntries,
          getCategoryEntries,
          markEntriesAsReadInBatches,
          onBatchMarkedRead: (entryIds) => {
            for (const entryId of entryIds) {
              markedEntryIds.add(entryId)
            }
            if (isCurrentSession() && isCurrentListAffected(scope, sourceId)) {
              updateEntriesAsRead(entryIds)
            }
          },
        }),
      )

      if (!isCurrentSession()) {
        return
      }

      invalidateArticleList()
      await refreshCounts({ force: true })
      if (!isCurrentSession()) {
        return
      }

      const previousUndoToken = markAllReadUndoActions.getCurrentToken()
      markAllReadUndoActions.clear()
      if (previousUndoToken !== null) {
        dismissUndoNotice(getMarkAllReadUndoNotificationId(previousUndoToken))
      }

      const entryIds = [...markedEntryIds]
      const feedback = createBulkReadFeedback({
        operation: "markAll",
        status: "success",
        acknowledgedIds: entryIds,
        scope: scopeLabel,
      })
      if (entryIds.length > 0) {
        let token
        token = markAllReadUndoActions.replace(
          { entryIds, sessionRevision },
          {
            durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
            onExpire: () => dismissUndoNotice(getMarkAllReadUndoNotificationId(token)),
          },
        )
        showUndoNotice({
          id: getMarkAllReadUndoNotificationId(token),
          message: polyglot.t(feedback.titleKey, feedback.titleParams),
          duration: MARK_ALL_READ_UNDO_DURATION_MS,
          undoLabel: polyglot.t("actions.undo"),
          onUndo: () => void handleUndoMarkAllRead(token),
          onClose: () => markAllReadUndoActions.clear(token),
        })
      } else {
        Notification.success({
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
        })
      }
    } catch (error) {
      if (!isCurrentSession()) {
        return
      }
      console.error(`Failed to mark Sidebar ${scope} entries as read:`, error)
      invalidateArticleList()
      await refreshCounts({ force: true })
      if (isCurrentSession()) {
        const feedback = createBulkReadFeedback({
          operation: "markAll",
          status: "failure",
          acknowledgedIds: [...markedEntryIds],
          scope: scopeLabel,
          operationLabel: polyglot.t("sidebar.context_menu.mark_all_as_read"),
        })
        if (feedback.notificationType === "warning") {
          const previousUndoToken = markAllReadUndoActions.getCurrentToken()
          markAllReadUndoActions.clear()
          if (previousUndoToken !== null) {
            dismissUndoNotice(getMarkAllReadUndoNotificationId(previousUndoToken))
          }
          let token
          token = markAllReadUndoActions.replace(
            { entryIds: feedback.undoEntryIds, sessionRevision },
            {
              durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
              onExpire: () => dismissUndoNotice(getMarkAllReadUndoNotificationId(token)),
            },
          )
          Notification.warning({
            id: getMarkAllReadUndoNotificationId(token),
            className: UNDO_SNACKBAR_CLASS_NAME,
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
            duration: MARK_ALL_READ_UNDO_DURATION_MS,
            content: error.message,
            btn: createUndoButton(token),
            onClose: () => markAllReadUndoActions.clear(token),
          })
        } else {
          Notification.error({
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
            content: error.message,
          })
        }
      }
    } finally {
      markAllReadOperationCoordinator.release(operationLease)
    }
  }

  const requestSidebarMarkAllAsRead = (scope, source) =>
    requestSidebarMarkAllRead({
      scope,
      skipConfirmation: settingsState.get().skipMarkAllReadConfirmation,
      confirm: (onConfirm) =>
        Modal.confirm({
          ...confirmDialogProps,
          cancelText: polyglot.t("search.cancel"),
          okText: polyglot.t("sidebar.context_menu.mark_all_as_read"),
          title: polyglot.t("article_list.mark_all_as_read_confirm"),
          onOk: onConfirm,
        }),
      onConfirm: () => performSidebarMarkAllAsRead(scope, source),
    })

  const handleEditCategory = (category) => {
    setSelectedCategory(category)
    setCategoryModalVisible(true)
    categoryForm.setFieldsValue({
      title: category.title,
      hidden: category.hide_globally,
    })
  }

  const handleRefreshCategory = async (category) => {
    try {
      await refreshCategoryFeed(category.id)
      Notification.success({
        title: polyglot.t("sidebar.refresh_category_success"),
      })
      await refreshFeedData({ force: true }).catch((error) => {
        console.error("Failed to refresh data after category refresh:", error)
      })
    } catch {
      Notification.error({
        title: polyglot.t("sidebar.refresh_category_error"),
      })
    }
  }

  const handleMarkAllAsReadCategory = (category) =>
    requestSidebarMarkAllAsRead("category", category)

  const handleEditFeed = (feed, options) => {
    setFocusFeedUrl(options?.focusFeedUrl === true)
    setSelectedFeed(feed)
    setFeedModalVisible(true)
    feedForm.setFieldsValue({
      title: feed.title,
      categoryId: feed.category.id,
      siteUrl: feed.site_url,
      feedUrl: feed.feed_url,
      hidden: feed.hide_globally,
      disabled: feed.disabled,
      crawler: feed.crawler,
    })
  }

  const handleRefreshFeed = async (feed) => {
    if (!(await refreshSingleFeed(feed))) {
      return false
    }

    invalidateArticleListForFeed(feed)
    await refreshCounts({ force: true })
    return true
  }

  const handleMarkAllAsReadFeed = (feed) => requestSidebarMarkAllAsRead("feed", feed)

  const handleSetHomePage = (target, name) => {
    if (setHomePageTarget(target)) {
      Notification.success({
        title: polyglot.t("home_page.set_success", { name }),
      })
    }
  }

  const modalProps = {
    categoryForm,
    categoryModalVisible,
    containerSelector,
    feedForm,
    feedModalVisible,
    focusFeedUrl,
    selectedCategory,
    selectedFeed,
    setCategoryModalVisible,
    setFeedModalVisible,
  }

  return {
    disableFeed,
    handleDeleteCategory,
    handleDeleteFeed,
    handleEditCategory,
    handleEditFeed,
    handleMarkAllAsReadCategory,
    handleMarkAllAsReadFeed,
    handleRefreshCategory,
    handleRefreshFeed,
    handleSetHomePage,
    handleTogglePinFeed: toggleFeedPin,
    homePageReady,
    homeTarget,
    modalProps,
    pinnedSources,
    resumeFeed,
    retryFeedHealth,
    retryingFeedIds,
  }
}

export default useSourceActions
