import { callNative } from "./bridge"

import { contentState } from "@/store/contentState"

// Long enough for a slow page, short enough for somebody who fell asleep reading.
const IDLE_MS = 5 * 60 * 1000
const NOTICE_MS = 5000

/** The screen stays on while a story is open and was touched or scrolled a moment ago. */
const keepScreenOnWhileReading = () => {
  let on = false
  /** @type {number | null} */
  let story = null
  let noticed = 0
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const set = (next) => {
    if (next !== on) {
      on = next
      void callNative("keepAwake", { on })
    }
  }
  const update = () => {
    clearTimeout(timer)
    const reading = story !== null && document.visibilityState === "visible"
    if (reading) {
      noticed = Date.now()
      timer = setTimeout(() => set(false), IDLE_MS)
    }
    set(reading)
  }
  const touched = () => {
    if (story !== null && Date.now() - noticed > NOTICE_MS) {
      update()
    }
  }
  contentState.listen(({ activeContent }) => {
    const id = activeContent?.id ?? null
    if (id !== story) {
      story = id
      update()
    }
  })
  for (const event of ["pointerdown", "scroll", "keydown"]) {
    document.addEventListener(event, touched, { capture: true, passive: true })
  }
  document.addEventListener("visibilitychange", update)
}

export default keepScreenOnWhileReading
