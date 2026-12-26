import { useCallback, useEffect, useLayoutEffect, useRef } from "react"

import { markEntriesAsRead } from "@/hooks/useEntryActions"

const READ_UPDATE_BATCH_DELAY_MS = 50

// How long the rows may take to find their places after stories left the list.
const LIST_SETTLE_MS = 300
// What the reader does to scroll; each comes before the scroll itself.
const SCROLL_INPUTS = ["wheel", "touchmove", "pointerdown", "keydown"]
const VISIBLE_SHARE = 0.2
// A story that leaves the screen later than this after the last scroll was moved by the page.
const SCROLL_RECENT_MS = 500

const hasJustScrolled = ({ at }) => performance.now() - at < SCROLL_RECENT_MS

const isOnScreen = (element, rootRect) => {
  const { bottom, height, top } = element.getBoundingClientRect()
  const shown = Math.min(bottom, rootRect.bottom) - Math.max(top, rootRect.top)
  return height > 0 && shown >= height * VISIBLE_SHARE
}

/**
 * Marks as read the stories the reader scrolls past, and no others: a story that goes above the
 * screen because the page changed (a story left the list, a section folded, the window turned) was
 * not read, nor was one that is still on screen.
 *
 * @param {import("react").RefObject<HTMLElement>} rootRef - The scroll container.
 * @param {{ id: number }[]} entries - The stories of the list, as it shows them.
 */
