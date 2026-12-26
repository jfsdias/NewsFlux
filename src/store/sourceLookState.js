import { atom } from "nanostores"

/**
 * The source whose look is being changed, or null before the first time. `x` is where it was asked
 * for, so an open book shows the sheet on that page; the list's own controls, always on the left
 * one, leave it out.
 * @type {import("nanostores").WritableAtom<{ feed: any, open: boolean, x: number } | null>}
 */
export const sourceLookState = atom(null)

export const openSourceLook = (feed, event) => {
  const box = event?.currentTarget?.getBoundingClientRect?.()
  sourceLookState.set({ feed, open: true, x: box ? box.left + box.width / 2 : 0 })
}

// The source stays, so the sheet keeps its content while it closes.
export const closeSourceLook = () => {
  const current = sourceLookState.get()
  if (current) {
    sourceLookState.set({ ...current, open: false })
  }
}
