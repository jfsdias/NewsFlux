import { isRightToLeftBrowsing } from "./content-browsing-direction.js" // eslint-disable-line import/extensions

const resolveStepDelta = (direction, browsingDirection = "ltr") => {
  switch (direction) {
    case "next":
    case "down": {
      return 1
    }
    case "prev":
    case "previous":
    case "up": {
      return -1
    }
    case "right": {
      return isRightToLeftBrowsing(browsingDirection) ? -1 : 1
    }
    case "left": {
      return isRightToLeftBrowsing(browsingDirection) ? 1 : -1
    }
    default: {
      return 0
    }
  }
}

const resolveStartIndex = (items, currentIndex, currentId) => {
  if (Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < items.length) {
    return currentIndex
  }
  if (currentId !== null && currentId !== undefined) {
    return items.findIndex((item) => item != null && String(item.id) === String(currentId))
  }
  return -1
}

/**
 * Computes the next keyboard-focused list item when navigating an article list without an open
 * reader, honoring RTL browsing direction, item skipping predicates, and list boundaries.
 *
 * @param {object} params
 * @param {Array} params.items
 * @param {number} [params.currentIndex]
 * @param {string | number | null} [params.currentId]
 * @param {"next" | "prev" | "previous" | "left" | "right" | "up" | "down"} params.direction
 * @param {"ltr" | "rtl"} [params.browsingDirection]
 * @param {(item: any, index: number) => boolean} [params.predicate]
 * @param {boolean} [params.wrap]
 * @returns {{ index: number, item: any, moved: boolean, wrapped: boolean, boundary: string | null }}
 */
export const resolveListKeyboardStep = ({
  items,
  currentIndex = -1,
  currentId = null,
  direction,
  browsingDirection = "ltr",
  predicate = () => true,
  wrap = false,
}) => {
  if (!Array.isArray(items) || items.length === 0) {
    return { index: -1, item: null, moved: false, wrapped: false, boundary: "empty" }
  }

  const startIndex = resolveStartIndex(items, currentIndex, currentId)
  const step = resolveStepDelta(direction, browsingDirection)

  if (step === 0) {
    return {
      index: startIndex,
      item: startIndex >= 0 ? items[startIndex] : null,
      moved: false,
      wrapped: false,
      boundary: null,
    }
  }

  if (startIndex === -1) {
    const firstIndex = step > 0 ? 0 : items.length - 1
    for (let index = firstIndex; index >= 0 && index < items.length; index += step) {
      const candidate = items[index]
      if (predicate(candidate, index)) {
        return { index, item: candidate, moved: true, wrapped: false, boundary: null }
      }
    }
    return { index: -1, item: null, moved: false, wrapped: false, boundary: "no-match" }
  }

  for (let index = startIndex + step; index >= 0 && index < items.length; index += step) {
    const candidate = items[index]
    if (predicate(candidate, index)) {
      return { index, item: candidate, moved: true, wrapped: false, boundary: null }
    }
  }

  if (!wrap) {
    return {
      index: startIndex,
      item: items[startIndex],
      moved: false,
      wrapped: false,
      boundary: step > 0 ? "end" : "start",
    }
  }

  const wrapStart = step > 0 ? 0 : items.length - 1
  for (let index = wrapStart; index !== startIndex; index += step) {
    const candidate = items[index]
    if (predicate(candidate, index)) {
      return { index, item: candidate, moved: true, wrapped: true, boundary: null }
    }
  }

  return {
    index: startIndex,
    item: items[startIndex],
    moved: false,
    wrapped: false,
    boundary: step > 0 ? "end" : "start",
  }
}

export const getEntryIdFromFocusTarget = (target) => {
  if (!target?.closest) {
    return null
  }
  const directId = target.closest("[data-entry-id]")?.dataset?.entryId
  if (directId !== undefined) {
    return directId
  }
  return (
    target.closest("[role='listitem']")?.querySelector?.("[data-entry-id]")?.dataset?.entryId ??
    null
  )
}
