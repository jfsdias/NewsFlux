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
import { countCopiesRead } from "./same-story/read-copies"
import { resetUndoNotices, sayOnListLine, showUndoNotice } from "./undo-notice"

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

// A whole source may take many copies with it, out of sight: how many is said once they are known.
const sayCopiesRead = async (entryIds, isCurrent, polyglot) => {
  const count = await countCopiesRead(entryIds)
  if (count > 0 && isCurrent()) {
    Notification.success({
      title: polyglot.t("actions.copies_read_too", { smart_count: count }),
      content: "",
      duration: 3000,
    })
  }
}

export const showBulkReadUndo = ({
  entryIds,
  sessionRevision,
  polyglot,
  message,
  sourceName,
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
  const duration = MARK_ALL_READ_UNDO_DURATION_MS
  const count = new Set(entryIds).size
  const lineFor = (key) => polyglot.t(key, { smart_count: count, name: sourceName })
  // Said once: on the list's counter line, or in the message where no line is on the screen.
  const sayRestored = () => {
    if (!sayOnListLine(lineFor("article_list.line_unread_again"), duration)) {
      Notification.success({
        title: polyglot.t("actions.bulk_undone", { message }),
        content: "",
        duration: 3000,
      })
    }
  }
  let isUndone = false
  const onUndo = async (onConsume) => {
    const result = await performCoordinatedMarkAllReadUndo({
      token,
      undoActions,
      onConsume: () => {
        isUndone = true
        onConsume?.()
      },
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
    // Another bulk change is being saved: the tap is said so, and the offer stays for a later one.
    if (result.status === "busy" && isCurrent()) {
      Notification.warning({ title: polyglot.t("actions.undo_busy"), content: "", duration: 4000 })
    }
    return result
  }
  void sayCopiesRead(entryIds, () => isCurrent() && !isUndone, polyglot)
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
          onClick: async () => {
            const result = await onUndo(() => Notification.remove(id))
            if (result.status === "success" && isCurrent()) {
              sayRestored()
            }
          },
        },
        undoLabel,
      ),
    })
    return
  }
  showUndoNotice({
    id,
    lasting,
    line: lineFor("article_list.line_read"),
    message,
    duration,
    undoLabel,
    onUndo,
    onClose,
    onRestored: sayRestored,
  })
}
