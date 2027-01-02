import { useCallback, useEffect, useRef } from "react"

import { choicesSyncState } from "@/store/choicesSyncState"
import {
  getContinuityResetRevision,
  readingContinuityState,
  saveReadingContinuity,
} from "@/store/readingContinuityState"
import { getSharedPlaces, setSharedPlaces } from "@/store/sharedPlacesState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import holdReadingLine, {
  isReaderInteraction,
  READER_INTERACTIONS,
} from "@/utils/hold-reading-line"
import {
  canCaptureReaderScroll,
  clampReaderPosition,
  findReaderPosition,
  pickReaderPosition,
} from "@/utils/reader-position"
import { readArticleMetrics } from "@/utils/reading-progress"
import { judgePlace } from "@/utils/shared-places"
import { findReadingLine } from "@/utils/text-position"

// Leaving before the scroll rests, while the article is still on screen: a tap on a control, or the
// app going to the background. The other ways out are covered when the effect ends.
const LEAVING = ["click", "pagehide", "visibilitychange"]
const PASSIVE = { passive: true }

// The position is written once the scroll rests: finding the line and storing it must not land on
// scroll frames.
const SCROLL_REST_MS = 120
// While the reader goes on, the other devices hear where they are this often.
const SHARE_EVERY_MS = 60_000

const getArticleBody = (node) => node.querySelector(".article-body")

