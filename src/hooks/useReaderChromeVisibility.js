import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"

import useScreenWidth, { hasCoarsePointerState } from "@/hooks/useScreenWidth"
import {
  calculateChromeVisibility,
  getInitialChromeVisibility,
  READER_CHROME_VISIBILITY_STATES,
} from "@/utils/reader-chrome-visibility"

/**
 * Resolves the scrollable element from either the forwarded ref or DOM hierarchy.
 */
export function resolveScrollElement(scrollContainerRef, fallbackRef) {
  if (scrollContainerRef?.current?.getScrollElement) {
    const el = scrollContainerRef.current.getScrollElement()
    if (el?.isConnected) {
      return el
    }
  }
  if (
    scrollContainerRef?.current instanceof HTMLElement &&
    scrollContainerRef.current.isConnected
  ) {
    return scrollContainerRef.current
  }
  const fallbackNode = fallbackRef?.current
  if (fallbackNode?.isConnected) {
    const simplebarWrapper = fallbackNode.closest(".simplebar-content-wrapper")
    if (simplebarWrapper) {
      return simplebarWrapper
    }
    const nativeScroll = fallbackNode.closest(".adaptive-scroll-area-native")
    if (nativeScroll) {
      return nativeScroll
    }
    const container = fallbackNode.closest(".scroll-container")
    if (container) {
      return (
        container.querySelector(".simplebar-content-wrapper") ||
        container.querySelector(".adaptive-scroll-area-native") ||
        container
      )
    }
  }
  return null
}

/**
 * The scroll state the hook keeps between scroll events. getInitialChromeVisibility names the
 * visibility field `isVisible`, while the hook reads and writes `isCurrentlyVisible` (which
 * calculateChromeVisibility defaults to true), so both names appear while the initial snapshot is
 * in place.
 *
 * @typedef {{ state: string, isVisible?: boolean, isCurrentlyVisible?: boolean,
 *   accumulatedDelta: number, lastScrollTop: number }} ChromeScrollState
 */

/**
 * Hook to manage interaction-aware reader chrome auto-hide and immediate return.
 *
 * @param {object} params
 * @param {import("react").RefObject} params.actionButtonsRef - Ref to the .action-buttons element.
 * @param {string|number} [params.articleId] - ID of current article to trigger reset.
 * @param {boolean} [params.immersive=false] - Whether the immersive reader layout is active.
 * @param {boolean} [params.isForcedVisible=false] - Whether menus, dropdowns, or lightbox force visibility.
 * @param {import("react").RefObject} [params.scrollContainerRef] - Ref to AdaptiveScrollArea.
 * @returns {{ isVisible: boolean, visibilityState: string }}
 */
