import { useEffect, useId, useRef } from "react"
import { createPortal } from "react-dom"

import "./ReaderCoachMark.css"

// Our own hand: an index finger and palm drawn as one rounded path, no external asset.
const HandIcon = () => (
  <svg aria-hidden="true" className="reader-coach__hand-icon" viewBox="0 0 64 80">
    <path
      d="M26 6c3.3 0 6 2.7 6 6v22.5l2.4-.9c3.1-1.2 6.5.3 7.7 3.3l.3.7 1.6-.5c3-.9 6.2.7 7.2 3.6l.2.6 1.1-.3c3.2-.8 6.4 1.2 7.2 4.4.2.6.2 1.2.2 1.8V60c0 9.9-8.1 18-18 18h-6.6c-5.1 0-9.9-2.2-13.3-6L9.3 57.8c-2.2-2.5-2-6.3.5-8.5 2.3-2 5.7-2 8 0L20 51V12c0-3.3 2.7-6 6-6Z"
      fill="currentColor"
      stroke="rgb(0 0 0 / 22%)"
      strokeWidth="1.5"
    />
  </svg>
)

/**
 * First-run coach mark of the immersive reader: dims the page, shows a hand demonstrating the
 * swipe up to the next story, says so in two short lines and lists the rail's main buttons,
 * enlarged, with their names. A modal dialog: focus stays on Skip (the only control), Escape,
 * Skip and a tap on the dimmed page all close it. Reduced motion shows the hand still.
 *
 * @param {{ items: Array<{ key: string, label: string, icon: import("react").ReactNode, tone?: string }>, labels: { title: string, body: string, skip: string, buttons: string }, onClose: () => void, visible: boolean }} props
 */
const ReaderCoachMark = ({ items, labels, onClose, visible }) => {
  const titleId = useId()
  const bodyId = useId()
  const skipRef = useRef(null)
  const wrapRef = useRef(null)
  const previousFocusRef = useRef(null)

  useEffect(() => {
    if (!visible) {
      return
    }
    previousFocusRef.current = document.activeElement
    const focusSkip = () => skipRef.current?.focus({ preventScroll: true })
    // The reader focuses its scroll area as it opens; the dialog takes focus after that, and keeps
    // it: focus that lands anywhere outside returns to Skip.
    const frame = requestAnimationFrame(focusSkip)
    const keepFocusInside = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        focusSkip()
      }
    }
    document.addEventListener("focusin", keepFocusInside)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("focusin", keepFocusInside)
      const previous = previousFocusRef.current
      if (previous?.isConnected && typeof previous.focus === "function") {
        previous.focus({ preventScroll: true })
      }
    }
  }, [visible])

  if (!visible) {
    return null
  }

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    // Focus trap: Skip is the only control, so Tab and Shift+Tab stay on it.
    if (event.key === "Tab") {
      event.preventDefault()
      skipRef.current?.focus({ preventScroll: true })
    }
  }

  return createPortal(
    <div
      ref={wrapRef}
      className="reader-coach-wrap"
      data-testid="reader-coach"
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        aria-describedby={bodyId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="reader-coach"
        role="dialog"
      >
        <button
          ref={skipRef}
          className="reader-coach__skip"
          data-testid="reader-coach-skip"
          type="button"
          onClick={onClose}
        >
          {labels.skip}
        </button>
        <div aria-hidden="true" className="reader-coach__gesture">
          <span className="reader-coach__trail" />
          <span className="reader-coach__hand">
            <HandIcon />
          </span>
        </div>
        <h2 className="reader-coach__title" id={titleId}>
          {labels.title}
        </h2>
        <p className="reader-coach__body" id={bodyId}>
          {labels.body}
        </p>
        <ul aria-label={labels.buttons} className="reader-coach__buttons">
          {items.map(({ icon, key, label, tone }) => (
            <li key={key} className="reader-coach__button" data-action={key}>
              <span className="reader-coach__button-circle" data-tone={tone}>
                <span aria-hidden="true" className="reader-coach__button-icon">
                  {icon}
                </span>
              </span>
              <span className="reader-coach__button-label">{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  )
}

export default ReaderCoachMark