const useReadOnScroll = (rootRef, entries) => {
  const observerRef = useRef(null)
  const suspendedRef = useRef(false)
  const observerRootRef = useRef(null)
  // The width the stories were last seen at. A page that changes width (a story opens beside it, the
  // phone turns) moves its stories without a scroll: the ones that end up above were not read.
  const rootWidthRef = useRef(0)
  // A story that leaves the list (muted, read elsewhere) pulls the ones under it up without a
  // scroll: until the rows settle or the reader scrolls, none of that movement is the reader's.
  const settleRef = useRef(null)
  const entryIdsRef = useRef(new Set())
  const entryByElementRef = useRef(new Map())
  const wasVisibleRef = useRef(new WeakSet())
  const lastScrollRef = useRef({ at: 0, stopListening: null })
  const pendingEntriesRef = useRef(new Map())
  const flushTimerRef = useRef(null)

  const flushPendingEntries = useCallback(() => {
    flushTimerRef.current = null
    const entries = [...pendingEntriesRef.current.values()]
    pendingEntriesRef.current.clear()
    markEntriesAsRead(entries)
  }, [])

  // Keeps up with what is on screen when it was the page that moved the stories. Marks nothing.
  const noteLayout = useCallback((observerEntries) => {
    for (const { isIntersecting, target } of observerEntries) {
      if (isIntersecting) {
        wasVisibleRef.current.add(target)
      } else {
        wasVisibleRef.current.delete(target)
      }
    }
  }, [])

  const queueEntry = useCallback(
    (entry) => {
      pendingEntriesRef.current.set(entry.id, entry)
      if (flushTimerRef.current !== null) {
        return
      }

      flushTimerRef.current = globalThis.setTimeout(flushPendingEntries, READ_UPDATE_BATCH_DELAY_MS)
    },
    [flushPendingEntries],
  )

  const getObserver = useCallback(() => {
    const root = rootRef.current
    if (!root || typeof IntersectionObserver === "undefined") {
      return null
    }
    if (observerRef.current && observerRootRef.current === root) {
      return observerRef.current
    }

    observerRef.current?.disconnect()
    entryByElementRef.current = new Map()
    wasVisibleRef.current = new WeakSet()
    observerRootRef.current = root
    rootWidthRef.current = root.clientWidth
    lastScrollRef.current.stopListening?.()
    const lastScroll = { at: 0, stopListening: null }
    const noteScroll = () => {
      lastScroll.at = performance.now()
    }
    // In the capture phase, before the virtual list hears the scroll: it takes rows out at once.
    root.addEventListener("scroll", noteScroll, { capture: true, passive: true })
    lastScroll.stopListening = () =>
      root.removeEventListener("scroll", noteScroll, { capture: true })
    lastScrollRef.current = lastScroll
    observerRef.current = new IntersectionObserver(
      (observerEntries, observer) => {
        if (suspendedRef.current) {
          return
        }
        const isMovedByLayout =
          settleRef.current ||
          root.clientWidth !== rootWidthRef.current ||
          !hasJustScrolled(lastScroll)
        rootWidthRef.current = root.clientWidth
        if (isMovedByLayout) {
          noteLayout(observerEntries)
          return
        }
        for (const observerEntry of observerEntries) {
          const element = observerEntry.target
          if (observerEntry.isIntersecting) {
            wasVisibleRef.current.add(element)
            continue
          }

          const entry = entryByElementRef.current.get(element)
          const movedAboveViewport =
            observerEntry.rootBounds &&
            observerEntry.boundingClientRect.top < observerEntry.rootBounds.top

          if (entry && wasVisibleRef.current.has(element) && movedAboveViewport) {
            queueEntry(entry)
            observer.unobserve(element)
            entryByElementRef.current.delete(element)
            wasVisibleRef.current.delete(element)
          }
        }
      },
      { root, threshold: VISIBLE_SHARE },
    )

    return observerRef.current
  }, [noteLayout, queueEntry, rootRef])

  const observeRead = useCallback(
    (element, entry) => {
      const observer = getObserver()
      if (!observer || !element) {
        return
      }

      entryByElementRef.current.set(element, entry)
      observer.observe(element)

      return () => {
        const root = observerRootRef.current
        const observedEntry = entryByElementRef.current.get(element)
        const movedAboveViewport =
          !suspendedRef.current &&
          !settleRef.current &&
          observedEntry &&
          wasVisibleRef.current.has(element) &&
          element.isConnected &&
          root?.isConnected &&
          root.clientWidth === rootWidthRef.current &&
          hasJustScrolled(lastScrollRef.current) &&
          element.getBoundingClientRect().top < root.getBoundingClientRect().top &&
          !isOnScreen(element, root.getBoundingClientRect())

        observer.unobserve(element)
        entryByElementRef.current.delete(element)
        wasVisibleRef.current.delete(element)

        if (movedAboveViewport) {
          queueEntry(observedEntry)
        }
      }
    },
    [getObserver, queueEntry],
  )

  useLayoutEffect(() => {
    const previousIds = entryIdsRef.current
    entryIdsRef.current = new Set(entries.map(({ id }) => id))
    if ([...previousIds].every((id) => entryIdsRef.current.has(id))) {
      return
    }
    settleRef.current?.cancel()
    const root = observerRootRef.current
    if (!root) {
      return
    }
    const listeners = new AbortController()
    let timer = null
    const cancel = () => {
      listeners.abort()
      globalThis.clearTimeout(timer)
      settleRef.current = null
    }
    // Not a fresh look at the screen: by the time a wheel is heard, the page has already moved.
    const settle = () => {
      cancel()
      if (!suspendedRef.current) {
        noteLayout(observerRef.current?.takeRecords() ?? [])
      }
    }
    timer = globalThis.setTimeout(settle, LIST_SETTLE_MS)
    for (const type of SCROLL_INPUTS) {
      root.addEventListener(type, settle, { passive: true, signal: listeners.signal })
    }
    settleRef.current = { cancel }
  }, [entries, noteLayout])

  useEffect(
    () => () => {
      settleRef.current?.cancel()
      lastScrollRef.current.stopListening?.()
      observerRef.current?.disconnect()
      observerRef.current = null
      observerRootRef.current = null
      if (flushTimerRef.current !== null) {
        globalThis.clearTimeout(flushTimerRef.current)
      }
      if (pendingEntriesRef.current.size > 0) {
        flushPendingEntries()
      }
    },
    [flushPendingEntries],
  )

  const suspendReadOnScroll = useCallback(() => {
    suspendedRef.current = true
    wasVisibleRef.current = new WeakSet()
    pendingEntriesRef.current.clear()
    if (flushTimerRef.current !== null) {
      globalThis.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
  }, [])
  const resumeReadOnScroll = useCallback(() => {
    if (suspendedRef.current) {
      observerRef.current?.takeRecords()
      wasVisibleRef.current = new WeakSet()
      suspendedRef.current = false
    }
  }, [])
  return { observeRead, suspendReadOnScroll, resumeReadOnScroll }
}

export default useReadOnScroll
