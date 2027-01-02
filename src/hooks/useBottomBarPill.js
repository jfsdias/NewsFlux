import { useCallback, useEffect, useRef, useState } from "react"

import {
  calculateChromeVisibility,
  getInitialChromeVisibility,
  READER_CHROME_VISIBILITY_STATES,
} from "@/utils/reader-chrome-visibility"

// DESIGN.md §6.1: on scroll the bottom bar shrinks to a compact pill after about 24px of downward
// scroll and comes back on upward scroll or a tap. The thresholds below reuse the reader chrome's
// scroll rules (src/utils/reader-chrome-visibility.js, the same engine the reader rail and the
// list header use), so every bar in the app hides and returns with the same feel; only the numbers
// differ. The gap between the down (24px) and up (14px) thresholds is the hysteresis that stops the
// pill flickering on tiny scroll jitters.
const BOTTOM_BAR_PILL_SHOW_TOP_THRESHOLD = 24
const BOTTOM_BAR_PILL_DOWN_THRESHOLD = 24
const BOTTOM_BAR_PILL_UP_THRESHOLD = 14

// Only a user gesture can shrink the bar. A scroll delta counts as user-driven if it arrives
// within USER_SCROLL_WINDOW_MS of the last wheel / scrolling-key / pointer-on-the-scroller
// input, OR while a touch is active, OR within TOUCH_MOMENTUM_WINDOW_MS after the last touchend
// (iOS keeps momentum-scrolling well past the finger lift). Anything else is programmatic — scroll
// restoration, scrollToIndex, a scrollTop assignment — and is ignored: the bar state and the
// accumulation are left unchanged (the top zone below still applies regardless of source).
const USER_SCROLL_WINDOW_MS = 800
const TOUCH_MOMENTUM_WINDOW_MS = 2500
const SCROLLING_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "])

// Arco keeps a closed modal's wrapper mounted with display:none; dropdown/select popups unmount
// when closed. Anything visible from this list counts as an open sheet or menu.
const OPEN_OVERLAY_SELECTOR = [
  ".arco-modal-wrapper",
  ".arco-drawer-wrapper",
  ".arco-trigger-popup-wrapper",
  ".arco-select-popup",
  ".arco-dropdown",
  ".arco-picker-popup",
].join(",")

const isOverlayOpen = () => {
  if (typeof document === "undefined") {
    return false
  }
  for (const element of document.querySelectorAll(OPEN_OVERLAY_SELECTOR)) {
    if (!element.isConnected || element.getClientRects().length === 0) {
      continue
    }
    const style = globalThis.getComputedStyle(element)
    if (style.display !== "none" && style.visibility !== "hidden") {
      return true
    }
  }
  return false
}

// The page's main scroll container: the list's AdaptiveScrollArea (native node or SimpleBar
// wrapper) inside main#main-content, or the page root that scrolls itself (e.g. Sources).
const resolveMainScrollElement = () => {
  const main = document.querySelector("#main-content")
  if (!main) {
    return document.scrollingElement ?? null
  }
  const scroller = main.querySelector(".adaptive-scroll-area-native, .simplebar-content-wrapper")
  if (scroller) {
    return scroller
  }
  for (const element of main.querySelectorAll("*")) {
    if (element.scrollHeight > element.clientHeight + 1) {
      const { overflowY } = globalThis.getComputedStyle(element)
      if (overflowY === "auto" || overflowY === "scroll") {
        return element
      }
    }
  }
  return document.scrollingElement ?? null
}

/**
 * Drives the compact bottom navigation's pill state (DESIGN.md §6.1).
 *
 * The bar is fully shown at the top of the page (scrollTop < 24), whenever a sheet/menu is open
 * (isForcedVisible or any visible Arco overlay) and while keyboard focus is inside the bar. It
 * shrinks to a pill after 24px of downward scroll in the page's scroll container and returns after
 * 14px of upward scroll or via restore() (a tap on the pill).
 *
 * @param {object} params
 * @param {boolean} params.enabled - Only the rendered bar tracks scroll.
 * @param {boolean} [params.isForcedVisible=false] - A sheet/menu is open (settings, add feed, ...).
 * @param {import("react").RefObject<HTMLElement | null>} params.navRef - The <nav> element.
 * @param {string} [params.resetKey] - Route change: the bar starts fully shown on a new page.
 * @returns {{ isPill: boolean, restore: () => void }}
 */
