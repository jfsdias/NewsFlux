import dayjs from "dayjs"
import { atom, computed, onMount } from "nanostores"

const TICK_MS = 30_000

// "Now" for every text that depends on it ("Updated 2 minutes ago", "Today"). React Compiler keeps
// a rendered text until something the component receives changes, and the clock is not one of those
// things: a text that reads Date.now() on its own stays as it was first drawn. It ticks while
// something on screen reads it, and at once when the page is shown again.
export const clockState = atom(Date.now())

onMount(clockState, () => {
  const tick = () => {
    if (globalThis.document?.visibilityState !== "hidden") {
      clockState.set(Date.now())
    }
  }

  tick()
  const timer = globalThis.setInterval(tick, TICK_MS)
  globalThis.document?.addEventListener("visibilitychange", tick)
  return () => {
    globalThis.clearInterval(timer)
    globalThis.document?.removeEventListener("visibilitychange", tick)
  }
})

/** The start of the current day (ms), for texts that change only at midnight. */
export const currentDayState = computed(clockState, (now) => dayjs(now).startOf("day").valueOf())
