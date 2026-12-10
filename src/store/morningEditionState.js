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
