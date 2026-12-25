import { useStore } from "@nanostores/react"
import { useLayoutEffect } from "react"

import useWindowClass from "@/hooks/useWindowClass"
import bookFoldState from "@/store/bookFoldState"
import {
  narrowBookState,
  readerDockedState,
  readerFullScreenOfferedState,
  readerFullScreenState,
  splitViewState,
} from "@/store/splitViewState"

/**
 * Where the open story goes: beside the list, or over it.
 *
 * Wide windows and the open book (a vertical fold: the iPhone Duo open in landscape) show it beside
 * the list. On the book the reader has a Full screen button that gives it both pages until the story
 * is closed; the next one opens split again. Without a fold (the Duo held upright, phones) it opens
 * full size.
 *
 * @param {object} params
 * @param {boolean} params.isOpen - A story, or the notice that it failed to load, is on show.
 * @param {"always" | "book" | "never"} params.split - When this page's list may share the window:
 *   Home needs the full width of an ordinary window, but on the book it is one page wide. Pages as
 *   narrow as half a phone's (the Fold held upright, half folded) are not enough for it.
 * @returns {{ isSplit: boolean, isReaderDocked: boolean }} `isSplit`: the list keeps its half, also
 *   under a full screen reader, so nothing in it moves; `isReaderDocked`: the reader is beside it.
 */
const useReaderPanes = ({ isOpen, split }) => {
  const { isMedium } = useWindowClass()
  const isBook = useStore(bookFoldState) !== null && isMedium
  const isNarrowBook = useStore(narrowBookState)
  const hasRoom = useStore(splitViewState)
  const isFullScreenChosen = useStore(readerFullScreenState)

  const isSplit = hasRoom && (split === "always" || (split === "book" && isBook && !isNarrowBook))
  const isOffered = isSplit && isBook
  const isReaderDocked = isSplit && !(isOpen && isOffered && isFullScreenChosen)

  useLayoutEffect(() => {
    readerDockedState.set(isReaderDocked)
    return () => readerDockedState.set(false)
  }, [isReaderDocked])

  useLayoutEffect(() => {
    readerFullScreenOfferedState.set(isOffered)
    return () => readerFullScreenOfferedState.set(false)
  }, [isOffered])

  useLayoutEffect(() => {
    if (!isOpen) {
      return
    }
    return () => readerFullScreenState.set(false)
  }, [isOpen])

  return { isReaderDocked, isSplit }
}

export default useReaderPanes
