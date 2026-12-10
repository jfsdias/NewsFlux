import { persistentAtom } from "@nanostores/persistent"

export const MORNING_ALL_FOLDERS = "all"

// The folder (Miniflux category id, as a string) the Morning Edition queue was last scoped to.
// Anything that is not a positive integer reads back as "all".
export const morningFolderState = persistentAtom("morning-edition-folder", MORNING_ALL_FOLDERS, {
  encode: String,
  decode: (value) => (/^[1-9]\d*$/u.test(value) ? value : MORNING_ALL_FOLDERS),
})

export const setMorningFolder = (folder) =>
  morningFolderState.set(/^[1-9]\d*$/u.test(String(folder)) ? String(folder) : MORNING_ALL_FOLDERS)

// "Desk mode": the remembered choice to split a landscape window into the story (top) and a
// control deck (bottom). A real horizontal fold lays the view out that way on its own.
export const morningDeskModeState = persistentAtom("morning-edition-desk", false, {
  encode: (value) => (value ? "1" : "0"),
  decode: (value) => value === "1",
})

export const setMorningDeskMode = (enabled) => morningDeskModeState.set(Boolean(enabled))
