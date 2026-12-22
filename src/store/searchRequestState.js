import { atom } from "nanostores"

/** True while the phone (a shortcut or control) waits for the list on screen to open search. */
export const searchRequestState = atom(false)

export const requestSearch = () => searchRequestState.set(true)
