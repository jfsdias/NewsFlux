import { useStore } from "@nanostores/react"
import { atom } from "nanostores"
import { useLayoutEffect } from "react"

import useRailRoom from "@/hooks/useRailRoom"
import { listToolsState } from "@/store/settingsState"
import { isArticleListDateFilterVisible } from "@/utils/article-list-filter-scope"
import { resolveListRailTools } from "@/utils/list-rail-buttons"
import { RAIL_CELL_HEIGHT } from "@/utils/rail-cell"

/** Whether the list's rail writes its words now: its tooltips then say only what they add. */
export const listRailWordsState = atom(false)

/**
 * The words of the list's rail, by arithmetic on the number of its buttons and its height: first
 * the space between the cells goes from 8 to 4px, then all the words go together and the rail is
 * the plain one. Returns the rail's ref and the attributes its CSS follows.
 *
 * @param {{ source: string, select: boolean, undo: boolean }} list
 */
const useListRailFit = ({ source, select, undo }) => {
  const [ref, room] = useRailRoom()
  const { visible, menu } = resolveListRailTools(useStore(listToolsState), {
    source,
    date: isArticleListDateFilterVisible({ from: source }),
    select,
  })
  const count = visible.length + Number(menu.length > 0) + Number(undo)
  // A gap or the hairline's padding after every cell, and the hairline.
  const fits = (gap) => count * (RAIL_CELL_HEIGHT + gap) + 1 <= room
  const words = fits(4)
  const attributes = {
    "data-rail-words": words || undefined,
    "data-rail-tight": (words && !fits(8)) || undefined,
  }

  useLayoutEffect(() => listRailWordsState.set(words), [words])

  return [ref, attributes]
}

export default useListRailFit
