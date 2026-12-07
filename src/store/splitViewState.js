import { atom, computed, onMount } from "nanostores"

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

// The list and the reader fit side by side at the current width. Home stays single-pane regardless.
export const splitViewState = computed(
  [windowWidthState, windowClassState, desktopSidebarCollapsedState],
  (width, windowClass, sidebarCollapsed) =>
    isSplitViewWidth({ width, windowClass, sidebarCollapsed }),
)

// Set by the content page while its reader sits beside the list instead of covering it.
export const readerDockedState = atom(false)
