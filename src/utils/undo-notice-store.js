// Give a newly mounted list time to register before using the snackbar.
export const UNDO_NOTICE_FALLBACK_DELAY_MS = 300

/**
 * Owns WHEN and WHERE the Undo offer is shown, never WHAT Undo does (mark-all-read-undo.js keeps
 * that). A `lasting` offer (a bulk mark as read) is fresh for its duration and then rests, with no
 * timer, until it is used, replaced by a newer lasting one, or the session is reset. A passing offer
 * covers it meanwhile and ends when used or expired.
 *
 * An offer lives in `state` while an UndoSlot can show it. A fresh one with no reachable slot for
 * UNDO_NOTICE_FALLBACK_DELAY_MS moves to the snackbar for the time that remains: the Sources page,
 * or an offer made from the sidebar while an article covers the list (the slot is mounted but inert).
 *
 * A list's counter line says a fresh offer's short `line` in the count's place, and what an Undo
 * brought back (`say`). `line` is the atom it reads: `{ text, isRestored }`.
 *
 * Pure: `state` is the atom the slots read and `snackbar` is `{ show, remove }`; undo-notice.js
 * wires them to the app.
 */
export const createUndoNoticeStore = ({
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  line,
  snackbar,
  state,
}) => {
  let bulk = null
  let passing = null
  let restored = null
  const slots = new Set()
  const lines = new Set()
  const current = () => passing ?? (bulk?.running ? null : bulk)

  const hasReachableSlot = () => {
    for (const getElement of slots) {
      if (!getElement()?.closest("[inert]")) {
        return true
      }
    }
    return false
  }

  const cancelFallback = (notice) => {
    if (notice.fallbackTimer != null) {
      clearTimer(notice.fallbackTimer)
    }
    notice.fallbackTimer = null
  }

  const stop = (notice) => {
    cancelFallback(notice)
    if (notice.timer != null) {
      clearTimer(notice.timer)
    }
    notice.timer = null
    notice.inFallback = false
    snackbar.remove(notice.id)
  }

  const rest = (notice) => {
    stop(notice)
    notice.atRest = true
    notice.reveal = false
  }

  const publish = () => {
    const notice = current()
    const shown = notice && !notice.inFallback ? notice : null
    const words = restored?.text ?? (shown && !shown.atRest ? shown.line : null)
    line.set(words ? { text: words, isRestored: Boolean(restored) } : null)
    if (!shown) {
      state.set(null)
      return
    }
    const { detail, id, message, reveal, atRest } = shown
    state.set({ detail, id, message, reveal, atRest, onUndo: () => undo(shown) })
  }

  const forget = () => {
    if (restored) {
      clearTimer(restored.timer)
      restored = null
    }
  }

  // False where no counter line is on the screen to say it, or no slot to announce it.
  const say = (text, duration) => {
    forget()
    const canSay = hasReachableSlot() && [...lines].some((isShown) => isShown())
    if (canSay) {
      restored = {
        text,
        timer: setTimer(() => {
          restored = null
          publish()
        }, duration),
      }
    }
    publish()
    return canSay
  }

  const dismiss = (id) => {
    const notice = passing?.id === id ? passing : bulk?.id === id ? bulk : null
    if (!notice) {
      snackbar.remove(id)
      return false
    }
    stop(notice)
    if (notice === passing) {
      passing = null
    } else {
      bulk = null
    }
    publish()
    notice.onClose?.()
    return true
  }

  const undo = async (notice) => {
    if (notice !== current()) {
      return
    }
    if (notice === passing) {
      notice.onUndo?.()
      if (notice === passing) {
        dismiss(notice.id)
      }
      return
    }
    // The coordinator calls start only after acquiring the lease and finding the action.
    const result = await notice.onUndo(() => {
      notice.running = true
      rest(notice)
      publish()
    })
    if (bulk !== notice || result.status === "busy") {
      return
    }
    if (result.status === "failed") {
      notice.running = false
      publish()
      return
    }
    dismiss(notice.id)
    if (result.status === "success") {
      notice.onRestored?.(notice.message)
    }
  }

  const scheduleFallback = () => {
    const notice = current()
    if (
      !notice ||
      notice.atRest ||
      notice.fallbackTimer != null ||
      notice.inFallback ||
      hasReachableSlot()
    ) {
      return
    }
    notice.fallbackTimer = setTimer(() => {
      notice.fallbackTimer = null
      if (current() !== notice || hasReachableSlot()) {
        return
      }
      notice.inFallback = true
      publish()
      snackbar.show({
        id: notice.id,
        message: notice.message,
        detail: notice.detail,
        duration: Math.max(0, notice.expiresAt - now()),
        undoLabel: notice.undoLabel,
        onUndo: () => undo(notice),
      })
    }, UNDO_NOTICE_FALLBACK_DELAY_MS)
  }

  const reset = () => {
    forget()
    if (bulk) {
      dismiss(bulk.id)
    }
    if (passing) {
      dismiss(passing.id)
    }
    publish()
  }

  const show = (options) => {
    forget()
    if (passing) {
      dismiss(passing.id)
    }
    if (bulk) {
      if (options.lasting) {
        dismiss(bulk.id)
      } else if (!bulk.atRest) {
        rest(bulk)
      }
    }
    const notice = { reveal: true, ...options, atRest: false, expiresAt: now() + options.duration }
    if (options.lasting) {
      bulk = notice
    } else {
      passing = notice
    }
    // Only the presentation has a deadline. The bulk action itself has no timer.
    notice.timer = setTimer(() => {
      if (notice === bulk) {
        rest(notice)
        publish()
      } else if (notice === passing) {
        dismiss(notice.id)
      }
    }, options.duration)
    publish()
    scheduleFallback()
    return notice.id
  }

  const registerUndoSlot = (getElement = () => null) => {
    const slot = () => getElement()
    slots.add(slot)
    const notice = current()
    if (notice && hasReachableSlot()) {
      cancelFallback(notice)
      if (notice.inFallback) {
        notice.inFallback = false
        snackbar.remove(notice.id)
        publish()
      }
    }
    return () => {
      if (slots.delete(slot)) {
        scheduleFallback()
      }
    }
  }

  const registerListLine = (isShown) => {
    lines.add(isShown)
    return () => {
      lines.delete(isShown)
    }
  }

  return { dismiss, registerListLine, registerUndoSlot, reset, say, show }
}