/** Puts a story's place in the list that passes between devices, or takes it out: `line` null. */
const sharePlace = (identityKey, { at, entryId, line, scope }) => {
  const others = getSharedPlaces(identityKey).filter((place) => place.entryId !== entryId)
  if (line) {
    setSharedPlaces(identityKey, [{ entryId, scope, line, at }, ...others])
  } else if (others.length < getSharedPlaces(identityKey).length) {
    setSharedPlaces(identityKey, others)
  }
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
  // False when the story opens at a place of its own, such as a highlight.
  restore: wantsRestore = true,
}) {
  const restoredArticleRef = useRef(null)
  const jumpHandlerRef = useRef(() => {})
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
    let unsaved = null
    let release = null
    let account
    let scope
    let frame
    let timer
    let restTimer
    // What the other devices have yet to hear of this story, and when they will.
    /** @type {{ revision: number, at: number, entryId: number, scope: string, line: object | null } | null} */
    let unshared = null
    let shareTimer
    // The article's place on the page when it was last measured, and the height of the page then.
    let measured = null
    const measure = (body) => {
      measured = { ...readArticleMetrics(node, body), height: node.scrollHeight }
      return measured
    }
    const share = () => {
      globalThis.clearTimeout(shareTimer)
      shareTimer = undefined
      if (unshared?.revision === getContinuityResetRevision() && choicesSyncState.get().isOn) {
        sharePlace(identityKey, unshared)
      }
      unshared = null
    }
    const noteShared = (revision, at, line) => {
      const body = getArticleBody(node)
      if (!body || !choicesSyncState.get().isOn) {
        return
      }
      const isListed = getSharedPlaces(identityKey).some((place) => place.entryId === entryId)
      const fate = judgePlace(measure(body), isListed)
      // On a block of code there is no line to name: the last one stands, and an end left behind
      // does not.
      if (fate === "keep" && !line) {
        unshared = unshared?.line ? unshared : null
        return
      }
      if (fate === "none") {
        unshared = null
        return
      }
      unshared = { revision, at, entryId, scope, line: fate === "keep" ? line : null }
      shareTimer ??= globalThis.setTimeout(share, SHARE_EVERY_MS)
    }
    const markInteraction = (event) => {
      if (!isReaderInteraction(event)) {
        return
      }
      interrupted = true
      gesture = { revision: getContinuityResetRevision(), at: Date.now() }
    }
    const store = ({ at, revision }, offset, line) => {
      unsaved = null
      globalThis.clearTimeout(restTimer)
      // Clearing the reading positions meanwhile also drops the one waiting to be written.
      if (revision === getContinuityResetRevision()) {
        saveReadingContinuity({
          account,
          entryId,
          scope,
          kind: "reader",
          line,
          at,
          offset: Math.max(0, Math.min(10_000_000, offset)),
        })
      }
    }
    const save = () => {
      if (unsaved && node.isConnected) {
        const { at, revision } = unsaved
        const line = findReadingLine(node, getArticleBody(node))
        store(unsaved, node.scrollTop, line)
        noteShared(revision, at, line)
      }
    }
    const handleLeaving = ({ type }) => {
      save()
      // Gone to the background: the other phone may be picked up next.
      if (type === "pagehide" || (type !== "click" && document.visibilityState === "hidden")) {
        share()
      }
    }
    const handleScroll = () => {
      const revision = getContinuityResetRevision()
      if (ready && canCaptureReaderScroll(gesture, revision, Date.now())) {
        unsaved = {
          revision,
          offset: node.scrollTop,
          height: node.scrollHeight,
          at: Date.now(),
        }
        globalThis.clearTimeout(restTimer)
        restTimer = globalThis.setTimeout(save, SCROLL_REST_MS)
      }
    }
    jumpHandlerRef.current = () => {
      if (!active || !node.isConnected) {
        return
      }
      interrupted = true
      release?.()
      release = null
      const revision = getContinuityResetRevision()
      gesture = { revision, at: Date.now() }
      ready = true
      unsaved = { revision, offset: node.scrollTop, at: Date.now() }
      globalThis.clearTimeout(restTimer)
      restTimer = globalThis.setTimeout(save, SCROLL_REST_MS)
    }
    for (const event of READER_INTERACTIONS) {
      node.addEventListener(event, markInteraction, PASSIVE)
    }
    node.addEventListener("scroll", handleScroll, PASSIVE)
    for (const event of LEAVING) {
      globalThis.addEventListener(event, handleLeaving, true)
    }
    void Promise.all([continuityFingerprint(identityKey), continuityFingerprint(content)])
      .then(([accountHash, contentHash]) => {
        if (!active || !accountHash || !contentHash) {
          return null
        }
        account = accountHash
        scope = contentHash
        const articleKey = JSON.stringify([account, entryId])
        const shouldRestore = wantsRestore && restoredArticleRef.current !== articleKey
        restoredArticleRef.current = articleKey
        const restore = () => {
          if (!active) {
            return
          }
          const position = shouldRestore
            ? pickReaderPosition(
                findReaderPosition(readingContinuityState.get().records, account, entryId, scope),
                getSharedPlaces(identityKey).find(
                  (place) => place.entryId === entryId && place.scope === scope,
                ),
              )
            : null
          if (!interrupted && position !== null) {
            release = position.line && holdReadingLine(node, getArticleBody(node), position.line)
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
              const body = getArticleBody(node)
              if (body && choicesSyncState.get().isOn) {
                measure(body)
              }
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
      jumpHandlerRef.current = () => {}
      // Back, or the next story, in the middle of a scroll: the article is gone and its lines can no
      // longer be measured, so only the distance is written. It still tells whether the story was
      // finished, with what the page has grown since it was measured.
      if (unsaved) {
        const { at, height, offset, revision } = unsaved
        if (
          measured &&
          judgePlace(
            {
              ...measured,
              bodyHeight: measured.bodyHeight + height - measured.height,
              scrollTop: offset,
            },
            true,
          ) === "drop"
        ) {
          unshared = { revision, at, entryId, scope, line: null }
        }
        store(unsaved, offset, null)
      }
      share()
      release?.()
      node.removeEventListener("scroll", handleScroll)
      for (const event of READER_INTERACTIONS) {
        node.removeEventListener(event, markInteraction)
      }
      for (const event of LEAVING) {
        globalThis.removeEventListener(event, handleLeaving, true)
      }
      if (frame !== undefined) {
        globalThis.cancelAnimationFrame(frame)
      }
      globalThis.clearTimeout(timer)
      globalThis.clearTimeout(restTimer)
    }
  }, [identityKey, entryId, content, pending, scrollRef, scrollMode, sessionRevision, wantsRestore])

  return useCallback(() => {
    jumpHandlerRef.current()
  }, [])
}
