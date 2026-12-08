import { useEffect } from "react"

import resolveListHeaderInset from "@/utils/list-header-inset"

export const LIST_HEADER_INSET_PROPERTY = "--nf-list-header-height"

/**
 * Publishes the overlaid list header's height as a CSS variable on the list column, so the list
 * pads its first row and its scroll position below the glass header.
 *
 * @param {{ enabled: boolean, headerRef: import("react").RefObject<HTMLElement>, columnRef: import("react").RefObject<HTMLElement> }} params
 */
export default function useListHeaderInset({ columnRef, enabled, headerRef }) {
  useEffect(() => {
    const header = headerRef.current
    const column = columnRef.current
    if (!enabled || !header || !column) {
      return
    }
    let inset = 0
    const publish = () => {
      inset = resolveListHeaderInset({
        isCollapsed: Boolean(header.querySelector(".list-header-collapsed")),
        measured: header.getBoundingClientRect().height,
        previous: inset,
      })
      column.style.setProperty(LIST_HEADER_INSET_PROPERTY, `${inset}px`)
    }
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(header)
    return () => {
      observer.disconnect()
      column.style.removeProperty(LIST_HEADER_INSET_PROPERTY)
    }
  }, [columnRef, enabled, headerRef])
}
