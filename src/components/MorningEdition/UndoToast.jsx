import { useEffect } from "react"

export const UNDO_TOAST_MS = 5000

/**
 * "Skipped “…” · Undo" after Skip or Later: bottom centre, over the paper, never blocking the
 * card. It closes itself after five seconds; a new decision replaces it. The view announces each
 * decision in its own live region, so the toast itself is not a live region.
 */
const UndoToast = ({ message, onDismiss, onUndo, polyglot, toastKey }) => {
  useEffect(() => {
    if (!message) {
      return
    }
    const timer = setTimeout(onDismiss, UNDO_TOAST_MS)
    return () => clearTimeout(timer)
  }, [message, onDismiss, toastKey])

  if (!message) {
    return null
  }
  return (
    <div className="morning-undo-toast" data-testid="morning-undo-toast">
      <span className="morning-undo-toast-message">{message}</span>
      <button className="morning-undo-toast-action" type="button" onClick={onUndo}>
        {polyglot.t("actions.undo")}
      </button>
    </div>
  )
}

export default UndoToast
