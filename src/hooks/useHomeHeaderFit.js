import { useLayoutEffect } from "react"

import { getCrease } from "@/utils/book-fold"

const SIZES = ["long", "short", "brief"]
// Under this width beside the icons (a phone of 360px or less) the time's icon may stand alone.
const ICON_ROOM = 160

const textBoxesOf = (element) => {
  const range = document.createRange()
  range.selectNodeContents(element)
  return [...range.getClientRects()]
}

const linesOf = (element) => new Set(textBoxesOf(element).map(({ top }) => Math.round(top))).size

const rightOf = (element) => element.getBoundingClientRect().right

/** Where the left page of an open book ends: nothing is written over its crease. */
const pageEndOf = (header) => {
  if (!header.closest(".app[data-book-fold]")) {
    return Infinity
  }
  const style = getComputedStyle(header)
  const hingeLeft = Number.parseFloat(style.getPropertyValue("--nf-fold-left"))
  const rightLeft = Number.parseFloat(style.getPropertyValue("--nf-fold-right"))
  return getCrease({ hingeLeft, hingeWidth: rightLeft - hingeLeft, rightLeft }).start || Infinity
}

/**
 * Lays Home's header out for the room its words really have, whatever the language and the size of
 * the text. Beside the name, the time of the last update shows the longest of its forms that fits
 * (`data-refresh-size`). When not even the shortest does, it takes a line of its own under the name
 * (`data-refresh-row`); in a very narrow window the icon alone will do, but never for a failure,
 * which is told in words. A date that would fold beside the icons gets the whole width
 * (`data-date-row`).
 *
 * The page's name, which the bottom bar shows as well, is only read out (`data-name-hidden`) when it
 * has no room beside the controls, or none for even the icon after it: an Undo on offer in a narrow
 * window, or in very large text.
 */
const fitHomeHeader = (header) => {
  const date = header.querySelector(".home-header-date")
  const name = header.querySelector(".home-header-name")
  const title = header.querySelector("h1")
  const button = header.querySelector(".home-refresh")
  const { dataset } = header
  const hadRow = dataset.refreshRow !== undefined
  const pageEnd = pageEndOf(header)
  delete dataset.dateRow
  delete dataset.nameHidden
  delete dataset.refreshRow
  delete dataset.refreshSize

  date.style.maxWidth =
    pageEnd === Infinity ? "" : `${pageEnd - date.getBoundingClientRect().left}px`
  if (linesOf(date) > 1) {
    dataset.dateRow = ""
  }
  // Half a pixel for the fractions the browser rounds away, but none of it over the crease.
  const limit = Math.min(rightOf(name) + 0.5, pageEnd)
  const isNameTooLong = textBoxesOf(title).some(({ right }) => right > limit)
  if (isNameTooLong) {
    dataset.nameHidden = ""
  }
  if (!button) {
    return
  }

  const sizes = SIZES.filter((size) => button.querySelector(`.home-refresh-text-${size}`))
  const pickSize = (limit) =>
    sizes.some((size) => {
      dataset.refreshSize = size
      return rightOf(button) <= limit
    })
  const pickIcon = () => {
    dataset.refreshSize = "icon"
    return rightOf(button) <= limit
  }
  const { width } = name.getBoundingClientRect()
  if (pickSize(limit)) {
    return
  }
  // While it refreshes the turning icon says so, unless the words already have their line.
  const isBusy = button.classList.contains("home-refresh-busy")
  const isFailed = button.classList.contains("home-refresh-failed")
  if (isBusy ? !hadRow : width < ICON_ROOM && !isFailed) {
    if (pickIcon()) {
      return
    }
    dataset.nameHidden = ""
    if (pickSize(limit) || pickIcon()) {
      return
    }
    if (!isNameTooLong) {
      delete dataset.nameHidden
    }
  }
  dataset.refreshRow = ""
  const end = rightOf(header) - Number.parseFloat(getComputedStyle(header).paddingInlineEnd)
  if (!pickSize(Math.min(end + 0.5, pageEnd))) {
    dataset.refreshRow = "fold"
  }
}

/** Keeps the header fitted while its words, its controls, the text size or the window change. */
const useHomeHeaderFit = (headerRef) => {
  useLayoutEffect(() => {
    const header = headerRef.current
    if (!header) {
      return
    }
    const fit = () => fitHomeHeader(header)
    fit()
    // Before the next paint. The fit itself only writes attributes, which are not observed.
    const wording = new MutationObserver(fit)
    wording.observe(header, { characterData: true, childList: true, subtree: true })
    const app = header.closest(".app")
    if (app) {
      wording.observe(app, { attributeFilter: ["data-book-fold"] })
    }
    // None of these takes its size from the fit, so it cannot call itself.
    const room = new ResizeObserver(fit)
    for (const element of [
      header.closest(".entry-col"),
      header.querySelector("h1"),
      header.querySelector(".home-header-actions"),
    ]) {
      if (element) {
        room.observe(element)
      }
    }
    return () => {
      wording.disconnect()
      room.disconnect()
    }
  }, [headerRef])
}

export default useHomeHeaderFit
