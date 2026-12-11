import { persistentAtom } from "@nanostores/persistent"

// "Desk mode": the remembered choice to split a landscape window into the page (top) and a
// control deck (bottom). A real horizontal fold lays the view out that way on its own.
export const morningDeskModeState = persistentAtom("morning-edition-desk", false, {
  encode: (value) => (value ? "1" : "0"),
  decode: (value) => value === "1",
})

export const setMorningDeskMode = (enabled) => morningDeskModeState.set(Boolean(enabled))
