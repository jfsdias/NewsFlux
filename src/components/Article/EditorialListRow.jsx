import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useMemo, useReducer } from "react"

import ArticleCard from "./ArticleCard"
import ArticleGridCard from "./ArticleGridCard"
import EditorialBrief from "./EditorialBrief"

import { polyglotState } from "@/hooks/useLanguage"
import { dataState, getDataSessionRevision } from "@/store/dataState"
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
// away and back does not try the broken image again, bounded per session and cleared when back online.
const MAX_FAILED_LEAD_COVERS = 500
const failedLeadCovers = new Set()
let failedLeadCoversSessionRevision = getDataSessionRevision()

const clearFailedLeadCovers = () => {
  failedLeadCovers.clear()
}

const syncFailedLeadCoversSession = (sessionRevision) => {
  if (failedLeadCoversSessionRevision !== sessionRevision) {
    failedLeadCoversSessionRevision = sessionRevision
    failedLeadCovers.clear()
  }
}

const recordFailedLeadCover = (leadId, sessionRevision) => {
  syncFailedLeadCoversSession(sessionRevision)
  if (failedLeadCovers.has(leadId)) {
    failedLeadCovers.delete(leadId)
  } else if (failedLeadCovers.size >= MAX_FAILED_LEAD_COVERS) {
    const oldest = failedLeadCovers.values().next().value
    if (oldest !== undefined) {
      failedLeadCovers.delete(oldest)
    }
  }
  failedLeadCovers.add(leadId)
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("online", clearFailedLeadCovers)
}

const EditorialListRow = ({ renderEntry, row }) => {
  const [, rerender] = useReducer((count) => count + 1, 0)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const leadId = row.type === EDITORIAL_MODULES.LEAD ? row.entry.id : null
  const isFailedLead =
    leadId !== null &&
    failedLeadCoversSessionRevision === sessionRevision &&
    failedLeadCovers.has(leadId)

  useEffect(() => {
    syncFailedLeadCoversSession(sessionRevision)
  }, [sessionRevision])

  useEffect(() => {
    if (!isFailedLead) {
      return
    }
    const handleOnline = () => {
      clearFailedLeadCovers()
      rerender()
    }
    globalThis.addEventListener("online", handleOnline)
    return () => globalThis.removeEventListener("online", handleOnline)
  }, [isFailedLead])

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
                recordFailedLeadCover(leadId, getDataSessionRevision())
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
