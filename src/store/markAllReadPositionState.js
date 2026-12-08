import { atom } from "nanostores"

/**
 * Whether the floating "Mark all as read" control sits away from its docked place, and a request
 * channel for putting it back. The control owns the placement; other surfaces (the list options
 * menu) only read `markAllReadMovedState` and call `requestMarkAllReadRestore`.
 */
export const markAllReadMovedState = atom(false)

// Incremented per request so the control reacts to every tap, not only the first.
export const markAllReadRestoreRequestState = atom(0)

export const setMarkAllReadMoved = (moved) => markAllReadMovedState.set(Boolean(moved))

export const requestMarkAllReadRestore = () =>
  markAllReadRestoreRequestState.set(markAllReadRestoreRequestState.get() + 1)
