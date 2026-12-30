import { atom, computed } from "nanostores"

import { contentState, notNewsProjectionState } from "./contentState"

// The row at the end of a list that holds what is not news (components/Article/AsideStories.jsx).

/** @type {never[]} */
const NO_STORIES = []
const asideViewState = atom({ scope: "", isOpen: false })

const asideState = computed(
  [contentState, notNewsProjectionState, asideViewState],
  (content, { aside, hidden, visible }, view) => {
    const isListEmpty = visible.length === 0
    // A list where everything is hidden says so instead of being blank.
    const items = isListEmpty && aside.length === 0 ? hidden : aside
    // Another list or filter starts with the row closed. A reload of the same list (an Undo of a bulk
    // mark, say) keeps it; an explicit refresh closes it (setAsideOpen(false), Content).
    const scope = JSON.stringify([content.infoFrom, content.infoId, content.filterDate])
    const isOpen =
      items.length > 0 && (view.scope === scope ? view.isOpen : isListEmpty && aside.length > 0)
    // Until the last page is in, more news would push the row down under the reader's eyes. Catch up
    // is one request: its caught-up page is the end.
    const isAtEnd =
      content.infoFrom === "morning" ||
      !content.loadMoreVisible ||
      content.loadMoreError ||
      isListEmpty ||
      isOpen
    return { isOpen, items: isAtEnd ? items : NO_STORIES, scope }
  },
)

/** `[{ entry, kind, label, reasons }]`, empty while the end of the list is still to come. */
export const asideItemsState = computed(asideState, ({ items }) => items)
export const isAsideOpenState = computed(asideState, ({ isOpen }) => isOpen)

export const setAsideOpen = (isOpen) =>
  asideViewState.set({ scope: asideState.get().scope, isOpen })

/**
 * The stories whose kind the reader is choosing in the sheet. They stay after it closes, so nothing
 * in it changes while it leaves the screen. `onChosen` runs with a choice, not when it closes without one.
 */
export const storyKindRequestState = atom(
  /** @type {{ entries: any[], isOpen: boolean, onChosen?: () => void }} */ ({
    entries: [],
    isOpen: false,
  }),
)
/** @type {(entries: any[], onChosen?: () => void) => void} */
export const requestStoryKind = (entries, onChosen) =>
  storyKindRequestState.set({ entries, isOpen: true, onChosen })
export const closeStoryKindRequest = () =>
  storyKindRequestState.set({ ...storyKindRequestState.get(), isOpen: false })