export default function useReaderChromeVisibility({
  actionButtonsRef,
  articleId,
  immersive = false,
  isForcedVisible = false,
  scrollContainerRef,
}) {
  const { isBelowMedium } = useScreenWidth()
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  // AdaptiveScrollArea replaces the scroll node when this mode changes.
  const nativeScroll = isBelowMedium || hasCoarsePointer
  const [isVisible, setIsVisible] = useState(true)
  const [visibilityState, setVisibilityState] = useState(READER_CHROME_VISIBILITY_STATES.VISIBLE)
  const [isFocusedWithin, setIsFocusedWithin] = useState(false)
  const [prevArticleId, setPrevArticleId] = useState(articleId)

  // Adjust state during render when article changes (React 19 recommendation)
  if (articleId !== prevArticleId) {
    setPrevArticleId(articleId)
    setIsVisible(true)
    setVisibilityState(READER_CHROME_VISIBILITY_STATES.VISIBLE)
  }

  const scrollStateRef = useRef(/** @type {ChromeScrollState} */ (getInitialChromeVisibility()))
  const isFocusedWithinRef = useRef(isFocusedWithin)
  useEffect(() => {
    isFocusedWithinRef.current = isFocusedWithin
  }, [isFocusedWithin])

  const isForcedVisibleRef = useRef(isForcedVisible)
  useEffect(() => {
    isForcedVisibleRef.current = isForcedVisible
    if (isForcedVisible) {
      scrollStateRef.current.accumulatedDelta = 0
      scrollStateRef.current.isCurrentlyVisible = true
    }
  }, [isForcedVisible])

  const rAFRef = useRef(/** @type {number | null} */ (null))

  // Reset scroll accumulation when article changes
  useEffect(() => {
    scrollStateRef.current = getInitialChromeVisibility()
  }, [articleId])

  // Track keyboard focus within action-buttons container
  useEffect(() => {
    const handleFocusIn = (event) => {
      const node = actionButtonsRef?.current
      if (node?.contains(event.target)) {
        isFocusedWithinRef.current = true
        setIsFocusedWithin(true)
        scrollStateRef.current.accumulatedDelta = 0
        scrollStateRef.current.isCurrentlyVisible = true
      } else if (isFocusedWithinRef.current) {
        isFocusedWithinRef.current = false
        setIsFocusedWithin(false)
        setVisibilityState((prev) =>
          prev === READER_CHROME_VISIBILITY_STATES.FORCED_VISIBLE_INTERACTION
            ? READER_CHROME_VISIBILITY_STATES.VISIBLE
            : prev,
        )
      }
    }

    const handleFocusOut = (event) => {
      const node = actionButtonsRef?.current
      if (
        node?.contains(event.target) &&
        (!event.relatedTarget || !node.contains(event.relatedTarget))
      ) {
        isFocusedWithinRef.current = false
        setIsFocusedWithin(false)
        setVisibilityState((prev) =>
          prev === READER_CHROME_VISIBILITY_STATES.FORCED_VISIBLE_INTERACTION
            ? READER_CHROME_VISIBILITY_STATES.VISIBLE
            : prev,
        )
      }
    }

    document.addEventListener("focusin", handleFocusIn)
    document.addEventListener("focusout", handleFocusOut)

    return () => {
      document.removeEventListener("focusin", handleFocusIn)
      document.removeEventListener("focusout", handleFocusOut)
    }
  }, [actionButtonsRef])

  // Manage passive scroll listener with rAF batching
  useEffect(() => {
    // Immersive controls mount before their sibling SimpleBar publishes its ref.
    const scrollElement =
      resolveScrollElement(scrollContainerRef, actionButtonsRef) ??
      (immersive &&
        actionButtonsRef.current
          ?.closest("article")
          ?.querySelector(":scope > .scroll-container .simplebar-content-wrapper"))
    if (!scrollElement) {
      return
    }

    // Sync initial scroll position
    scrollStateRef.current.lastScrollTop = scrollElement.scrollTop
    let width = scrollElement.clientWidth
    let jumpGraceUntil = 0

    const handleScroll = () => {
      rAFRef.current = null
      const currentScrollTop = scrollElement.scrollTop
      // Folding the phone reflows the text and puts the same line back at the top
      // (useReaderResizeAnchor): nobody scrolled, so the controls stay as they were.
      if (scrollElement.clientWidth !== width) {
        width = scrollElement.clientWidth
        scrollStateRef.current.lastScrollTop = currentScrollTop
        scrollStateRef.current.accumulatedDelta = 0
        return
      }
      const atEnd =
        immersive &&
        currentScrollTop > 0 &&
        currentScrollTop + scrollElement.clientHeight >= scrollElement.scrollHeight - 1
      if (!atEnd && Date.now() < jumpGraceUntil) {
        scrollStateRef.current.lastScrollTop = currentScrollTop
        scrollStateRef.current.accumulatedDelta = 0
        return
      }
      const effectiveForcedVisible = isForcedVisibleRef.current || isFocusedWithinRef.current

      const result = atEnd
        ? {
            accumulatedDelta: 0,
            lastScrollTop: currentScrollTop,
            isVisible: false,
            state: READER_CHROME_VISIBILITY_STATES.HIDDEN_BY_SCROLL,
          }
        : calculateChromeVisibility({
            ...(immersive ? { showTopThreshold: 0, downThreshold: 32, upThreshold: 16 } : {}),
            accumulatedDelta: scrollStateRef.current.accumulatedDelta,
            currentScrollTop,
            isCurrentlyVisible: scrollStateRef.current.isCurrentlyVisible,
            isForcedVisible: effectiveForcedVisible,
            lastScrollTop: scrollStateRef.current.lastScrollTop,
          })

      scrollStateRef.current = {
        accumulatedDelta: result.accumulatedDelta,
        isCurrentlyVisible: result.isVisible,
        lastScrollTop: result.lastScrollTop,
        state: result.state,
      }

      setIsVisible((prev) => (prev === result.isVisible ? prev : result.isVisible))
      setVisibilityState((prev) => (prev === result.state ? prev : result.state))
    }

    const onScroll = () => {
      if (rAFRef.current !== null) {
        return
      }
      rAFRef.current = globalThis.requestAnimationFrame(handleScroll)
    }

    const reveal = (event) => {
      if (
        !immersive ||
        !event.target.closest(".article-body") ||
        event.target.closest("a, button, img") ||
        scrollElement.scrollTop + scrollElement.clientHeight >= scrollElement.scrollHeight - 1
      ) {
        return
      }
      scrollStateRef.current = {
        ...getInitialChromeVisibility(),
        isCurrentlyVisible: true,
        lastScrollTop: scrollElement.scrollTop,
      }
      setIsVisible(true)
      setVisibilityState(READER_CHROME_VISIBILITY_STATES.VISIBLE)
    }
    // A replacement scroller can start at the top without emitting a scroll event.
    if (immersive && scrollElement.scrollTop === 0) {
      onScroll()
    }
    const handleJump = () => {
      jumpGraceUntil = Date.now() + 800
      scrollStateRef.current.lastScrollTop = scrollElement.scrollTop
      scrollStateRef.current.accumulatedDelta = 0
    }
    scrollElement.addEventListener("click", reveal)
    scrollElement.addEventListener("nf-reader-jump", handleJump)
    scrollElement.addEventListener("scroll", onScroll, { passive: true })

    return () => {
      scrollElement.removeEventListener("click", reveal)
      scrollElement.removeEventListener("nf-reader-jump", handleJump)
      scrollElement.removeEventListener("scroll", onScroll)
      if (rAFRef.current !== null) {
        globalThis.cancelAnimationFrame(rAFRef.current)
        rAFRef.current = null
      }
    }
  }, [actionButtonsRef, articleId, immersive, nativeScroll, scrollContainerRef])

  const effectiveIsVisible = isForcedVisible || isFocusedWithin || isVisible
  const effectiveState =
    isForcedVisible || isFocusedWithin
      ? READER_CHROME_VISIBILITY_STATES.FORCED_VISIBLE_INTERACTION
      : visibilityState === READER_CHROME_VISIBILITY_STATES.FORCED_VISIBLE_INTERACTION
        ? READER_CHROME_VISIBILITY_STATES.VISIBLE
        : visibilityState

  return { isVisible: effectiveIsVisible, visibilityState: effectiveState }
}
