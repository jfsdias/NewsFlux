import LeadStory from "./LeadStory"
import SecondaryStory from "./SecondaryStory"

import { columnsFor, hasThumbnails } from "@/utils/magazine-layout"

/**
 * One magazine page: the lead and its secondary stories, laid out by `layout.kind` (see
 * utils/magazine-layout). `openId` is the story open beside the page. Row heights are minimums: the
 * pages are cut so that their cards fit whole (magazine-pages), and only a card taller than the page
 * on its own makes it scroll. A `isTight` page gives its lead's excerpt up for one more story.
 */
const MagazinePage = ({ entryOf, handlers, label, layout, openId, page, polyglot, side }) => {
  const lead = entryOf(page.leadId)
  const secondaries = page.secondaryIds.map((id) => entryOf(id)).filter(Boolean)
  const storyProps = (entry) => ({
    entry,
    isOpen: entry.id === openId,
    isRead: entry.status === "read" && entry.id !== openId,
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
      data-tight={page.isTight || undefined}
      style={{
        "--mag-row-h": `${layout.rowHeight}px`,
        "--mag-cols": columnsFor(layout.kind, secondaries.length),
      }}
    >
      {lead && <LeadStory {...storyProps(lead)} />}
      {secondaries.length > 0 && (
        <div className="mag-secondaries">
          {secondaries.map((entry) => (
            <SecondaryStory
              key={entry.id}
              {...storyProps(entry)}
              withThumb={hasThumbnails(layout.kind)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

export default MagazinePage
