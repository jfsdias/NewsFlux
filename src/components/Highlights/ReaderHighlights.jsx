import { Message } from "@arco-design/web-react"
import { IconEdit, IconHighlight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"

import HighlightSheet from "./HighlightSheet"

import ReaderActionSheet from "@/components/Article/ReaderActionSheet"
import { polyglotState } from "@/hooks/useLanguage"
import { prefersReducedMotionState } from "@/hooks/useScreenWidth"
import useSelectedPassage from "@/hooks/useSelectedPassage"
import useStoryHighlights from "@/hooks/useStoryHighlights"
import { haptic } from "@/platform/bridge"
import { setActiveContent } from "@/store/contentState"
import {
  accountHighlightsState,
  addHighlight,
  closeHighlightsList,
  highlightsListState,
} from "@/store/highlightsState"
import { describeRange, readArticleText } from "@/utils/highlight-text"
import { getHighlightsOfEntry, MAX_QUOTE_LENGTH } from "@/utils/highlights"
import holdReadingLine from "@/utils/hold-reading-line"
import { getTextPosition } from "@/utils/text-position"

import "./Highlights.css"

// Where a passage is brought to: a third of the way down, with what leads to it in sight.
const PASSAGE_GAP = 0.3
const OWN_TAP =
  "a[href], button, input, select, textarea, summary, img, video, audio, [role='button']"

/**
 * Highlights and notes in the open story: the buttons for a selected passage, the marks, a tap on
 * one, and the story's list (asked for by the More menus).
 */
const ReaderHighlights = ({ entry, pending = false, scrollMode, scrollRef }) => {
  const { polyglot } = useStore(polyglotState)
  const reducedMotion = useStore(prefersReducedMotionState)
  const accountHighlights = useStore(accountHighlightsState)
  const isListOpen = useStore(highlightsListState) === entry.id
  const location = useLocation()
  const navigate = useNavigate()
  const highlights = useMemo(
    () => getHighlightsOfEntry(accountHighlights, entry),
    [accountHighlights, entry],
  )
  const [opened, setOpened] = useState(
    /** @type {{ highlight: import("@/utils/highlights").Highlight, writing: boolean } | null} */ (
      null
    ),
  )

  const getScroller = useCallback(() => scrollRef.current?.getScrollElement() ?? null, [scrollRef])
  const getBody = useCallback(
    () => getScroller()?.querySelector(".article-body") ?? null,
    [getScroller],
  )
  const { findAt, foundIds, getRange, isSearched } = useStoryHighlights({
    entryId: entry.id,
    getBody,
    highlights,
    pending,
    scrollMode,
  })
  const { clear, hold, isSelected, letGo, rangeRef } = useSelectedPassage({
    entryId: entry.id,
    getBody,
  })

  // Another story takes the place of this one: what was open here goes.
  useEffect(
    () => () => {
      setOpened(null)
      closeHighlightsList()
    },
    [entry.id],
  )

  const open = useCallback(
    (id, writing = false) => {
      const highlight = accountHighlightsState.get().find((item) => item.id === id)
      setOpened(highlight ? { highlight, writing } : null)
    },
    [setOpened],
  )

  useEffect(() => {
    const scroller = getScroller()
    if (!scroller) {
      return
    }
    const openTapped = (event) => {
      if (
        event.defaultPrevented ||
        event.target.closest?.(OWN_TAP) ||
        document.getSelection()?.toString()
      ) {
        return
      }
      const id = findAt(event.clientX, event.clientY)
      if (id) {
        open(id)
      }
    }
    scroller.addEventListener("click", openTapped)
    return () => scroller.removeEventListener("click", openTapped)
  }, [entry.id, findAt, getScroller, open, scrollMode])

  // Opened from the list of all highlights: the story starts at the passage.
  const wantedId = location.state?.highlightId
  const arrivedRef = useRef(null)
  const releaseRef = useRef(/** @type {(() => void) | null} */ (null))
  useEffect(() => {
    if (!wantedId || arrivedRef.current === wantedId || !isSearched) {
      return
    }
    const range = getRange(wantedId)
    const scroller = getScroller()
    const body = getBody()
    if (!scroller || !body) {
      return
    }
    arrivedRef.current = wantedId
    // Asked for once: a reload, or coming back to this story, opens it where it was left.
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: { ...location.state, highlightId: undefined },
    })
    if (!range) {
      Message.info(polyglot.t("highlights.not_on_screen"))
      return
    }
    // A highlight starts in the text: see findHighlightRange.
    const node = /** @type {Text} */ (range.startContainer)
    const text = getTextPosition(body, { node, offset: range.startOffset })
    if (text !== null) {
      releaseRef.current?.()
      releaseRef.current = holdReadingLine(scroller, body, {
        text,
        gap: scroller.clientHeight * PASSAGE_GAP,
      })
    }
  }, [foundIds, getBody, getRange, getScroller, isSearched, location, navigate, polyglot, wantedId])
  useEffect(() => () => releaseRef.current?.(), [entry.id])

  const goTo = (id) => {
    const scroller = getScroller()
    const range = getRange(id)
    closeHighlightsList()
    if (!scroller || !range) {
      open(id)
      return
    }
    const distance = range.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTo({
      top: scroller.scrollTop + distance - scroller.clientHeight * PASSAGE_GAP,
      behavior: reducedMotion ? "auto" : "smooth",
    })
  }

  const keep = (writing) => {
    const range = rangeRef.current
    const body = getBody()
    const passage = range && body ? describeRange(readArticleText(body), range) : null
    if (!passage) {
      clear()
      return
    }
    if (passage.quote.length > MAX_QUOTE_LENGTH) {
      Message.warning(polyglot.t("highlights.too_long"))
      return
    }
    const { highlight, status } = addHighlight(entry, passage)
    if (status !== "saved" || !highlight) {
      Message.error(polyglot.t(status === "full" ? "highlights.full" : "highlights.save_failed"))
      return
    }
    haptic("light")
    clear()
    document.getSelection()?.removeAllRanges()
    if (writing) {
      open(highlight.id, true)
    }
  }

  const button = (key, Icon, writing) => (
    <button
      className="highlight-bar__button"
      data-action={`highlight-${key}`}
      type="button"
      onClick={() => keep(writing)}
    >
      <Icon aria-hidden="true" />
      {polyglot.t(`highlights.${key}`)}
    </button>
  )

  return (
    <>
      {isSelected && (
        <div
          aria-label={polyglot.t("highlights.selection")}
          className="highlight-bar"
          data-testid="highlight-bar"
          role="toolbar"
          // The press must not take the selection away.
          onMouseDown={(event) => event.preventDefault()}
          onPointerCancel={letGo}
          onPointerDown={hold}
          onPointerLeave={letGo}
        >
          {button("mark", IconHighlight, false)}
          {button("annotate", IconEdit, true)}
        </div>
      )}
      <ReaderActionSheet
        closeLabel={polyglot.t("reader_chrome.close")}
        groups={[]}
        label={polyglot.t("highlights.title")}
        title={polyglot.t("highlights.title")}
        visible={isListOpen}
        onClose={closeHighlightsList}
      >
        <ul className="highlight-list">
          {highlights.map(({ id, note, quote }) => (
            <li key={id}>
              <button className="highlight-list__item" type="button" onClick={() => goTo(id)}>
                <span className="highlight-list__quote">{quote}</span>
                {note && <span className="highlight-list__note">{note}</span>}
                {!foundIds.includes(id) && (
                  <span className="highlight-list__status">
                    {polyglot.t("highlights.not_on_screen")}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        <button
          className="highlight-list__all"
          type="button"
          onClick={() => {
            closeHighlightsList()
            setActiveContent(null)
            navigate("/highlights")
          }}
        >
          {polyglot.t("highlights.see_all")}
        </button>
      </ReaderActionSheet>
      {opened && (
        <HighlightSheet
          key={opened.highlight.id}
          inReader
          highlight={opened.highlight}
          writing={opened.writing}
          onClosed={() => setOpened(null)}
        />
      )}
    </>
  )
}

export default ReaderHighlights
