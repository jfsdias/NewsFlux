import { useLayoutEffect, useRef } from "react"

import LeadStory from "./LeadStory"
import SecondaryStory from "./SecondaryStory"

import { columnsFor } from "@/utils/magazine-layout"

const ignore = () => {}

/**
 * The cards of the stories not yet measured, each as a lead and as a secondary, laid out at the
 * page's width and never shown. Their heights say how many stories a page holds whole
 * (magazine-pages); they are gone again before the screen is painted. The same cards are read in
 * each number of columns a page may have, and the leads with and without their excerpt. Each card is
 * measured as read, the taller of its two states, so reading a story never moves it to another page.
 */
const MagazineMeasure = ({ entries, layout, onMeasure, polyglot, probeRef, width, withThumb }) => {
  /** @type {import("react").RefObject<HTMLDivElement | null>} */
  const ref = useRef(null)
  const { kind, secondaries } = layout

  useLayoutEffect(() => {
    const layer = ref.current
    if (!layer) {
      return
    }
    const heightsOf = (selector) =>
      [...layer.querySelectorAll(selector)].map((card) => card.getBoundingClientRect().height)
    const leads = heightsOf(".mag-lead")
    layer.dataset.tight = "true"
    const tightLeads = heightsOf(".mag-lead")
    delete layer.dataset.tight
    const byColumns = []
    for (let columns = 1; columns <= columnsFor(kind, secondaries); columns += 1) {
      layer.style.setProperty("--mag-cols", String(columns))
      byColumns[columns] = heightsOf(".mag-secondary")
    }
    onMeasure(
      entries.map((entry, index) => [
        entry,
        {
          lead: leads[index],
          tightLead: tightLeads[index],
          secondary: byColumns.map((heights) => heights[index]),
        },
      ]),
    )
  }, [entries, kind, onMeasure, secondaries])

  const storyProps = (entry) => ({
    entry,
    isOpen: false,
    isRead: true,
    isSizing: true,
    polyglot,
    onOpen: ignore,
    onSummarize: ignore,
    onToggleStar: ignore,
  })

  const cards = (
    <div ref={ref} inert aria-hidden="true" className="mag-measure" style={{ width }}>
      {entries.map((entry) => (
        <section
          key={entry.id}
          className="mag-page"
          data-kind={kind}
          style={{ "--mag-row-h": `${layout.rowHeight}px` }}
        >
          <LeadStory {...storyProps(entry)} />
          <div className="mag-secondaries">
            <SecondaryStory {...storyProps(entry)} withThumb={withThumb} />
          </div>
        </section>
      ))}
    </div>
  )

  // The line of text is always there: it says when the cards have to be measured again.
  return (
    <>
      <span ref={probeRef} aria-hidden="true" className="mag-text-probe">
        Catch up
      </span>
      {entries.length > 0 && cards}
    </>
  )
}

export default MagazineMeasure
