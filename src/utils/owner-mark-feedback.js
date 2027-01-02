import { createTimedOneShotActionStore } from "./mark-all-read-undo"
import { dismissUndoNotice, showUndoNotice } from "./undo-notice"

// Owner marks commit at once and offer Undo for about 4 seconds (DESIGN.md §5.3: every
// reversible action commits at once, no confirm dialog). The offer itself lives in the list's or
// Home's chrome (undo-notice.js); the snackbar stays as the fallback.
const OWNER_MARK_UNDO_DURATION_MS = 4000

const ownerMarkUndoActions = createTimedOneShotActionStore()
const getOwnerMarkUndoNotificationId = (token) => `owner-mark-undo-${token}`

/**
 * One pending owner-mark Undo at a time: a new mark replaces the previous offer.
 * `undo` restores the marks as they were before the action.
 */
export const showOwnerMarkToast = ({ message, undo, undoLabel }) => {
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
    message,
    duration: OWNER_MARK_UNDO_DURATION_MS,
    undoLabel,
    onUndo: () => {
      const pending = /** @type {{ undo: () => void } | null} */ (
        ownerMarkUndoActions.consume(token)
      )
      if (pending) {
        pending.undo()
      }
    },
    onClose: () => ownerMarkUndoActions.clear(token),
  })
}
