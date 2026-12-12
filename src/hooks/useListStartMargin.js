import { useLayoutEffect, useRef, useState } from "react"

import getListStartMargin from "@/utils/list-start-margin"

/**
 * Measures how far below the top of its scroll container a virtualized list starts, for virtua's
 * `startMargin`. The list shares its scroller with what is rendered above it (a source's hero, the
 * list header, the glass header's reserve, notices), so this changes whenever any of those resize,
 * appear or go away.
 *
 * @param {object} params
 * @param {HTMLElement | null} params.listElement - The element that wraps the virtualizer.
 * @param {import("react").RefObject<HTMLElement>} params.scrollRootRef - The scroll container.
 * @param {number} params.scrollRootRevision - Changes when the scroll container is replaced.
 * @returns {number} The start margin in pixels.
 */
export default function useListStartMargin({ listElement, scrollRootRef, scrollRootRevision }) {
  const [startMargin, setStartMargin] = useState(0)
  const measureRef = useRef(null)

  useLayoutEffect(() => {
    const scroller = scrollRootRef.current
    if (!listElement || !scroller) {
      measureRef.current = null
      return
    }

    const observed = new Set()
    const measure = () => {
      const next = getListStartMargin({
        listTop: listElement.getBoundingClientRect().top,
        scrollerClientTop: scroller.clientTop,
        scrollerTop: scroller.getBoundingClientRect().top,
        scrollTop: scroller.scrollTop,
      })
      setStartMargin((current) => (current === next ? current : next))
    }
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(() => measure()) : null
    // The scroller's content box changes with its top padding (the glass header's reserve); the
    // elements before the list change with the header (a hero folding, a notice appearing).
    const observe = () => {
      if (!observer) {
        return
      }
      for (const node of [scroller, ...getPrecedingElements(listElement)]) {
        if (!observed.has(node)) {
          observed.add(node)
          observer.observe(node)
        }
      }
    }
    measureRef.current = () => {
      observe()
      measure()
    }
    measureRef.current()

    return () => {
      measureRef.current = null
      observer?.disconnect()
    }
  }, [listElement, scrollRootRef, scrollRootRevision])

  // A render can add or remove something above the list (the resume button, an error banner)
  // without resizing anything observed: measure again after every render.
  useLayoutEffect(() => {
    measureRef.current?.()
  })

  return startMargin
}

const getPrecedingElements = (element) => {
  const nodes = []
  for (let node = element.previousElementSibling; node; node = node.previousElementSibling) {
    nodes.push(node)
  }
  return nodes
}
