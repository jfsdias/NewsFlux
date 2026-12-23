import { Button, Notification } from "@arco-design/web-react"
import { atom } from "nanostores"
import { createElement } from "react"

import { UNDO_BUTTON_CLASS_NAME, UNDO_SNACKBAR_CLASS_NAME } from "./mark-all-read-undo"
import { createUndoNoticeStore } from "./undo-notice-store"

/**
 * The Undo offer the mounted slots show, or null (also null while the offer is in the snackbar, so
 * it never shows twice). `{ id, message, detail, reveal, onUndo }`.
 */
export const undoNoticeState = atom(null)

const snackbar = {
  remove: (id) => Notification.remove(id),
  show: ({ detail, duration, id, message, onUndo, undoLabel }) =>
    Notification.success({
      id,
      className: UNDO_SNACKBAR_CLASS_NAME,
      title: message,
      ...(detail ? { content: detail } : {}),
      duration,
      btn: createElement(Button, { className: UNDO_BUTTON_CLASS_NAME, onClick: onUndo }, undoLabel),
    }),
}

const defaultStore = createUndoNoticeStore({ snackbar, state: undoNoticeState })

/**
 * Offers Undo for a success notice. Replaces any current notice (its `onClose` runs) and starts
 * its own timer for `duration`, which dismisses it.
 */
export const showUndoNotice = (notice) => defaultStore.show(notice)

/**
 * Removes that notice wherever it is (atom or Arco notification); another id is left alone. Safe
 * to call when it is already gone.
 */
export const dismissUndoNotice = (id) => defaultStore.dismiss(id)

/**
 * Registers a mounted UndoSlot; `getElement` gives its DOM node, so a slot inside an inert list
 * does not count as a place. Returns the unregister function.
 */
export const registerUndoSlot = (getElement) => defaultStore.registerUndoSlot(getElement)
