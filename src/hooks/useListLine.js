import { useStore } from "@nanostores/react"
import { useEffect, useRef } from "react"

import { listLineState, registerListLine } from "@/utils/undo-notice"

// Not under a story, folded away with the phone header, scrolled out or behind the pinned pills.
const isOnScreen = (element) => {
  if (!element?.getClientRects().length || element.closest("[inert], .list-header-collapsed")) {
    return false
  }
  const { bottom, top } = element.getBoundingClientRect()
  const bar = element
    .closest(".entry-list")
    ?.querySelector(".list-pill-bar")
    ?.getBoundingClientRect()
  return (
    top >= 0 && bottom <= globalThis.innerHeight && !(bar && top < bar.bottom && bottom > bar.top)
  )
}

/**
 * A list's counter line: the ref of the element that holds it, and what a bulk mark or its Undo says
 * there in the count's place (null for the count). Screen readers hear it from the Undo slot.
 *
 * @returns {[import("react").RefObject<any>, string | null]}
 */
const useListLine = () => {
  const said = useStore(listLineState)
  const ref = useRef(null)

  useEffect(() => registerListLine(() => isOnScreen(ref.current)), [])

  return [ref, said?.text ?? null]
}

export default useListLine
