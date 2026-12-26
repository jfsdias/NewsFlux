import { atom } from "nanostores"

/**
 * The source whose look is being changed, or null before the first time.
 * @type {import("nanostores").WritableAtom<{ feed: any, open: boolean } | null>}
 */
export const sourceLookState = atom(null)

export const openSourceLook = (feed) => sourceLookState.set({ feed, open: true })

// The source stays, so the sheet keeps its content while it closes.
export const closeSourceLook = () => {
  const current = sourceLookState.get()
  if (current) {
    sourceLookState.set({ ...current, open: false })
  }
}
