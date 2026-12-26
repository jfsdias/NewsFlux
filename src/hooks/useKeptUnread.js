import { useCallback, useEffect, useRef } from "react"

const STORAGE_KEY = "newsflux.keptUnread"
const MAX_KEPT = 20

/** @returns {string[]} The visits whose story the reader set back to unread, the latest last. */
const readKept = () => {
  try {
    const kept = JSON.parse(globalThis.sessionStorage?.getItem(STORAGE_KEY) ?? "[]")
    return Array.isArray(kept) ? kept : []
  } catch {
    return []
  }
}

const setKept = (visitKey, isKept) => {
  const others = readKept().filter((key) => key !== visitKey)
  const kept = isKept ? [...others, visitKey].slice(-MAX_KEPT) : others
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(kept))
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
    setKept(visitKey, status === "unread" && failedIdRef.current !== id)
    failedIdRef.current = null
  }, [id, status, visitKey])

  const isKeptUnread = useCallback(() => readKept().includes(visitKey), [visitKey])
  const noteFailedMark = useCallback(() => {
    failedIdRef.current = id
  }, [id])
  return { isKeptUnread, noteFailedMark }
}

export default useKeptUnread
