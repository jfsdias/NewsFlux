import { Button, Dropdown, Menu, Modal, Notification, Popconfirm } from "@arco-design/web-react"
import { IconCheck, IconClockCircle, IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"

import { markEntriesAsReadInBatches, updateEntriesStatusInBatches } from "@/apis"
import ArticleStatusFilter from "@/components/Article/ArticleStatusFilter"
import AccessibleModal from "@/components/ui/AccessibleModal"
import CustomTooltip from "@/components/ui/CustomTooltip"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import useWindowClass from "@/hooks/useWindowClass"
import articleListEmptyState from "@/store/articleListEmptyState"
import articleListLoadPhaseState from "@/store/articleListLoadPhaseState"
import {
  contentState,
  invalidateArticleList,
  setActiveContent,
  setEntries,
  setTotal,
} from "@/store/contentState"
import {
  getDataSessionRevision,
  isEntryScopeFullyVisible,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import { listRailButtonsState, settingsState, updateSettings } from "@/store/settingsState"
import {
  AGE_BASED_READ_PRESETS,
  getAgeReadConfirmationBoundaries,
  markAgeBasedUnreadEntriesAsRead,
} from "@/utils/age-based-mark-read"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { createBulkReadFeedback, getBulkReadScopeLabel } from "@/utils/bulk-read-feedback"
import { confirmDialogProps } from "@/utils/confirm-dialog"
import { get24HoursAgoTimestamp } from "@/utils/date"
import { runEntryMutation } from "@/utils/entry-mutation-state"
import { resolveListRailVisibleButtons } from "@/utils/list-rail-buttons"
import {
  getMarkAllReadUndoNotificationId,
  MARK_ALL_READ_UNDO_DURATION_MS,
  markAllReadOperationCoordinator,
  markAllReadUndoActions,
  performCoordinatedMarkAllReadUndo,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "@/utils/mark-all-read-undo"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"
import { getNextUnreadSource } from "@/utils/source-navigation"
import { dismissUndoNotice, showUndoNotice } from "@/utils/undo-notice"
import "./FooterPanel.css"

const updateEntriesAsRead = (entryIds) => {
  const { activeContent } = contentState.get()
  const { showStatus } = settingsState.get()
  const markedEntryIds = new Set(entryIds)
  if (activeContent && markedEntryIds.has(activeContent.id)) {
    setActiveContent({ ...activeContent, status: "read" })
  }
  setEntries((prev) => reconcileEntriesAfterMarkRead(prev, markedEntryIds, showStatus))
}

const MarkAllReadButton = ({ disabled, from, hidden = false, loading, onConfirm }) => {
  const { polyglot } = useStore(polyglotState)
  const { skipMarkAllReadConfirmation } = useStore(settingsState, {
    keys: ["skipMarkAllReadConfirmation"],
  })

  const isHidden = hidden || from === "history"
  const markAllReadLabel = polyglot.t("article_list.mark_all_as_read_tooltip")
  const [confirmVisible, setConfirmVisible] = useState(false)
  if (isHidden) {
    return null
  }
  const button = (
    <CustomTooltip mini content={markAllReadLabel}>
      <span className="footer-button-slot">
        <Button
          aria-busy={loading}
          aria-expanded={skipMarkAllReadConfirmation ? undefined : confirmVisible}
          aria-label={markAllReadLabel}
          className="mark-all-read-action nf-glass-control list-rail-button"
          disabled={disabled || loading}
          icon={<IconCheck aria-hidden="true" />}
          loading={loading}
          shape="circle"
          onClick={skipMarkAllReadConfirmation ? onConfirm : undefined}
        />
      </span>
    </CustomTooltip>
  )

  const confirmationWrappedButton = skipMarkAllReadConfirmation ? (
    button
  ) : (
    <Popconfirm
      autoFocus
      focusLock
      cancelText={polyglot.t("search.cancel")}
      className="mark-all-read-popconfirm"
      disabled={disabled || loading}
      okText={polyglot.t("sidebar.context_menu.mark_all_as_read")}
      popupVisible={confirmVisible}
      title={polyglot.t("article_list.mark_all_as_read_confirm")}
      triggerProps={{
        boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
      }}
      onOk={onConfirm}
      onVisibleChange={setConfirmVisible}
    >
      {button}
    </Popconfirm>
  )
  return confirmationWrappedButton
}

const FooterPanel = ({
  agePresetDays,
  getEntries,
  info,
  refreshArticleList,
  bulkOperationsDisabled = false,
  // Rail windows: Content renders the panel inside the list's control rail, as round buttons.
  rail = false,
  onAgePresetDaysChange: setAgePresetDays,
  onMarkAllActionChange,
  onMarkAllReadJumpPendingChange,
}) => {
  const { from: source, id: sourceId } = info
  const { isArticleListReady } = useStore(contentState, { keys: ["isArticleListReady"] })
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const { isCompact } = useWindowClass()
  // Mark all as read acts on a loaded list: not on a failed or still-loading first load.
  const listLoadPhase = useStore(articleListLoadPhaseState)
  const isListLoaded = listLoadPhase === "ready"
  const [markingAllRead, setMarkingAllRead] = useState(false)
  const markingAllReadRef = useRef(false)
  const [markingOlderRead, setMarkingOlderRead] = useState(false)
  const markingOlderReadRef = useRef(false)
  const [ageMenuVisible, setAgeMenuVisible] = useState(false)
  const ageMenuTriggerRef = useRef(null)
  const listScopeRef = useRef({ from: source, id: sourceId })

  useEffect(() => {
    if (!ageMenuVisible) {
      return
    }

    const handleAgeMenuEscape = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return
      }

      event.preventDefault()
      setAgeMenuVisible(false)
      requestAnimationFrame(() => ageMenuTriggerRef.current?.focus({ preventScroll: true }))
    }

    document.addEventListener("keydown", handleAgeMenuEscape)
    return () => document.removeEventListener("keydown", handleAgeMenuEscape)
  }, [ageMenuVisible])

  useEffect(() => {
    if (
      listScopeRef.current.from !== source ||
      String(listScopeRef.current.id ?? "") !== String(sourceId ?? "")
    ) {
      onMarkAllReadJumpPendingChange?.(null)
    }
    listScopeRef.current = { from: source, id: sourceId }
  }, [onMarkAllReadJumpPendingChange, source, sourceId])
  const { markAllReadJumpToNext, showStatus } = useStore(settingsState, {
    keys: ["markAllReadJumpToNext", "showStatus"],
  })
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const refreshCounts = useRefreshCounts()
  const navigate = useNavigate()
  const refreshLabel = polyglot.t("article_list.refresh_tooltip")
  const getCurrentListIdentity = () => {
    const { from, id } = listScopeRef.current
    const content = { ...contentState.get(), infoFrom: from, infoId: id }
    return createArticleListRequestKey({
      content,
      settings: settingsState.get(),
      info: { from, id },
      sessionRevision: getDataSessionRevision(),
    })
  }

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

  const handleUndoOlderRead = async (token) => {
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
          title: polyglot.t("article_list.mark_older_as_read_error"),
        })
      },
    })
  }

  const jumpToNext = () => {
    const next = getNextUnreadSource({ type: source, id: sourceId }, categories, feeds)
    if (next) {
      navigate(`/${next.type}/${next.id}`)
      return true
    }
    return false
  }

  const handleMarkAllAsRead = async () => {
    if (
      markingAllReadRef.current ||
      !contentState.get().isArticleListReady ||
      source === "history"
    ) {
      return
    }

    const content = { ...contentState.get(), infoFrom: source, infoId: sourceId }
    const scopeLabel = getBulkReadScopeLabel({
      from: source,
      id: sourceId,
      isFiltered: hasArticleListFilters(content),
      categories,
      feeds,
      polyglot,
    })
    const settings = settingsState.get()
    const sessionRevision = getDataSessionRevision()
    const markedEntryIds = new Set()
    const requestKey = getCurrentListIdentity()
    const filteredUnreadQuery = settings.showStatus === "unread" && hasArticleListFilters(content)
    let jumpedToNext = false
    const isCurrentSession = () => sessionRevision === getDataSessionRevision()
    const isCurrentList = () => isCurrentSession() && requestKey === getCurrentListIdentity()
    const starred = ["feed", "category"].includes(source) && settings.showStatus === "starred"
    const scope = ["feed", "category"].includes(source) ? source : "global"
    const filterParams = {
      filterDate: source === "today" ? null : content.filterDate,
      globally_visible: !isEntryScopeFullyVisible(scope, sourceId),
      order: source === "starred" ? "changed_at" : settings.orderBy,
      direction: settings.orderDirection,
      ...(content.filterString && { search: content.filterString }),
      ...(source === "today" && { published_after: get24HoursAgoTimestamp() }),
    }

    const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
    if (operationLease === null) {
      return
    }

    markingAllReadRef.current = true
    setMarkingAllRead(true)
    if (
      markAllReadJumpToNext &&
      ["feed", "category"].includes(source) &&
      settings.showStatus === "unread" &&
      content.entries.length > 0
    ) {
      onMarkAllReadJumpPendingChange?.(getCurrentListIdentity())
    }
    try {
      await runEntryMutation(() => {
        return markEntriesAsReadInBatches(
          (status, options) => getEntries(status, starred, options),
          {
            filterParams,
            onBatchMarkedRead: (entryIds) => {
              const newlyAcknowledgedIds = new Set()
              for (const entryId of entryIds) {
                if (!markedEntryIds.has(entryId)) {
                  newlyAcknowledgedIds.add(entryId)
                }
                markedEntryIds.add(entryId)
              }
              if (isCurrentList()) {
                updateEntriesAsRead(entryIds)
                if (filteredUnreadQuery && newlyAcknowledgedIds.size > 0) {
                  setTotal((total) => Math.max(0, total - newlyAcknowledgedIds.size))
                }
              }
            },
          },
        )
      })

      if (!isCurrentSession()) {
        return
      }
      await refreshCounts({ force: true })
      if (!isCurrentSession()) {
        return
      }

      const previousUndoToken = markAllReadUndoActions.getCurrentToken()
      markAllReadUndoActions.clear()
      if (previousUndoToken !== null) {
        dismissUndoNotice(getMarkAllReadUndoNotificationId(previousUndoToken))
      }
      const undoEntryIds = [...markedEntryIds]
      const feedback = createBulkReadFeedback({
        operation: "markAll",
        status: "success",
        acknowledgedIds: undoEntryIds,
        scope: scopeLabel,
      })
      if (undoEntryIds.length > 0) {
        let token
        token = markAllReadUndoActions.replace(
          { entryIds: undoEntryIds, sessionRevision },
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
      if (markAllReadJumpToNext && isCurrentList()) {
        jumpedToNext = jumpToNext()
      }
    } catch (error) {
      onMarkAllReadJumpPendingChange?.(null)
      if (!isCurrentSession()) {
        return
      }
      console.error("Failed to mark all as read:", error)
      if (isCurrentList()) {
        await refreshArticleList()
      }
      await refreshCounts({ force: true })
      if (isCurrentSession()) {
        const acknowledgedIds = [...markedEntryIds]
        const feedback = createBulkReadFeedback({
          operation: "markAll",
          status: "failure",
          acknowledgedIds,
          scope: scopeLabel,
          operationLabel: polyglot.t("article_list.mark_all_as_read_tooltip"),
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
            btn: (
              <Button
                className={UNDO_BUTTON_CLASS_NAME}
                onClick={() => void handleUndoMarkAllRead(token)}
              >
                {polyglot.t("actions.undo")}
              </Button>
            ),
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
      if (!jumpedToNext) {
        onMarkAllReadJumpPendingChange?.(null)
      }
      markAllReadOperationCoordinator.release(operationLease)
      markingAllReadRef.current = false
      setMarkingAllRead(false)
    }
  }

  const handleConfirmOlderRead = async () => {
    const ageDays = agePresetDays
    const { from: confirmedSource, id: confirmedSourceId } = listScopeRef.current
    if (
      !ageDays ||
      markingOlderReadRef.current ||
      markingAllReadRef.current ||
      !contentState.get().isArticleListReady ||
      confirmedSource === "history"
    ) {
      setAgePresetDays(null)
      return
    }

    const confirmedAtMs = Date.now()
    const { cutoff, publishedAfter } = getAgeReadConfirmationBoundaries(
      ageDays,
      confirmedSource,
      confirmedAtMs,
    )
    const content = { ...contentState.get(), infoFrom: confirmedSource, infoId: confirmedSourceId }
    const settings = settingsState.get()
    const sessionRevision = getDataSessionRevision()
    const requestKey = getCurrentListIdentity()
    const isCurrentSession = () => sessionRevision === getDataSessionRevision()
    const isCurrentList = () => isCurrentSession() && requestKey === getCurrentListIdentity()
    const starred =
      ["feed", "category"].includes(confirmedSource) && settings.showStatus === "starred"
    const scope = ["feed", "category"].includes(confirmedSource) ? confirmedSource : "global"
    const filterParams = {
      filterDate: confirmedSource === "today" ? null : content.filterDate,
      globally_visible: !isEntryScopeFullyVisible(scope, confirmedSourceId),
      order: confirmedSource === "starred" ? "changed_at" : settings.orderBy,
      direction: settings.orderDirection,
      ...(content.filterString && { search: content.filterString }),
      ...(confirmedSource === "today" && { published_after: publishedAfter }),
    }

    const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
    if (operationLease === null) {
      setAgePresetDays(null)
      return
    }

    markingOlderReadRef.current = true
    setMarkingOlderRead(true)
    try {
      // Reuse the confirmation-time boundaries throughout discovery and mutation.
      const result = await runEntryMutation(() =>
        markAgeBasedUnreadEntriesAsRead({
          cutoff,
          fetchEntries: (status, options) => getEntries(status, starred, options),
          filterParams,
          getSessionRevision: getDataSessionRevision,
          isCurrentList,
          sessionRevision,
          updateEntriesStatusInBatches,
          onBatchAcknowledged: (entryIds) => {
            if (isCurrentList()) {
              updateEntriesAsRead(entryIds)
            }
          },
        }),
      )

      if (!isCurrentSession() || result.status === "stale") {
        return
      }
      if (result.status === "empty") {
        return
      }

      await refreshCounts({ force: true })
      if (!isCurrentSession()) {
        return
      }
      if (isCurrentList()) {
        invalidateArticleList()
      }

      if (result.status === "success" || result.status === "partial") {
        const scopeLabel = getBulkReadScopeLabel({
          from: confirmedSource,
          id: confirmedSourceId,
          isFiltered: hasArticleListFilters(content),
          categories,
          feeds,
          polyglot,
        })
        const previousUndoToken = markAllReadUndoActions.getCurrentToken()
        markAllReadUndoActions.clear()
        if (previousUndoToken !== null) {
          dismissUndoNotice(getMarkAllReadUndoNotificationId(previousUndoToken))
        }

        let token
        token = markAllReadUndoActions.replace(
          { entryIds: result.acknowledgedIds, sessionRevision },
          {
            durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
            onExpire: () => dismissUndoNotice(getMarkAllReadUndoNotificationId(token)),
          },
        )
        const notification = {
          id: getMarkAllReadUndoNotificationId(token),
          className: UNDO_SNACKBAR_CLASS_NAME,
          duration: MARK_ALL_READ_UNDO_DURATION_MS,
          btn: (
            <Button
              className={UNDO_BUTTON_CLASS_NAME}
              onClick={() => void handleUndoOlderRead(token)}
            >
              {polyglot.t("actions.undo")}
            </Button>
          ),
          onClose: () => markAllReadUndoActions.clear(token),
        }

        const feedback = createBulkReadFeedback({
          operation: "older",
          status: result.status,
          acknowledgedIds: result.acknowledgedIds,
          requestedCount: result.requestedCount,
          scope: scopeLabel,
        })
        if (result.status === "partial") {
          // A warning with an error text to read stays an Arco notice with its Undo, unchanged.
          Notification.warning({
            ...notification,
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
          })
        } else {
          showUndoNotice({
            id: getMarkAllReadUndoNotificationId(token),
            message: polyglot.t(feedback.titleKey, feedback.titleParams),
            duration: MARK_ALL_READ_UNDO_DURATION_MS,
            undoLabel: polyglot.t("actions.undo"),
            onUndo: () => void handleUndoOlderRead(token),
            onClose: () => markAllReadUndoActions.clear(token),
          })
        }
      } else {
        console.error("Failed to mark older articles as read:", result.error)
        const scopeLabel = getBulkReadScopeLabel({
          from: confirmedSource,
          id: confirmedSourceId,
          isFiltered: hasArticleListFilters(content),
          categories,
          feeds,
          polyglot,
        })
        const feedback = createBulkReadFeedback({
          operation: "older",
          status: "failure",
          acknowledgedIds: result.acknowledgedIds,
          requestedCount: result.requestedCount,
          scope: scopeLabel,
        })
        Notification.error({
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
          content: result.error?.message,
        })
      }
    } finally {
      markAllReadOperationCoordinator.release(operationLease)
      markingOlderReadRef.current = false
      setMarkingOlderRead(false)
      setAgePresetDays(null)
    }
  }

  const getAgePresetLabel = (days) =>
    polyglot.t("article_list.mark_older_as_read_preset", {
      age: polyglot.t("date.days", days),
    })

  const markOlderReadLabel = polyglot.t("article_list.mark_older_as_read_tooltip")
  const agePresetTitle =
    agePresetDays === null ? markOlderReadLabel : getAgePresetLabel(agePresetDays)
  const agePresetMenu = (
    <Menu
      onClickMenuItem={(key) => {
        setAgeMenuVisible(false)
        setAgePresetDays(Number(key))
      }}
    >
      {AGE_BASED_READ_PRESETS.map((days) => (
        <Menu.Item key={days}>{getAgePresetLabel(days)}</Menu.Item>
      ))}
    </Menu>
  )

  useEffect(() => {
    if (showStatus === "starred" && ["all", "today", "starred"].includes(source)) {
      updateSettings({ showStatus: "all" })
    }
  }, [source, showStatus])

  // Phones: the list's More menu runs Mark all as read, with the question the sidebar asks.
  const { skipMarkAllReadConfirmation } = useStore(settingsState, {
    keys: ["skipMarkAllReadConfirmation"],
  })
  const isListEmpty = useStore(articleListEmptyState)?.phase === "empty"
  const markAllUnavailable =
    isListEmpty ||
    !isArticleListReady ||
    !isListLoaded ||
    bulkOperationsDisabled ||
    markingAllRead ||
    source === "history"
  const confirmDialogRef = useRef(null)
  const markAllActionRef = useRef(null)
  useLayoutEffect(() => {
    markAllActionRef.current = () => {
      if (skipMarkAllReadConfirmation) {
        void handleMarkAllAsRead()
        return
      }
      confirmDialogRef.current = Modal.confirm({
        ...confirmDialogProps,
        cancelText: polyglot.t("search.cancel"),
        okText: polyglot.t("sidebar.context_menu.mark_all_as_read"),
        title: polyglot.t("article_list.mark_all_as_read_confirm"),
        onOk: () => {
          void handleMarkAllAsRead()
        },
      })
    }
  })
  useLayoutEffect(() => {
    onMarkAllActionChange?.(markAllUnavailable ? null : { run: () => markAllActionRef.current?.() })
    return () => onMarkAllActionChange?.(null)
  }, [markAllUnavailable, onMarkAllActionChange])
  // The question belongs to one list: it goes when the reader leaves that list.
  useEffect(() => () => confirmDialogRef.current?.close(), [source, sourceId])

  const isRail = rail
  // Rail windows: the owner chooses which buttons stay (Settings > Appearance > List buttons);
  // the hidden ones move to the rail's More (rendered by SearchAndSortBar). A button that does
  // not apply today (older / mark all on History) appears neither in the rail nor in More.
  const listRailButtons = useStore(listRailButtonsState)
  const chosenRailButtons = isRail ? new Set(resolveListRailVisibleButtons(listRailButtons)) : null
  const showRailOlder = !isRail || chosenRailButtons.has("older")
  const showRailRefresh = !isRail || chosenRailButtons.has("refresh")
  const showRailMarkAll = !isRail || chosenRailButtons.has("mark-all")
  const isOlderReadDisabled =
    !isArticleListReady || markingAllRead || markingOlderRead || bulkOperationsDisabled
  const controls = (
    <>
      {!isCompact && source !== "history" && showRailOlder && (
        <Dropdown
          disabled={isOlderReadDisabled}
          droplist={agePresetMenu}
          popupVisible={ageMenuVisible}
          position={isRail ? "left" : "bottom"}
          trigger="click"
          onVisibleChange={setAgeMenuVisible}
        >
          <CustomTooltip mini content={markOlderReadLabel}>
            <span className="footer-button-slot">
              <Button
                ref={ageMenuTriggerRef}
                aria-expanded={ageMenuVisible}
                aria-haspopup="menu"
                aria-label={markOlderReadLabel}
                className="nf-glass-control mark-older-read-trigger list-rail-button"
                disabled={isOlderReadDisabled}
                icon={<IconClockCircle aria-hidden="true" />}
                loading={markingOlderRead}
                shape="circle"
                size="small"
              />
            </span>
          </CustomTooltip>
        </Dropdown>
      )}
      {!isCompact && showRailRefresh && (
        <CustomTooltip mini content={refreshLabel}>
          <Button
            aria-label={refreshLabel}
            className="nf-glass-control list-rail-button"
            icon={<IconRefresh aria-hidden="true" />}
            loading={!isArticleListReady}
            shape="circle"
            onClick={refreshArticleList}
          />
        </CustomTooltip>
      )}
      <MarkAllReadButton
        disabled={!isArticleListReady || !isListLoaded || bulkOperationsDisabled}
        from={source}
        hidden={Boolean(activeContent) || !showRailMarkAll}
        loading={markingAllRead}
        onConfirm={handleMarkAllAsRead}
      />
    </>
  )
  // A rail group with no button at all disappears (no separator line above an empty group).
  const railHasAnyButton =
    (source !== "history" && showRailOlder) ||
    showRailRefresh ||
    (source !== "history" && showRailMarkAll && !activeContent)

  if (isRail && !railHasAnyButton) {
    return null
  }

  return (
    <div className={isRail ? "entry-panel entry-panel-rail" : "entry-panel"}>
      {isRail && controls}
      {!isRail && !isCompact && source !== "history" && (
        <Dropdown
          disabled={isOlderReadDisabled}
          droplist={agePresetMenu}
          popupVisible={ageMenuVisible}
          trigger="click"
          onVisibleChange={setAgeMenuVisible}
        >
          <CustomTooltip mini content={markOlderReadLabel}>
            <span className="footer-button-slot">
              <Button
                ref={ageMenuTriggerRef}
                aria-expanded={ageMenuVisible}
                aria-haspopup="menu"
                aria-label={markOlderReadLabel}
                className="nf-glass-control mark-older-read-trigger"
                disabled={isOlderReadDisabled}
                icon={<IconClockCircle aria-hidden="true" />}
                loading={markingOlderRead}
                shape="circle"
                size="small"
              />
            </span>
          </CustomTooltip>
        </Dropdown>
      )}
      {!isRail && !isCompact && <ArticleStatusFilter source={source} />}
      {!isRail && !isCompact && (
        <CustomTooltip mini content={refreshLabel}>
          <Button
            aria-label={refreshLabel}
            className="nf-glass-control"
            icon={<IconRefresh aria-hidden="true" />}
            loading={!isArticleListReady}
            shape="circle"
            onClick={refreshArticleList}
          />
        </CustomTooltip>
      )}
      <AccessibleModal
        className="mark-older-read-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: agePresetTitle })}
        confirmLoading={markingOlderRead}
        dialogLabel={agePresetTitle}
        fallbackFocusSelector=".mark-older-read-trigger"
        title={agePresetTitle}
        visible={agePresetDays !== null}
        onCancel={() => setAgePresetDays(null)}
        onOk={handleConfirmOlderRead}
      >
        <p>
          {agePresetDays === null
            ? markOlderReadLabel
            : polyglot.t("article_list.mark_older_as_read_confirm", {
                age: polyglot.t("date.days", agePresetDays),
              })}
        </p>
      </AccessibleModal>
    </div>
  )
}

export default FooterPanel
