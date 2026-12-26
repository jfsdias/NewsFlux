import { atom, onMount } from "nanostores"

import { classifyWindowClass, isKeyboardResize } from "@/utils/window-class"

const getWindowDimensions = () => {
  if (globalThis.window === undefined) {
    return { width: 1024, height: 768 }
  }
  return {
    width: globalThis.innerWidth ?? 0,
    height: globalThis.innerHeight ?? 0,
  }
}

let measured = getWindowDimensions()

export const windowClassState = atom(classifyWindowClass(measured))

const isTypingOnTouch = () =>
  Boolean(
    globalThis.matchMedia?.("(pointer: coarse)").matches &&
    document.activeElement?.matches("input, textarea, [contenteditable]"),
  )

// Posture and navigation must use the same last full window, even for a reader mounted mid-resize.
export const getLayoutDimensions = () => {
  const next = getWindowDimensions()
  return isKeyboardResize(measured, next, isTypingOnTouch()) ? measured : next
}

const updateWindowClassState = () => {
  measured = getLayoutDimensions()
  const nextClass = classifyWindowClass(measured)
  if (windowClassState.get() !== nextClass) {
    windowClassState.set(nextClass)
  }
}

onMount(windowClassState, () => {
  if (globalThis.window === undefined) {
    return
  }

  // Synchronize immediately on listener attachment
  updateWindowClassState()

  globalThis.addEventListener("resize", updateWindowClassState)
  return () => {
    globalThis.removeEventListener("resize", updateWindowClassState)
  }
})
