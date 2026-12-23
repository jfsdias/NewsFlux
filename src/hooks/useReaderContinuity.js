import { useEffect, useRef } from "react"

import {
  getContinuityResetRevision,
  readingContinuityState,
  saveReadingContinuity,
} from "@/store/readingContinuityState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import {
  canCaptureReaderScroll,
  clampReaderPosition,
  findReaderPosition,
} from "@/utils/reader-position"
import { findReadingLine, getReadingLineScrollTop } from "@/utils/text-position"

const INTERACTIONS = ["wheel", "touchstart", "touchmove", "pointerdown", "pointermove", "keydown"]
const PASSIVE = { passive: true }
const PASSIVE_CAPTURE = { capture: true, passive: true }

// The position is written once the scroll rests: finding the line and storing it must not land on
// scroll frames.
const SCROLL_REST_MS = 120

const getArticleBody = (node) => node.querySelector(".article-body")

const isInteraction = (event) =>
  event.isTrusted && (event.type !== "pointermove" || event.buttons > 0)

/**
 * Puts the saved line back and keeps it there while the article above it grows (photos take no
 * room until they load), until the reader touches anything.
 *
 * @returns {(() => void) | null} Stops keeping it; null when the article has no such line.
 */
const holdReadingLine = (node, line) => {
  const body = getArticleBody(node)
  const place = () => {
    const top = getReadingLineScrollTop(node, body, line)
    if (top === null) {
      return false
    }
    node.scrollTop = top
    return true
  }
  if (!place()) {
    return null
  }
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null
  const release = () => {
    observer?.disconnect()
    for (const event of INTERACTIONS) {
      globalThis.removeEventListener(event, handleInteraction, PASSIVE_CAPTURE)
    }
  }
  const handleInteraction = (event) => {
    if (isInteraction(event)) {
      release()
    }
  }
  observer?.observe(body)
  for (const event of INTERACTIONS) {
    globalThis.addEventListener(event, handleInteraction, PASSIVE_CAPTURE)
  }
  return release
}

// Reader content is hashed locally; only the digest and the bounded place in the text are persisted.
export default function useReaderContinuity({
  identityKey,
  entryId,
  content,
  pending,
  scrollRef,
  scrollMode,
  sessionRevision,
}) {
  const restoredArticleRef = useRef(null)
  useEffect(() => {
    const node = scrollRef.current?.getScrollElement()
    if (
      !node ||
      !identityKey ||
      !Number.isSafeInteger(entryId) ||
      entryId <= 0 ||
      pending ||
      !content
    ) {
      return
    }

    let active = true
    let ready = false
    let interrupted = false
    let gesture = null
    let unsavedGesture = null
    let release = null
    let account
    let scope
    let frame
    let timer
    let restTimer
    const markInteraction = (event) => {
      if (!isInteraction(event)) {
        return
      }
      interrupted = true
      gesture = { revision: getContinuityResetRevision(), at: Date.now() }
    }
    const save = () => {
      globalThis.clearTimeout(restTimer)
      const scrolledBy = unsavedGesture
      unsavedGesture = null
      // Clearing the reading positions meanwhile also drops the one waiting to be written.
      if (!active || !node.isConnected || scrolledBy?.revision !== getContinuityResetRevision()) {
        return
      }
      saveReadingContinuity({
        account,
        entryId,
        scope,
        kind: "reader",
        line: findReadingLine(node, getArticleBody(node)),
        offset: Math.max(0, Math.min(10_000_000, node.scrollTop)),
      })
    }
    const handleScroll = () => {
      if (ready && canCaptureReaderScroll(gesture, getContinuityResetRevision(), Date.now())) {
        unsavedGesture = gesture
        globalThis.clearTimeout(restTimer)
        restTimer = globalThis.setTimeout(save, SCROLL_REST_MS)
      }
    }
    // Leaving before the scroll rests: a tap on another control, or the app going to the background.
    const saveBeforeLeaving = () => {
      if (unsavedGesture) {
        save()
      }
    }
    for (const event of INTERACTIONS) {
      node.addEventListener(event, markInteraction, PASSIVE)
    }
    node.addEventListener("scroll", handleScroll, PASSIVE)
    globalThis.addEventListener("click", saveBeforeLeaving, true)
    globalThis.addEventListener("pagehide", saveBeforeLeaving)
    document.addEventListener("visibilitychange", saveBeforeLeaving)
    void Promise.all([continuityFingerprint(identityKey), continuityFingerprint(content)])
      .then(([accountHash, contentHash]) => {
        if (!active || !accountHash || !contentHash) {
          return null
        }
        account = accountHash
        scope = contentHash
        const articleKey = JSON.stringify([account, entryId])
        const shouldRestore = restoredArticleRef.current !== articleKey
        restoredArticleRef.current = articleKey
        const restore = () => {
          if (!active) {
            return
          }
          const position = shouldRestore
            ? findReaderPosition(readingContinuityState.get().records, account, entryId, scope)
            : null
          if (!interrupted && position !== null) {
            release = position.line && holdReadingLine(node, position.line)
            if (!release) {
              node.scrollTop = clampReaderPosition(
                position.offset,
                node.scrollHeight,
                node.clientHeight,
              )
            }
          }
          // Ignore the scroll generated by restoration itself.
          timer = globalThis.setTimeout(() => {
            if (active) {
              ready = true
            }
          }, 0)
        }
        // ContentContext resets the reader after the next paint when opening an article.
        // Restore after that reset so it cannot erase the saved position.
        if (typeof globalThis.requestAnimationFrame === "function") {
          frame = globalThis.requestAnimationFrame(() => {
            frame = globalThis.requestAnimationFrame(restore)
          })
        } else {
          timer = globalThis.setTimeout(restore, 0)
        }
        return null
      })
      .catch(() => {})
    return () => {
      active = false
      release?.()
      node.removeEventListener("scroll", handleScroll)
      for (const event of INTERACTIONS) {
        node.removeEventListener(event, markInteraction)
      }
      globalThis.removeEventListener("click", saveBeforeLeaving, true)
      globalThis.removeEventListener("pagehide", saveBeforeLeaving)
      document.removeEventListener("visibilitychange", saveBeforeLeaving)
      if (frame !== undefined) {
        globalThis.cancelAnimationFrame(frame)
      }
      globalThis.clearTimeout(timer)
      globalThis.clearTimeout(restTimer)
    }
  }, [identityKey, entryId, content, pending, scrollRef, scrollMode, sessionRevision])
}
