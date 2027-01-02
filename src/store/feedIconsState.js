import { map } from "nanostores"

/** @type {{ url: string | null, width: number | null, height: number | null }} */
export const defaultIcon = { url: null, width: null, height: null }
/** @type {import("nanostores").MapStore<Record<number, typeof defaultIcon>>} */
export const feedIconsState = map({ 0: defaultIcon })

export const updateFeedIcon = (id, feedIconChanges) =>
  feedIconsState.setKey(id, { ...feedIconsState.get()[id], ...feedIconChanges })
export const resetFeedIcons = () => feedIconsState.set({ 0: defaultIcon })
