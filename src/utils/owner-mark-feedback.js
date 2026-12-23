import { createElement } from "react"

import {
  createTimedOneShotActionStore,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "./mark-all-read-undo"
import { dismissUndoNotice, showUndoNotice } from "./undo-notice"

// Owner marks commit at once and offer Undo for about 4 seconds (DESIGN.md §5.3: every
// reversible action commits at once, Undo in a toast ~4 s, no confirm dialog). The offer itself
// lives in the list's or Home's chrome (undo-notice.js); the snackbar stays as the fallback.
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
    dismissUndoNotice(getOwnerMarkUndoNotificationId(previousToken))
  }
  let token
  token = ownerMarkUndoActions.replace(
    { undo },
    {
      durationMs: OWNER_MARK_UNDO_DURATION_MS,
      onExpire: () => dismissUndoNotice(getOwnerMarkUndoNotificationId(token)),
    },
  )
  showUndoNotice({
    id: getOwnerMarkUndoNotificationId(token),
    message: polyglot.t(titleKey, { smart_count: smartCount }),
    duration: OWNER_MARK_UNDO_DURATION_MS,
    undoLabel: polyglot.t("actions.undo"),
    onUndo: () => {
      const pending = ownerMarkUndoActions.consume(token)
      if (pending) {
        pending.undo()
      }
    },
    onClose: () => ownerMarkUndoActions.clear(token),
  })
}
