import { useCallback, useEffect, useRef } from "react"

const STORAGE_KEY = "newsflux.keptUnread"

const readKept = () => {
  try {
    return globalThis.sessionStorage?.getItem(STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

const writeKept = (key) => {
  try {
    if (key === null) {
      globalThis.sessionStorage?.removeItem(STORAGE_KEY)
    } else {
      globalThis.sessionStorage?.setItem(STORAGE_KEY, key)
    }
  } catch {
    // Private mode or a full quota: the choice lasts until the page reloads.
  }
}

/**
 * Remembers that the reader set the open story back to unread, so a reload with it still open does
 * not mark it read once more. Opening it again from a list is a new visit, with a key of its own.
 *
 * @param {object} params
 * @param {{ id: number, status: string }} params.entry - The open story.
 * @param {string} params.visitKey - Of this visit to the story; the same after a reload.
 */
const useKeptUnread = ({ entry: { id, status }, visitKey }) => {
  const lastRef = useRef({ id, status })
  // A mark that failed sets the story back to unread too, and that is nobody's choice.
  const failedIdRef = useRef(/** @type {number | null} */ (null))

  useEffect(() => {
    const last = lastRef.current
    lastRef.current = { id, status }
    if (last.id !== id || last.status === status) {
      return
    }
    if (status === "unread" && failedIdRef.current !== id) {
      writeKept(visitKey)
    } else if (readKept() === visitKey) {
      writeKept(null)
    }
    failedIdRef.current = null
  }, [id, status, visitKey])

  const isKeptUnread = useCallback(() => readKept() === visitKey, [visitKey])
  const noteFailedMark = useCallback(() => {
    failedIdRef.current = id
  }, [id])
  return { isKeptUnread, noteFailedMark }
}

export default useKeptUnread
