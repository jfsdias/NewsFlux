import { Button, Notification } from "@arco-design/web-react"
import { listenKeys } from "nanostores"
import { createElement } from "react"

import {
  createTimedOneShotActionStore,
  getMarkAllReadUndoNotificationId,
  MARK_ALL_READ_UNDO_DURATION_MS,
  markAllReadUndoActions,
  performCoordinatedMarkAllReadUndo,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "./mark-all-read-undo"
import { resetUndoNotices, showUndoNotice } from "./undo-notice"

import { updateEntriesStatusInBatches } from "@/apis"
import { contentState, invalidateArticleList, setActiveContent } from "@/store/contentState"
import { dataState, getDataSessionRevision } from "@/store/dataState"

// Partial failures keep their own timed warning and cannot replace a successful bulk action.
const warnings = createTimedOneShotActionStore()
const warningId = (token) => getMarkAllReadUndoNotificationId(`warning-${token}`)
const clearWarning = () => {
  const token = warnings.getCurrentToken()
  if (token !== null) {
    warnings.clear(token)
    Notification.remove(warningId(token))
  }
}

listenKeys(dataState, ["sessionRevision"], (data, previous) => {
  if (data.sessionRevision !== previous?.sessionRevision) {
    clearWarning()
    resetUndoNotices()
  }
})

export const showBulkReadUndo = ({
  entryIds,
  sessionRevision,
  polyglot,
  message,
  errorKey,
  refreshCounts,
  type = "success",
  content,
}) => {
  const isCurrent = () => sessionRevision === getDataSessionRevision()
  if (!isCurrent()) {
    return
  }
  clearWarning()
  const lasting = type === "success"
  const undoActions = lasting ? markAllReadUndoActions : warnings
  const token = undoActions.replace(
    { entryIds, sessionRevision },
    {
      lasting,
      onExpire: () => Notification.remove(warningId(token)),
    },
  )
  const id = lasting ? getMarkAllReadUndoNotificationId(token) : warningId(token)
  const undoLabel = polyglot.t("actions.undo")
  const onUndo = (onConsume) =>
    performCoordinatedMarkAllReadUndo({
      token,
      undoActions,
      onConsume,
      getCurrentSessionRevision: getDataSessionRevision,
      updateEntriesStatusInBatches: async (ids, status, options) => {
        await updateEntriesStatusInBatches(ids, status, options)
        // The mark also reached the story open beside the list; so does its Undo.
        const { activeContent } = contentState.get()
        if (isCurrent() && activeContent && ids.includes(activeContent.id)) {
          setActiveContent({ ...activeContent, status })
        }
      },
      refreshCounts: (options) => isCurrent() && refreshCounts(options),
      invalidateArticleList: () => {
        if (isCurrent()) {
          invalidateArticleList()
        }
      },
      onError: () => {
        if (isCurrent()) {
          Notification.error({ title: polyglot.t(errorKey), content: "" })
        }
      },
    })
  const duration = MARK_ALL_READ_UNDO_DURATION_MS
  const onClose = () => undoActions.clear(token)
  if (!lasting) {
    Notification[type]({
      id,
      title: message,
      duration,
      content,
      onClose,
      className: UNDO_SNACKBAR_CLASS_NAME,
      btn: createElement(
        Button,
        {
          className: UNDO_BUTTON_CLASS_NAME,
          onClick: () => void onUndo(() => Notification.remove(id)),
        },
        undoLabel,
      ),
    })
    return
  }
  showUndoNotice({
    id,
    lasting,
    message,
    duration,
    undoLabel,
    onUndo,
    onClose,
    onRestored: () =>
      Notification.success({
        title: polyglot.t("actions.bulk_undone", { message }),
        content: "",
        duration: 3000,
      }),
  })
}
