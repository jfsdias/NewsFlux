import { persistentAtom } from "@nanostores/persistent"
import { atom } from "nanostores"

// The first-run quick tour shows once per device. Closing it in any way (Done, Skip, Escape or a
// tap outside) stores "1"; Settings › Reading opens it again.
export const appTourSeenState = persistentAtom("app-tour-seen", false, {
  encode: (value) => (value ? "1" : "0"),
  decode: (value) => value === "1",
})

// Whether the tour is on screen now (in memory: a reload never reopens a tour that was seen).
export const appTourOpenState = atom(false)

export const openAppTour = () => appTourOpenState.set(true)

export const closeAppTour = () => {
  appTourOpenState.set(false)
  appTourSeenState.set(true)
}

// Settings › Reading asks for the tour: Settings closes first (it is a modal that keeps focus),
// and the tour opens once it has gone, over the page.
export const appTourRequestedState = atom(false)

export const requestAppTour = () => appTourRequestedState.set(true)

export const startRequestedAppTour = () => {
  if (appTourRequestedState.get()) {
    appTourRequestedState.set(false)
    openAppTour()
  }
}
