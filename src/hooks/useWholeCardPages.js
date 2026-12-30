import { useCallback, useEffect, useMemo, useState } from "react"

import useMeasuredSize from "@/hooks/useMeasuredSize"
import { columnsFor, fitPage, hasThumbnails } from "@/utils/magazine-layout"
import { buildMagazinePages } from "@/utils/magazine-pages"

const NOTHING_MEASURED = new Map()

/** A number that grows each time fonts finish loading: what was measured before is out of date. */
const useLoadedFonts = () => {
  const [loads, setLoads] = useState(0)
  useEffect(() => {
    const count = () => setLoads((current) => current + 1)
    document.fonts.addEventListener("loadingdone", count)
    return () => document.fonts.removeEventListener("loadingdone", count)
  }, [])
  return loads
}

/**
 * Catch up's pages, each holding only cards that fit whole. The layout's slot count is the most a
 * page holds; how many of them fit is measured on the cards themselves, laid out unseen at the
 * page's own width (MagazineMeasure).
 *
 * Returns the pages, the props of the MagazineMeasure the stage has to render, and the ref for the
 * open book's right page.
 */
const useWholeCardPages = ({
  categories,
  entryOf,
  layout,
  polyglot,
  shownIds,
  spread,
  stageSize,
  standsOut,
}) => {
  // The open book's right page, narrower than the left where the system keeps a strip beside it.
  const [rightPageRef, rightPageSize] = useMeasuredSize()
  // A line of card text: its size changes when the fonts arrive or the reader's text size changes.
  const [probeRef, probeSize] = useMeasuredSize()
  // A card's own fonts may arrive after that line's.
  const fontLoads = useLoadedFonts()
  // Card heights at the page as it is now; anything that changes them starts over.
  const [measured, setMeasured] = useState({ key: "", heights: NOTHING_MEASURED })

  // Cards are measured at the narrower of the pages in view, so that they fit on either.
  const cardPageWidth =
    spread && rightPageSize.width > 0
      ? Math.min(stageSize.width, rightPageSize.width)
      : stageSize.width
  const measureKey = [
    layout.kind,
    layout.secondaries,
    cardPageWidth,
    stageSize.height,
    probeSize.width,
    probeSize.height,
    fontLoads,
  ].join(":")
  const heights = measured.key === measureKey ? measured.heights : NOTHING_MEASURED

  const unmeasured = useMemo(
    () =>
      stageSize.height > 0
        ? (shownIds ?? [])
            .filter((id) => !heights.has(id))
            .map((id) => entryOf(id))
            .filter(Boolean)
        : [],
    [entryOf, heights, shownIds, stageSize.height],
  )
  const keepHeights = useCallback(
    (added) =>
      setMeasured((current) => ({
        key: measureKey,
        heights: new Map([...(current.key === measureKey ? current.heights : []), ...added]),
      })),
    [measureKey],
  )

  const pages = useMemo(() => {
    if (!shownIds) {
      return []
    }
    const stories = shownIds
      .map((id) => entryOf(id))
      .filter(Boolean)
      .map((entry) => ({
        id: entry.id,
        sectionId: String(entry.feed?.category?.id ?? 0),
        hasImage: Boolean(entry.coverSource),
        isNews: standsOut(entry),
      }))
    // A story not measured yet counts as fitting, until it is measured (before the paint).
    const fitOf = (ids, leadId) => {
      if (!ids.every((id) => heights.has(id))) {
        return "full"
      }
      const secondaryIds = ids.filter((id) => id !== leadId)
      const columns = columnsFor(layout.kind, secondaryIds.length)
      return fitPage(
        { kind: layout.kind, pageHeight: stageSize.height },
        heights.get(leadId),
        secondaryIds.map((id) => heights.get(id).secondary[columns]),
      )
    }
    return buildMagazinePages(stories, {
      fits: (ids, leadId) => fitOf(ids, leadId) !== null,
      sectionOrder: categories.map((category) => String(category.id)),
      slotsPerPage: layout.slots,
    }).map((page) => ({ ...page, isTight: fitOf(page.ids, page.leadId) === "tight" }))
  }, [
    categories,
    entryOf,
    heights,
    layout.kind,
    layout.slots,
    shownIds,
    stageSize.height,
    standsOut,
  ])

  const measureProps = {
    entries: unmeasured,
    layout,
    polyglot,
    probeRef,
    width: cardPageWidth,
    withThumb: hasThumbnails(layout.kind),
    onMeasure: keepHeights,
  }

  return { measureProps, pages, rightPageRef }
}

export default useWholeCardPages
