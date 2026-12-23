import { Button, Notification } from "@arco-design/web-react"
import { atom } from "nanostores"
import { createElement } from "react"

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { UNDO_BUTTON_CLASS_NAME, UNDO_SNACKBAR_CLASS_NAME } from "./mark-all-read-undo.js"

// A pending notice moves to the Arco snackbar only after this long without a mounted slot, so a
// slot that mounts right away (a list appearing, a jump to the next source) keeps the offer in the
// chrome and nothing ever shows twice.
export const UNDO_NOTICE_FALLBACK_DELAY_MS = 300

/**
 * The Undo offer the mounted slots show, or null (also null while the offer is in the snackbar, so
 * it never shows twice). `{ id, message, detail, reveal, onUndo }`.
 */
export const undoNoticeState = atom(null)

/**
 * Owns WHERE the Undo offer is shown, never WHAT Undo does (the one-shot stores in
 * mark-all-read-undo.js keep that). An offer lives in `undoNoticeState` while an UndoSlot can show
 * it; with none for UNDO_NOTICE_FALLBACK_DELAY_MS it moves to the Arco snackbar for the time that
 * remains. That is the Sources page (no stories to cover) and an offer made from the sidebar while
 * an article covers the list: the list's slot is mounted, but inert and out of sight. An offer
 * already in a slot stays there when an article opens over it: it never moves over the text.
 */
export const createUndoNoticeStore = ({
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  notify = Notification,
  state = undoNoticeState,
} = {}) => {
  let current = null
  const slots = new Set()

  const hasReachableSlot = () => {
    for (const getElement of slots) {
      if (!getElement?.()?.closest("[inert]")) {
        return true
      }
    }
    return false
  }

  const clearFallbackTimer = () => {
    if (current?.fallbackTimer != null) {
      clearTimer(current.fallbackTimer)
      current.fallbackTimer = null
    }
  }

  const publish = () => {
    if (!current || current.inFallback) {
      state.set(null)
      return
    }
    const { detail, id, message, onUndo, reveal } = current
    state.set({ detail, id, message, onUndo, reveal })
  }

  const dismiss = (id) => {
    // Wherever the notice is (atom or Arco snackbar), that id goes; another id is left alone.
    notify.remove(id)
    if (!current || current.id !== id) {
      return false
    }
    clearTimer(current.timer)
    clearFallbackTimer()
    const { onClose } = current
    current = null
    publish()
    onClose?.()
    return true
  }

  const moveToFallback = () => {
    if (!current) {
      return
    }
    const notice = current
    notice.fallbackTimer = null
    if (notice.inFallback || hasReachableSlot()) {
      return
    }
    notice.inFallback = true
    publish()
    notify.success({
      id: notice.id,
      className: UNDO_SNACKBAR_CLASS_NAME,
      title: notice.message,
      ...(notice.detail ? { content: notice.detail } : {}),
      duration: Math.max(0, notice.expiresAt - now()),
      btn: createElement(
        Button,
        {
          className: UNDO_BUTTON_CLASS_NAME,
          onClick: () => {
            notice.onUndo?.()
            dismiss(notice.id)
          },
        },
        notice.undoLabel,
      ),
    })
  }

  const scheduleFallback = () => {
    if (!current || current.fallbackTimer != null || current.inFallback || hasReachableSlot()) {
      return
    }
    current.fallbackTimer = setTimer(moveToFallback, UNDO_NOTICE_FALLBACK_DELAY_MS)
  }

  const show = ({ id, message, detail, duration, reveal = true, undoLabel, onUndo, onClose }) => {
    if (current) {
      clearTimer(current.timer)
      clearFallbackTimer()
      notify.remove(current.id)
      current.onClose?.()
    }
    const timer = setTimer(() => dismiss(id), duration)
    current = {
      id,
      message,
      detail,
      reveal,
      undoLabel,
      onUndo,
      onClose,
      expiresAt: now() + duration,
      timer,
      fallbackTimer: null,
      inFallback: false,
    }
    publish()
    scheduleFallback()
    return id
  }

  const registerUndoSlot = (getElement = () => null) => {
    // One entry per registration, so the same function registered twice counts twice.
    const slot = () => getElement()
    slots.add(slot)
    if (current && hasReachableSlot()) {
      // A slot is here: cancel a pending fallback and take the offer back from the snackbar, so
      // nothing shows twice.
      clearFallbackTimer()
      if (current.inFallback) {
        current.inFallback = false
        notify.remove(current.id)
        publish()
      }
    }
    return () => {
      if (slots.delete(slot)) {
        scheduleFallback()
      }
    }
  }

  return { dismiss, registerUndoSlot, show }
}

const defaultStore = createUndoNoticeStore()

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
