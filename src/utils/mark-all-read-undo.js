export const MARK_ALL_READ_UNDO_DURATION_MS = 8000
// Undo feedback renders as a compact one-line snackbar (index.css); the button keeps a 44pt target.
export const UNDO_SNACKBAR_CLASS_NAME = "nf-snackbar"
export const UNDO_BUTTON_CLASS_NAME = "nf-snackbar-undo"
export const MARK_ALL_READ_UNDO_NOTIFICATION_ID = "footer-mark-all-read-undo"
export const getMarkAllReadUndoNotificationId = (token) =>
  `${MARK_ALL_READ_UNDO_NOTIFICATION_ID}-${token}`

export const createTimedOneShotActionStore = ({
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) => {
  let activeAction = null
  let nextToken = 0

  const clear = (token) => {
    if (!activeAction || (token !== undefined && activeAction.token !== token)) {
      return false
    }

    clearTimer(activeAction.timer)
    activeAction = null
    return true
  }

  const expire = (token) => {
    if (!activeAction || activeAction.token !== token) {
      return false
    }

    const { onExpire, timer } = activeAction
    clearTimer(timer)
    activeAction = null
    onExpire?.()
    return true
  }

  return {
    clear,
    getCurrentToken() {
      return activeAction?.token ?? null
    },
    consume(token) {
      if (!activeAction || activeAction.token !== token) {
        return null
      }
      if (now() >= activeAction.expiresAt) {
        expire(token)
        return null
      }

      const { value } = activeAction
      clear(token)
      return value
    },
    /**
     * @param {unknown} value
     * @param {{ durationMs?: number, onExpire?: () => void }} [options]
     */
    replace(value, { durationMs = MARK_ALL_READ_UNDO_DURATION_MS, onExpire } = {}) {
      clear()
      const token = ++nextToken
      const timer = setTimer(() => expire(token), durationMs)
      activeAction = { expiresAt: now() + durationMs, onExpire, timer, token, value }
      return token
    },
  }
}

export const createMarkAllReadOperationCoordinator = () => {
  let activeOperation = null
  let nextLease = 0

  return {
    acquire(sessionRevision) {
      if (activeOperation?.sessionRevision === sessionRevision) {
        return null
      }

      const lease = ++nextLease
      activeOperation = { lease, sessionRevision }
      return lease
    },
    release(lease) {
      if (!activeOperation || activeOperation.lease !== lease) {
        return false
      }

      activeOperation = null
      return true
    },
  }
}

export const markAllReadUndoActions = createTimedOneShotActionStore()
export const markAllReadOperationCoordinator = createMarkAllReadOperationCoordinator()

export const performMarkAllReadUndo = async ({
  entryIds,
  sessionRevision,
  getCurrentSessionRevision,
  updateEntriesStatusInBatches,
  refreshCounts,
  invalidateArticleList,
  onError,
}) => {
  if (sessionRevision !== getCurrentSessionRevision()) {
    return { status: "stale" }
  }

  const reconcile = async () => {
    try {
      await refreshCounts({ force: true })
    } catch (error) {
      console.error("Failed to refresh counts after mark-all undo:", error)
    } finally {
      invalidateArticleList()
    }
  }

  try {
    await updateEntriesStatusInBatches(entryIds, "unread", { sessionRevision })
  } catch (error) {
    await reconcile()
    onError?.(error)
    return { error, status: "failed" }
  }

  await reconcile()
  return { status: "success" }
}

export const performCoordinatedMarkAllReadUndo = async ({
  token,
  getCurrentSessionRevision,
  undoActions = markAllReadUndoActions,
  operationCoordinator = markAllReadOperationCoordinator,
  updateEntriesStatusInBatches,
  refreshCounts,
  invalidateArticleList,
  onConsume,
  onError,
}) => {
  const operationLease = operationCoordinator.acquire(getCurrentSessionRevision())
  if (operationLease === null) {
    return { status: "busy" }
  }

  try {
    const action = undoActions.consume(token)
    if (!action) {
      return { status: "missing" }
    }

    onConsume?.(token)
    return await performMarkAllReadUndo({
      entryIds: action.entryIds,
      sessionRevision: action.sessionRevision,
      getCurrentSessionRevision,
      updateEntriesStatusInBatches,
      refreshCounts,
      invalidateArticleList,
      onError,
    })
  } finally {
    operationCoordinator.release(operationLease)
  }
}
