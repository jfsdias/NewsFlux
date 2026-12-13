import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useMemo, useReducer } from "react"

import ArticleCard from "./ArticleCard"
import ArticleGridCard from "./ArticleGridCard"
import EditorialBrief from "./EditorialBrief"

import { polyglotState } from "@/hooks/useLanguage"
import { formatSectionDate } from "@/utils/date"
import {
  EDITORIAL_IMAGE_CLASSES,
  EDITORIAL_MODULES,
  getEditorialDayKind,
} from "@/utils/editorial-layout"

import "./EditorialList.css"

const SECTION_LABEL_KEYS = {
  today: "article_list.section_today",
  undated: "article_list.section_undated",
  yesterday: "article_list.section_yesterday",
}

// How each module renders through ArticleEntry. Rows and briefs use the compact row shell (swipe,
// ⋯, long-press); leads and tiles use the card shell with swipe enabled too. Objects are module-level so ArticleEntry's
// memo holds.
const ROW_ENTRY = Object.freeze({
  compactRow: true,
  layout: "column",
  presentationClassName: "editorial-module editorial-row",
  presenter: ArticleCard,
  presenterProps: Object.freeze({ coverDisplayMode: "auto" }),
})
const BRIEF_ENTRY = Object.freeze({
  compactRow: true,
  layout: "column",
  presentationClassName: "editorial-module editorial-brief",
  presenter: EditorialBrief,
})
const LEAD_ENTRY = Object.freeze({
  layout: "card",
  presentationClassName: "editorial-module editorial-lead",
  presenter: ArticleGridCard,
  presenterProps: Object.freeze({ deck: "always", media: "reserve" }),
  swipeable: true,
})
const TILE_MEDIA_ENTRY = Object.freeze({
  layout: "card",
  presentationClassName: "editorial-module editorial-tile",
  presenter: ArticleGridCard,
  presenterProps: Object.freeze({ deck: "never", media: "reserve" }),
  swipeable: true,
})
const TILE_TEXT_ENTRY = Object.freeze({
  layout: "card",
  presentationClassName: "editorial-module editorial-tile editorial-tile-text",
  presenter: ArticleGridCard,
  presenterProps: Object.freeze({ deck: "always", media: "none" }),
  swipeable: true,
})

const SINGLE_ENTRY_MODULES = {
  [EDITORIAL_MODULES.BRIEF]: BRIEF_ENTRY,
  [EDITORIAL_MODULES.LEAD]: LEAD_ENTRY,
  [EDITORIAL_MODULES.ROW]: ROW_ENTRY,
}

const EditorialSection = ({ dayKey }) => {
  const { polyglot } = useStore(polyglotState)
  const kind = getEditorialDayKind(dayKey)
  const label = kind === "date" ? formatSectionDate(dayKey) : polyglot.t(SECTION_LABEL_KEYS[kind])

  return (
    <div className="editorial-section" data-editorial-module="section" role="listitem">
      <h2 className="editorial-section-title">{label}</h2>
    </div>
  )
}

// One virtualized row of the editorial list. `renderEntry(entry, moduleProps)` renders the
// ArticleEntry with the list's own props (activation, selection, read-on-scroll).
// Leads whose image failed to load. Kept outside the component so a virtualized row that scrolls
// away and back does not try the broken image again.
const failedLeadCovers = new Set()

const EditorialListRow = ({ renderEntry, row }) => {
  const [, rerender] = useReducer((count) => count + 1, 0)
  const leadId = row.type === EDITORIAL_MODULES.LEAD ? row.entry.id : null
  // A lead is chosen for its image: when every candidate fails it is a normal row, not an empty
  // frame above a headline.
  const leadModule = useMemo(
    () =>
      leadId === null
        ? null
        : Object.freeze({
            ...LEAD_ENTRY,
            presenterProps: Object.freeze({
              ...LEAD_ENTRY.presenterProps,
              onCoverFailed: () => {
                failedLeadCovers.add(leadId)
                rerender()
              },
            }),
          }),
    [leadId],
  )

  if (row.type === EDITORIAL_MODULES.SECTION) {
    return <EditorialSection dayKey={row.dayKey} />
  }

  if (row.type === EDITORIAL_MODULES.PAIR) {
    return (
      <div
        role="presentation"
        className={classNames("editorial-pair", {
          "editorial-pair-single": row.closed && row.entries.length === 1,
        })}
      >
        {row.entries.map((entry, index) => (
          <div
            key={entry.id}
            className="editorial-pair-cell"
            data-editorial-module="pair"
            role="listitem"
          >
            {renderEntry(
              entry,
              row.images[index] === EDITORIAL_IMAGE_CLASSES.STRONG
                ? TILE_MEDIA_ENTRY
                : TILE_TEXT_ENTRY,
            )}
          </div>
        ))}
      </div>
    )
  }

  const isFailedLead = leadId !== null && failedLeadCovers.has(leadId)
  const type = isFailedLead ? EDITORIAL_MODULES.ROW : row.type

  return (
    <div
      className={`editorial-item editorial-item-${type}`}
      data-editorial-module={type}
      role="listitem"
    >
      {renderEntry(
        row.entry,
        leadId !== null && !isFailedLead ? leadModule : SINGLE_ENTRY_MODULES[type],
      )}
    </div>
  )
}

export default EditorialListRow
