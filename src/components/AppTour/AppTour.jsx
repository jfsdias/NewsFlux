import {
  IconCheckCircle,
  IconMore,
  IconSettings,
  IconStarFill,
  IconThunderbolt,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"

import "./AppTour.css"

import { PhoneAiDownload, PhoneAiStatus } from "@/components/Settings/PhoneAiStatus"
import { polyglotState } from "@/hooks/useLanguage"
import { hasCoarsePointerState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import { isNative } from "@/platform/runtime"
import { appTourOpenState, appTourSeenState, closeAppTour, openAppTour } from "@/store/appTourState"
import { contentState } from "@/store/contentState"
import { deviceIntelligenceState } from "@/store/nativeAppState"
import { settingsState } from "@/store/settingsState"
import {
  APP_TOUR_STEPS,
  getSwipeStepBodyKey,
  shouldAutoOpenAppTour,
  stepAfter,
} from "@/utils/app-tour"
import { isSwipeSwapped } from "@/utils/entry-swipe"
import { MEDIUM_RAIL_WIDTH, WINDOW_CLASSES } from "@/utils/window-class"

// Small drawings of each step, our own: a row sliding over its two actions, a press ripple, the ⋯
// button. Decorative only (aria-hidden); the text says everything.
const SwipeArt = ({ swapped }) => (
  <div className="app-tour__art app-tour__art--swipe" data-swapped={swapped || undefined}>
    {/* As on a real row: a drag right uncovers the left edge (the right-swipe action), a drag
        left uncovers the right edge (the left-swipe action). */}
    <span className="app-tour__swipe-side app-tour__swipe-side--left">
      {swapped ? <IconCheckCircle /> : <IconStarFill />}
    </span>
    <span className="app-tour__swipe-side app-tour__swipe-side--right">
      {swapped ? <IconStarFill /> : <IconCheckCircle />}
    </span>
    <span className="app-tour__swipe-row">
      <span className="app-tour__swipe-line" />
      <span className="app-tour__swipe-line app-tour__swipe-line--short" />
    </span>
  </div>
)

const HoldArt = () => (
  <div className="app-tour__art app-tour__art--hold">
    <span className="app-tour__hold-ring" />
    <span className="app-tour__hold-dot">
      <IconThunderbolt />
    </span>
  </div>
)

const SettingsArt = () => (
  <div className="app-tour__art app-tour__art--settings">
    <span className="app-tour__settings-key">
      <IconMore />
    </span>
    <span className="app-tour__settings-arrow" />
    <span className="app-tour__settings-key">
      <IconSettings />
    </span>
  </div>
)

/**
 * The first-run quick tour: three short cards (swipe a row, hold or Summarize in a story, where
 * Settings are), shown once per device on touch screens and again from Settings › Reading.
 *
 * It never blocks reading: a non-modal card at the bottom with no backdrop, so the page behind
 * stays usable. A tap anywhere outside it closes it (and still does what it was meant to), as do
 * Escape, Skip and Done. On open, focus moves to its main button and returns to where it was on
 * close; the step text is announced as it changes.
 */
const AppTour = () => {
  const { polyglot } = useStore(polyglotState)
  const open = useStore(appTourOpenState)
  const seen = useStore(appTourSeenState)
  const coarsePointer = useStore(hasCoarsePointerState)
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const { swipeLeftAction } = useStore(settingsState, { keys: ["swipeLeftAction"] })
  const [step, setStep] = useState(0)
  const [openedFor, setOpenedFor] = useState(false)
  const titleId = useId()
  const bodyId = useId()
  const cardRef = useRef(null)
  const primaryRef = useRef(null)
  const previousFocusRef = useRef(null)
  const { summarize: phoneWrites } = useStore(deviceIntelligenceState)
  const readerOpen = Boolean(activeContent)
  // Phones have the floating bottom bar; the card sits above it.
  const { isCompact, windowClass } = useWindowClass()
  const besideRail = windowClass === WINDOW_CLASSES.MEDIUM

  // First run: open once the app is up on a touch screen, unless a story is open.
  useEffect(() => {
    if (!open && shouldAutoOpenAppTour({ coarsePointer, readerOpen, seen })) {
      openAppTour()
    }
  }, [coarsePointer, open, readerOpen, seen])

  // Every opening starts at the first step.
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setStep(0)
    }
  }

  useEffect(() => {
    if (!open) {
      return
    }
    previousFocusRef.current = document.activeElement
    const frame = requestAnimationFrame(() => primaryRef.current?.focus({ preventScroll: true }))
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        closeAppTour()
      }
    }
    // A tap outside closes the tour without being swallowed: whatever it hit still happens.
    const handlePointerDown = (event) => {
      if (cardRef.current && !cardRef.current.contains(event.target)) {
        closeAppTour()
      }
    }
    document.addEventListener("keydown", handleKeyDown, true)
    document.addEventListener("pointerdown", handlePointerDown, true)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("keydown", handleKeyDown, true)
      document.removeEventListener("pointerdown", handlePointerDown, true)
      // The card is gone by now: if focus went with it (to the body), return it; if a tap outside
      // already moved it somewhere, leave it there.
      const previous = previousFocusRef.current
      const focusWasInside = !document.activeElement || document.activeElement === document.body
      if (!focusWasInside) {
        return
      }
      // Back where focus was before the tour; with no such place (it opened on load, or after
      // Settings closed), the main content, so keyboard and screen-reader users land on the page.
      const target =
        previous?.isConnected && previous !== document.body && typeof previous.focus === "function"
          ? previous
          : document.querySelector("#main-content")
      target?.focus({ preventScroll: true })
    }
  }, [open])

  // A story opened while the tour was up (a tap on a row): the tour gives way.
  useEffect(() => {
    if (open && readerOpen) {
      closeAppTour()
    }
  }, [open, readerOpen])

  if (!open || !polyglot) {
    return null
  }

  const swapped = isSwipeSwapped(swipeLeftAction)
  const key = APP_TOUR_STEPS[step]
  const isLast = step === APP_TOUR_STEPS.length - 1
  const bodyKey = key === "swipe" ? getSwipeStepBodyKey(swapped) : `app_tour.${key}_body`
  const goTo = (delta) => {
    const next = stepAfter(step, delta)
    if (next === null) {
      closeAppTour()
      return
    }
    setStep(next)
  }

  return createPortal(
    <div
      ref={cardRef}
      aria-describedby={bodyId}
      aria-labelledby={titleId}
      aria-modal="false"
      className="app-tour"
      data-bottom-bar={isCompact || undefined}
      data-side-rail={besideRail || undefined}
      data-step={key}
      data-testid="app-tour"
      role="dialog"
      style={besideRail ? { "--tour-rail-width": `${MEDIUM_RAIL_WIDTH}px` } : undefined}
    >
      <div aria-hidden="true">
        {key === "swipe" && <SwipeArt swapped={swapped} />}
        {key === "hold" && <HoldArt />}
        {key === "settings" && <SettingsArt />}
      </div>
      <div aria-live="polite" className="app-tour__text">
        <p className="app-tour__count">
          {polyglot.t("app_tour.step_count", {
            current: step + 1,
            total: APP_TOUR_STEPS.length,
          })}
        </p>
        <h2 className="app-tour__title" id={titleId}>
          {polyglot.t(`app_tour.${key}_title`)}
        </h2>
        <p className="app-tour__body" id={bodyId}>
          {polyglot.t(bodyKey)}
        </p>
        {/* The phone's own AI may have to be downloaded, or turned on, before the first summary. */}
        {isNative && key === "hold" && !phoneWrites && (
          <div className="app-tour__phone-ai">
            <p className="app-tour__body">
              <PhoneAiStatus polyglot={polyglot} />
            </p>
            <PhoneAiDownload polyglot={polyglot} />
          </div>
        )}
      </div>
      <div className="app-tour__actions">
        <button
          className="app-tour__button app-tour__button--quiet"
          data-testid="app-tour-skip"
          type="button"
          onClick={closeAppTour}
        >
          {polyglot.t("app_tour.skip")}
        </button>
        <span className="app-tour__spacer" />
        {step > 0 && (
          <button className="app-tour__button" type="button" onClick={() => goTo(-1)}>
            {polyglot.t("app_tour.back")}
          </button>
        )}
        <button
          ref={primaryRef}
          className="app-tour__button app-tour__button--primary"
          data-testid="app-tour-next"
          type="button"
          onClick={() => goTo(1)}
        >
          {polyglot.t(isLast ? "app_tour.done" : "app_tour.next")}
        </button>
      </div>
    </div>,
    document.body,
  )
}

export default AppTour
