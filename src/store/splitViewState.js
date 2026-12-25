import { atom, computed, onMount } from "nanostores"

import bookFoldState from "@/store/bookFoldState"
import { desktopSidebarCollapsedState } from "@/store/sidebarState"
import { windowClassState } from "@/store/windowClassState"
import { isSplitViewWidth } from "@/utils/window-class"

const getWindowWidth = () => (globalThis.window === undefined ? 1024 : (globalThis.innerWidth ?? 0))

const windowWidthState = atom(getWindowWidth())

const updateWindowWidth = () => windowWidthState.set(getWindowWidth())

onMount(windowWidthState, () => {
  if (globalThis.window === undefined) {
    return
  }

  updateWindowWidth()
  globalThis.addEventListener("resize", updateWindowWidth)
  return () => globalThis.removeEventListener("resize", updateWindowWidth)
})

// The list and the reader fit side by side at the current width, or a MEDIUM window opens as a
// book (a vertical fold). Home splits only on the book: elsewhere it stays single-pane.
export const splitViewState = computed(
  [windowWidthState, windowClassState, desktopSidebarCollapsedState, bookFoldState],
  (width, windowClass, sidebarCollapsed, bookFold) =>
    isSplitViewWidth({ width, windowClass, sidebarCollapsed, bookFold }),
)

// On a book with pages as narrow as a phone's, the list needs the rail's room while a story is open.
const RAIL_MIN_PAGE_WIDTH = 400
export const narrowBookState = computed(
  bookFoldState,
  (bookFold) => bookFold !== null && bookFold.leftWidth < RAIL_MIN_PAGE_WIDTH,
)

// Set by the content page while its reader sits beside the list instead of covering it.
export const readerDockedState = atom(false)

// The open book has a page for the reader: its Full screen button is offered. Set by the content page.
export const readerFullScreenOfferedState = atom(false)

// The story takes both pages of the open book, chosen with that button, until it is closed.
export const readerFullScreenState = atom(false)
