import LeadStory from "./LeadStory"
import SecondaryStory from "./SecondaryStory"

// Compositions whose secondary stories have room for a thumbnail.
const THUMB_KINDS = new Set(["wide", "portrait"])

/**
 * One magazine page: the lead and its secondary stories, laid out by `layout.kind` (see
 * utils/magazine-layout). Row heights come from the same layout, so the page never overflows.
 */
const MagazinePage = ({ entryOf, handlers, label, layout, page, polyglot, side }) => {
  const lead = entryOf(page.leadId)
  const secondaries = page.secondaryIds.map((id) => entryOf(id)).filter(Boolean)
  const storyProps = (entry) => ({
    entry,
    isRead: entry.status === "read",
    polyglot,
    onOpen: handlers.open,
    onSummarize: handlers.summarize,
    onToggleStar: handlers.toggleStar,
  })

  return (
    <section
      aria-label={label}
      className="mag-page"
      data-kind={layout.kind}
      data-page-index={page.index}
      data-section-id={page.sectionId}
      data-side={side}
      data-testid="magazine-page"
      style={{
        "--mag-row-h": `${layout.rowHeight}px`,
        "--mag-cols": layout.secondaries,
      }}
    >
      {lead && <LeadStory {...storyProps(lead)} />}
      {secondaries.length > 0 && (
        <div className="mag-secondaries">
          {secondaries.map((entry) => (
            <SecondaryStory
              key={entry.id}
              {...storyProps(entry)}
              withThumb={THUMB_KINDS.has(layout.kind)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

export default MagazinePage
