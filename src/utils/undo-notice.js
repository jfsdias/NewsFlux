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
 * The pending Undo offer, or null. `{ id, message, detail, reveal, undoLabel, onUndo }`.
 * `onUndo` runs when the owner taps Undo; `onClose` (kept module-internal) runs when the notice is
 * replaced, expires or is dismissed.
 */
export const undoNoticeState = atom(null)

/**
 * Owns WHERE the Undo offer is shown, never WHAT Undo does (the one-shot stores in
 * mark-all-read-undo.js keep that). A notice lives in `undoNoticeState` while at least one
 * UndoSlot is mounted; with no slot for UNDO_NOTICE_FALLBACK_DELAY_MS it moves to the present
 * Arco snackbar for the time that remains (the Sources page keeps that fallback: it has no
 * stories to cover).
 */
export const createUndoNoticeStore = ({
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  notify = Notification,
  state = undoNoticeState,
} = {}) => {
  let current = null
  let slotCount = 0

  const clearFallbackTimer = () => {
    if (current?.fallbackTimer != null) {
      clearTimer(current.fallbackTimer)
      current.fallbackTimer = null
    }
  }

  const publish = () => {
    state.set(current ? { ...current } : null)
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
    if (!current || slotCount > 0 || current.inFallback) {
      return
    }
    current.fallbackTimer = null
    current.inFallback = true
    const remaining = Math.max(0, current.expiresAt - now())
    notify.success({
      id: current.id,
      className: UNDO_SNACKBAR_CLASS_NAME,
      title: current.message,
      ...(current.detail ? { content: current.detail } : {}),
      duration: remaining,
      btn: createElement(
        Button,
        {
          className: UNDO_BUTTON_CLASS_NAME,
          onClick: () => {
            current.onUndo?.()
            dismiss(current.id)
          },
        },
        current.undoLabel,
      ),
    })
  }

  const scheduleFallback = () => {
    if (!current || slotCount > 0 || current.fallbackTimer != null || current.inFallback) {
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

  const registerUndoSlot = () => {
    slotCount += 1
    if (slotCount === 1 && current) {
      // A slot is here: cancel a pending fallback and take the offer back from the snackbar, so
      // nothing shows twice.
      clearFallbackTimer()
      if (current.inFallback) {
        current.inFallback = false
        notify.remove(current.id)
      }
    }
    let active = true
    return () => {
      if (!active) {
        return
      }
      active = false
      slotCount -= 1
      if (slotCount === 0) {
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

/** Counts mounted UndoSlot places; returns the unregister function. */
export const registerUndoSlot = () => defaultStore.registerUndoSlot()
