import { Button, Notification } from "@arco-design/web-react"
import { createElement } from "react"

import {
  createTimedOneShotActionStore,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "./mark-all-read-undo"

// Owner marks commit at once and offer Undo in a toast for about 4 seconds (DESIGN.md §5.3: every
// reversible action commits at once, Undo in a toast ~4 s, no confirm dialog).
const OWNER_MARK_UNDO_DURATION_MS = 4000

const ownerMarkUndoActions = createTimedOneShotActionStore()
const getOwnerMarkUndoNotificationId = (token) => `owner-mark-undo-${token}`

/**
 * One pending owner-mark Undo at a time: a new mark replaces the previous offer.
 * `undo` restores the marks as they were before the action.
 */
export const showOwnerMarkToast = ({ polyglot, titleKey, smartCount = 1, undo }) => {
  const previousToken = ownerMarkUndoActions.getCurrentToken()
  if (previousToken !== null) {
    ownerMarkUndoActions.clear(previousToken)
    Notification.remove(getOwnerMarkUndoNotificationId(previousToken))
  }
  let token
  token = ownerMarkUndoActions.replace(
    { undo },
    {
      durationMs: OWNER_MARK_UNDO_DURATION_MS,
      onExpire: () => Notification.remove(getOwnerMarkUndoNotificationId(token)),
    },
  )
  const handleUndo = () => {
    const pending = ownerMarkUndoActions.consume(token)
    Notification.remove(getOwnerMarkUndoNotificationId(token))
    if (pending) {
      pending.undo()
    }
  }
  Notification.success({
    id: getOwnerMarkUndoNotificationId(token),
    className: UNDO_SNACKBAR_CLASS_NAME,
    title: polyglot.t(titleKey, { smart_count: smartCount }),
    duration: OWNER_MARK_UNDO_DURATION_MS,
    btn: createElement(
      Button,
      { className: UNDO_BUTTON_CLASS_NAME, onClick: handleUndo },
      polyglot.t("actions.undo"),
    ),
    onClose: () => ownerMarkUndoActions.clear(token),
  })
}
