import { useLayoutEffect, useRef } from "react"

import LeadStory from "./LeadStory"
import SecondaryStory from "./SecondaryStory"

const ignore = () => {}

/**
 * The cards of the stories not yet measured, each as a lead and as a secondary, laid out at the
 * page's width and never shown. Their heights say how many stories a page holds whole
 * (magazine-pages); they are gone again before the screen is painted. Each card is measured as read,
 * the taller of its two states, so reading a story never moves it to another page.
 */
const MagazineMeasure = ({ entries, layout, onMeasure, polyglot, probeRef, width, withThumb }) => {
  /** @type {import("react").RefObject<HTMLDivElement | null>} */
  const ref = useRef(null)

  useLayoutEffect(() => {
    const layer = ref.current
    if (!layer) {
      return
    }
    const heightOf = (node, selector) => node.querySelector(selector).getBoundingClientRect().height
    onMeasure(
      [...layer.children].map((node) => [
        Number(/** @type {HTMLElement} */ (node).dataset.measure),
        { lead: heightOf(node, ".mag-lead"), secondary: heightOf(node, ".mag-secondary") },
      ]),
    )
  }, [entries, onMeasure])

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
          data-kind={layout.kind}
          data-measure={entry.id}
          style={{
            "--mag-row-h": `${layout.rowHeight}px`,
            "--mag-cols": layout.secondaries,
          }}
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
