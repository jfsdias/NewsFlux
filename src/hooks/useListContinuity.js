import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import {
  getContinuityResetRevision,
  readingContinuityState,
  saveReadingContinuity,
} from "@/store/readingContinuityState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import createThrottle from "@/utils/throttle"

const CAPTURE_THROTTLE_MS = 400
// How long to wait for the story to be on the page, and then for the rows around it to settle.
const RESUME_WAIT_MS = 2000
const RESUME_SETTLE_MS = 500
const VIRTUAL_ITEM = '[role="list"] > * > *'

const findStory = (root, entryId) =>
  root?.querySelector(`[data-entry-id="${CSS.escape(entryId)}"]`) ?? null

/** How far below the top of its virtual item a story starts: a magazine page holds many. */
const getPlaceInItem = (story) => {
  const item = story.closest(VIRTUAL_ITEM)
  return item ? story.getBoundingClientRect().top - item.getBoundingClientRect().top : 0
}

export default function useListContinuity({
  account,
  snapshot,
  ready,
  entries,
  toVirtualIndex,
  scrollRef,
  scrollRootRevision,
  virtualizerRef,
  suspendReadOnScroll,
  resumeReadOnScroll,
}) {
  const [saved, setCandidate] = useState(null)
  const storage = useStore(readingContinuityState)
  const generation = useRef(0)
  const canCapture = useRef(false)
  const interacted = useRef(false)
  const captureRevision = useRef(-1)
  const scopeRef = useRef(null)
  const accountRef = useRef(null)
  const resumeFrameRef = useRef(null)
  useEffect(() => () => globalThis.cancelAnimationFrame(resumeFrameRef.current), [snapshot])
  useEffect(() => {
    const current = ++generation.current
    canCapture.current = false
    interacted.current = false
    scopeRef.current = null
    accountRef.current = null
    resumeReadOnScroll()
    if (!account || !snapshot || !ready) {
      return
    }
    void Promise.all([continuityFingerprint(snapshot), continuityFingerprint(account)])
      .then(([scope, accountHash]) => {
        if (!scope || !accountHash || current !== generation.current) {
          return null
        }
        accountRef.current = accountHash
        scopeRef.current = scope
        const record = readingContinuityState
          .get()
          .records.find(
            (item) => item.account === accountHash && item.kind === "list" && item.scope === scope,
          )
        if (!interacted.current) {
          setCandidate(record ? { record, account, snapshot } : null)
        }
        return null
      })
      .catch(() => {})
    return () => {
      generation.current++
    }
  }, [account, snapshot, ready, resumeReadOnScroll])
  useEffect(() => {
    const node = scrollRef.current
    if (!node || !account || !ready) {
      return
    }
    const enable = (event) => {
      if (!event.isTrusted || event.target?.closest?.("[data-continuity-resume]")) {
        return
      }
      interacted.current = true
      setCandidate(null)
      canCapture.current = true
      captureRevision.current = getContinuityResetRevision()
      resumeReadOnScroll()
    }
    const capture = () => {
      if (
        !canCapture.current ||
        captureRevision.current !== getContinuityResetRevision() ||
        !scopeRef.current ||
        !accountRef.current
      ) {
        return
      }
      const rect = node.getBoundingClientRect()
      const visible = [...node.querySelectorAll("[data-entry-id]")].find((element) => {
        const bounds = element.getBoundingClientRect()
        return bounds.bottom > rect.top && bounds.top < rect.bottom
      })
      const entryId = Number(visible?.dataset.entryId)
      if (!Number.isSafeInteger(entryId) || entryId <= 0) {
        return
      }
      const offset = Math.max(
        0,
        Math.min(10_000_000, rect.top - visible.getBoundingClientRect().top),
      )
      saveReadingContinuity({
        account: accountRef.current,
        kind: "list",
        scope: scopeRef.current,
        entryId,
        offset,
      })
    }
    // Scroll fires every frame; persisting at that rate rewrites localStorage needlessly.
    const throttledCapture = createThrottle(capture, CAPTURE_THROTTLE_MS)
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") {
        throttledCapture.flush()
      }
    }
    node.addEventListener("pointerdown", enable, { passive: true })
    node.addEventListener("wheel", enable, { passive: true })
    node.addEventListener("touchstart", enable, { passive: true })
    node.addEventListener("keydown", enable)
    node.addEventListener("scroll", throttledCapture.call, { passive: true })
    document.addEventListener("visibilitychange", flushWhenHidden)
    return () => {
      node.removeEventListener("pointerdown", enable)
      node.removeEventListener("wheel", enable)
      node.removeEventListener("touchstart", enable)
      node.removeEventListener("keydown", enable)
      node.removeEventListener("scroll", throttledCapture.call)
      document.removeEventListener("visibilitychange", flushWhenHidden)
      throttledCapture.flush()
    }
  }, [account, ready, resumeReadOnScroll, scrollRef, scrollRootRevision])
  const candidate =
    ready &&
    saved?.account === account &&
    saved?.snapshot === snapshot &&
    storage.records.some(
      (record) =>
        record.account === saved.record.account &&
        record.kind === "list" &&
        record.scope === saved.record.scope &&
        record.entryId === saved.record.entryId,
    )
      ? saved.record
      : null
  const index = candidate
    ? entries.findIndex((entry) => Number(entry.id) === candidate.entryId)
    : -1
  const resume = useCallback(() => {
    if (index < 0 || !candidate) {
      return
    }
    canCapture.current = false
    suspendReadOnScroll()
    const root = scrollRef.current
    let deadline = performance.now() + RESUME_WAIT_MS
    let isFound = false
    let lastPlace = null
    let placeInItem = 0
    const scroll = () =>
      virtualizerRef.current?.scrollToIndex(toVirtualIndex(index), {
        align: "start",
        offset: placeInItem + candidate.offset,
      })
    // The item has to be there before the story can be found in it. The reader's touch ends this.
    const follow = () => {
      const now = performance.now()
      if (canCapture.current || now > deadline || !root?.isConnected) {
        return
      }
      const story = findStory(root, candidate.entryId)
      if (story) {
        if (!isFound) {
          isFound = true
          deadline = now + RESUME_SETTLE_MS
        }
        const nextPlaceInItem = getPlaceInItem(story)
        const place = story.getBoundingClientRect().top - root.getBoundingClientRect().top
        if (Math.abs(nextPlaceInItem - placeInItem) > 1) {
          placeInItem = nextPlaceInItem
          scroll()
        } else if (place === lastPlace && Math.abs(place + candidate.offset) > 1) {
          // It came to rest elsewhere: the button that brought it here is gone, and the list with
          // it moved up.
          root.scrollTop += place + candidate.offset
        }
        lastPlace = place
      }
      resumeFrameRef.current = globalThis.requestAnimationFrame(follow)
    }
    scroll()
    globalThis.cancelAnimationFrame(resumeFrameRef.current)
    resumeFrameRef.current = globalThis.requestAnimationFrame(follow)
    setCandidate(null)
  }, [candidate, index, scrollRef, suspendReadOnScroll, toVirtualIndex, virtualizerRef])
  // A list opens at its first story: a place still on that one is less than half a screen away, not
  // worth a button that pushes the list down.
  return { canResume: index > 0, resume }
}