export default function useBottomBarPill({ enabled, isForcedVisible = false, navRef, resetKey }) {
  const [isPill, setIsPill] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  const [previousResetKey, setPreviousResetKey] = useState(resetKey)

  // Scroll state is tracked per scroll container (each page mounts its own), keyed weakly so a
  // replaced container simply starts fresh.
  const scrollStateRef = useRef(new WeakMap())
  const activeElementRef = useRef(null)
  const forcedRef = useRef({ isForcedVisible, focusWithin, overlay: false })
  const frameRef = useRef(null)

  // A new page starts fully shown (adjusting state during render, as React recommends).
  if (resetKey !== previousResetKey) {
    setPreviousResetKey(resetKey)
    setIsPill(false)
  }

  useEffect(() => {
    forcedRef.current.isForcedVisible = isForcedVisible
    if (isForcedVisible) {
      // The bar is fully shown while forced (see the returned value); resetting the accumulation
      // here means the next 24px of downward scroll is what pills it again.
      const { current: element } = activeElementRef
      if (element) {
        scrollStateRef.current.set(element, {
          ...getInitialChromeVisibility(),
          lastScrollTop: element.scrollTop,
        })
      }
    }
  }, [isForcedVisible])

  // Keyboard focus inside the bar keeps it fully shown (mouse focus does not: a tap on the pill
  // expands the bar and must not pin it open while the user scrolls on).
  useEffect(() => {
    if (!enabled) {
      return
    }
    const nav = navRef?.current
    if (!nav) {
      return
    }
    const keyboardModalityRef = { current: false }
    const onKeyDown = () => {
      keyboardModalityRef.current = true
    }
    const onPointerDown = () => {
      keyboardModalityRef.current = false
    }
    const handleFocusIn = (event) => {
      if (keyboardModalityRef.current && nav.contains(event.target)) {
        forcedRef.current.focusWithin = true
        setFocusWithin(true)
        const { current: element } = activeElementRef
        if (element) {
          scrollStateRef.current.set(element, {
            ...getInitialChromeVisibility(),
            lastScrollTop: element.scrollTop,
          })
        }
        setIsPill(false)
      }
    }
    const handleFocusOut = (event) => {
      if (
        nav.contains(event.target) &&
        (!event.relatedTarget || !nav.contains(event.relatedTarget))
      ) {
        forcedRef.current.focusWithin = false
        setFocusWithin(false)
      }
    }
    document.addEventListener("keydown", onKeyDown, { capture: true })
    document.addEventListener("pointerdown", onPointerDown, { capture: true })
    document.addEventListener("focusin", handleFocusIn)
    document.addEventListener("focusout", handleFocusOut)
    return () => {
      document.removeEventListener("keydown", onKeyDown, { capture: true })
      document.removeEventListener("pointerdown", onPointerDown, { capture: true })
      document.removeEventListener("focusin", handleFocusIn)
      document.removeEventListener("focusout", handleFocusOut)
    }
  }, [enabled, navRef])

  // Track the page's scroll container: every page scrolls inside main#main-content (its own
  // AdaptiveScrollArea or page root), and scroll events do not bubble, so listen in the capture
  // phase on the document and read the event's target. Reads are batched to one per frame.
  useEffect(() => {
    if (!enabled) {
      return
    }

    // Adopt the page's scroll container eagerly, while it is still at its initial position, so the
    // first scroll event already has a correct lastScrollTop to diff against. A route change
    // swaps the container; the observer below re-adopts once the old one is disconnected.
    const adoptScrollElement = () => {
      const element = resolveMainScrollElement()
      if (element && element !== activeElementRef.current) {
        activeElementRef.current = element
        scrollStateRef.current.set(element, {
          ...getInitialChromeVisibility(),
          lastScrollTop: element.scrollTop,
        })
      }
    }
    adoptScrollElement()

    // User-gesture tracking: only wheel / scrolling-key / pointer-on-the-scroller input and
    // active touches count; the timestamps gate whether a scroll delta is user-driven (see update).
    const lastGestureRef = { current: -Infinity }
    const touchStateRef = { active: false, lastEndAt: -Infinity }
    const noteGesture = () => {
      lastGestureRef.current = Date.now()
    }
    const handlePointerDown = (event) => {
      const { current: element } = activeElementRef
      if (element && event.target instanceof Node && element.contains(event.target)) {
        noteGesture()
      }
    }
    const handleKeyDown = (event) => {
      const { target } = event
      const editable =
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      if (!editable && SCROLLING_KEYS.has(event.key)) {
        noteGesture()
      }
    }
    const handleWheel = () => noteGesture()
    const handleTouchStart = () => {
      touchStateRef.active = true
      noteGesture()
    }
    const handleTouchMove = () => noteGesture()
    const handleTouchEnd = () => {
      touchStateRef.active = false
      touchStateRef.lastEndAt = Date.now()
    }

    // A scroll delta is user-driven if it arrives within USER_SCROLL_WINDOW_MS of the last
    // wheel/key/pointer input, while a touch is active, or within TOUCH_MOMENTUM_WINDOW_MS after
    // the last touchend (iOS momentum scrolling continues past the finger lift).
    const isUserScrollDelta = () => {
      const now = Date.now()
      return (
        touchStateRef.active ||
        now - lastGestureRef.current <= USER_SCROLL_WINDOW_MS ||
        now - touchStateRef.lastEndAt <= TOUCH_MOMENTUM_WINDOW_MS
      )
    }

    const resolveScrollElement = (event) => {
      const { target } = event
      const element =
        target instanceof Element ? target : (document.scrollingElement ?? document.documentElement)
      if (!element) {
        return null
      }
      if (element === document.scrollingElement) {
        return element
      }
      return element.closest("#main-content") ? element : null
    }

    const update = () => {
      frameRef.current = null
      const element = activeElementRef.current
      if (!element || !element.isConnected) {
        adoptScrollElement()
        return
      }
      const previous = scrollStateRef.current.get(element) ?? {
        ...getInitialChromeVisibility(),
        lastScrollTop: element.scrollTop,
      }
      const currentScrollTop = element.scrollTop
      const inTopZone = currentScrollTop <= BOTTOM_BAR_PILL_SHOW_TOP_THRESHOLD
      if (!inTopZone && !isUserScrollDelta()) {
        // Programmatic scroll (scroll restoration, scrollToIndex, scrollTop assignment): ignore
        // the delta entirely — the bar state and accumulation are unchanged; only the position is
        // tracked so the next real delta diffs correctly. The top zone below still applies
        // regardless of source.
        scrollStateRef.current.set(element, { ...previous, lastScrollTop: currentScrollTop })
        return
      }
      const forced =
        forcedRef.current.isForcedVisible || forcedRef.current.focusWithin || isOverlayOpen()
      // The shared engine zeroes the accumulation inside its top zone, which would make a slow
      // descent need ~48px (the in-zone descent is discarded). Pass a 0 top threshold so the
      // accumulation counts from the top of the page, then force visible while still inside the
      // 24px top zone: the bar always shows at scrollTop <= 24 and shrinks ~24px past the top.
      const raw = calculateChromeVisibility({
        accumulatedDelta: previous.accumulatedDelta,
        currentScrollTop,
        isCurrentlyVisible: previous.isVisible,
        isForcedVisible: forced,
        lastScrollTop: previous.lastScrollTop,
        showTopThreshold: 0,
        downThreshold: BOTTOM_BAR_PILL_DOWN_THRESHOLD,
        upThreshold: BOTTOM_BAR_PILL_UP_THRESHOLD,
      })
      const result = inTopZone
        ? {
            ...raw,
            state: READER_CHROME_VISIBILITY_STATES.VISIBLE,
            isVisible: true,
          }
        : raw
      scrollStateRef.current.set(element, result)
      setIsPill((prev) => (prev === !result.isVisible ? prev : !result.isVisible))
    }

    const handleScroll = (event) => {
      const element = resolveScrollElement(event)
      if (!element) {
        return
      }
      if (activeElementRef.current !== element) {
        activeElementRef.current = element
        if (!scrollStateRef.current.has(element)) {
          scrollStateRef.current.set(element, {
            ...getInitialChromeVisibility(),
            lastScrollTop: element.scrollTop,
          })
        }
      }
      if (frameRef.current === null) {
        frameRef.current = globalThis.requestAnimationFrame(update)
      }
    }

    document.addEventListener("scroll", handleScroll, { capture: true, passive: true })
    document.addEventListener("wheel", handleWheel, { capture: true, passive: true })
    document.addEventListener("touchstart", handleTouchStart, { capture: true, passive: true })
    document.addEventListener("touchmove", handleTouchMove, { capture: true, passive: true })
    document.addEventListener("touchend", handleTouchEnd, { capture: true, passive: true })
    document.addEventListener("touchcancel", handleTouchEnd, { capture: true, passive: true })
    document.addEventListener("pointerdown", handlePointerDown, { capture: true, passive: true })
    document.addEventListener("keydown", handleKeyDown, { capture: true })
    return () => {
      document.removeEventListener("scroll", handleScroll, { capture: true })
      document.removeEventListener("wheel", handleWheel, { capture: true })
      document.removeEventListener("touchstart", handleTouchStart, { capture: true })
      document.removeEventListener("touchmove", handleTouchMove, { capture: true })
      document.removeEventListener("touchend", handleTouchEnd, { capture: true })
      document.removeEventListener("touchcancel", handleTouchEnd, { capture: true })
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true })
      document.removeEventListener("keydown", handleKeyDown, { capture: true })
      if (frameRef.current !== null) {
        globalThis.cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    }
  }, [enabled])

  // Sheets and menus can open without any scroll (the bar must expand then too), so watch the DOM
  // for overlay wrappers appearing, disappearing or toggling display.
  useEffect(() => {
    if (!enabled || typeof MutationObserver === "undefined") {
      return
    }
    const reevaluate = () => {
      // A route change swaps the page's scroll container: re-adopt it while it is still at its
      // initial position so the next scroll event diffs correctly.
      if (activeElementRef.current && !activeElementRef.current.isConnected) {
        const element = resolveMainScrollElement()
        if (element) {
          activeElementRef.current = element
          scrollStateRef.current.set(element, {
            ...getInitialChromeVisibility(),
            lastScrollTop: element.scrollTop,
          })
        }
      }
      const overlay = isOverlayOpen()
      const wasForced = forcedRef.current.overlay
      forcedRef.current.overlay = overlay
      if (overlay && !wasForced) {
        const element = activeElementRef.current
        if (element) {
          scrollStateRef.current.set(element, {
            ...getInitialChromeVisibility(),
            lastScrollTop: element.scrollTop,
          })
        }
        setIsPill(false)
      }
    }
    const observer = new MutationObserver(reevaluate)
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["style", "class"],
      childList: true,
      subtree: true,
    })
    return () => observer.disconnect()
  }, [enabled])

  // A tap on the pill brings the full bar back; the next 24px of downward scroll pills it again.
  const restore = useCallback(() => {
    const element = activeElementRef.current
    if (element) {
      scrollStateRef.current.set(element, {
        ...getInitialChromeVisibility(),
        lastScrollTop: element.scrollTop,
      })
    }
    setIsPill(false)
  }, [])

  const forced = isForcedVisible || focusWithin
  return { isPill: enabled && !forced && isPill, restore }
}
