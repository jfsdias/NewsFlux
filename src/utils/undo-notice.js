import { Button, Notification } from "@arco-design/web-react"
import { atom } from "nanostores"
import { createElement } from "react"

import { UNDO_BUTTON_CLASS_NAME, UNDO_SNACKBAR_CLASS_NAME } from "./mark-all-read-undo"
import { createUndoNoticeStore } from "./undo-notice-store"

/**
 * The Undo offer the mounted slots show, or null (also null while the offer is in the snackbar, so
 * it never shows twice). `{ id, message, detail, reveal, atRest, onUndo }`.
 */
export const undoNoticeState = atom(
  /** @type {{ id: string, message: string, detail?: string, reveal?: Boolean, atRest?: boolean, onUndo?: () => void } | null} */ (
    null
  ),
)

/** What a list's counter line says in the count's place, or null: `{ text, isRestored }`. */
export const listLineState = atom(
  /** @type {{ text: string, isRestored: boolean } | null} */ (null),
)

const snackbar = {
  remove: (id) => Notification.remove(id),
  show: ({ detail, duration, id, message, onUndo, undoLabel }) =>
    Notification.success(
      /** @type {import("@arco-design/web-react").NotificationProps} */ ({
        id,
        className: UNDO_SNACKBAR_CLASS_NAME,
        title: message,
        ...(detail ? { content: detail } : {}),
        duration,
        btn: createElement(
          Button,
          { className: UNDO_BUTTON_CLASS_NAME, onClick: onUndo },
          undoLabel,
        ),
      }),
    ),
}

const defaultStore = createUndoNoticeStore({
  line: listLineState,
  snackbar,
  state: undoNoticeState,
})

export const resetUndoNotices = () => defaultStore.reset()

/**
 * Offers an Undo: `{ id, message, detail, duration, undoLabel, onUndo, onClose }`, passing unless
 * `lasting`, with the short `line` a list's counter line shows meanwhile. A lasting `onUndo(start)`
 * calls `start` once the write begins and resolves to `{ status }`; `onRestored(message)` follows a
 * successful one.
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

/** Registers a mounted counter line; `isShown` says whether it is on the screen. */
export const registerListLine = (isShown) => defaultStore.registerListLine(isShown)

/** Says `text` in the counter line for `duration`; false where no line can. */
export const sayOnListLine = (text, duration) => defaultStore.say(text, duration)
