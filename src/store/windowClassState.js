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

const getInitialWindowClass = () => {
  return classifyWindowClass(getWindowDimensions())
}

// eslint-disable-next-line import/prefer-default-export
export const windowClassState = atom(getInitialWindowClass())

const isTypingOnTouch = () =>
  Boolean(
    globalThis.matchMedia?.("(pointer: coarse)").matches &&
    document.activeElement?.matches("input, textarea, [contenteditable]"),
  )

let measured = getWindowDimensions()

const updateWindowClassState = () => {
  const dimensions = getWindowDimensions()
  if (isKeyboardResize(measured, dimensions, isTypingOnTouch())) {
    return
  }
  measured = dimensions
  const nextClass = classifyWindowClass(dimensions)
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
