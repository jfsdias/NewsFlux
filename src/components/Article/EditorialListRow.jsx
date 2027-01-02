import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useMemo, useReducer } from "react"

import ArticleCard from "./ArticleCard"
import ArticleGridCard from "./ArticleGridCard"
import EditorialBrief from "./EditorialBrief"

import useDateLabels from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { currentDayState } from "@/store/clockState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { fallbackTint } from "@/utils/card-tint"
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
export const BRIEF_ENTRY = Object.freeze({
  compactRow: true,
  layout: "column",
  presentationClassName: "editorial-module editorial-brief",
  presenter: EditorialBrief,
})
const LEAD_ENTRY = Object.freeze({
  layout: "card",
  presentationClassName: "editorial-module editorial-lead",
  presenter: ArticleGridCard,
  presenterProps: Object.freeze({ deck: "always", deckBeside: 4, media: "reserve" }),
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

export const useDayLabel = (dayKey) => {
  const { polyglot } = useStore(polyglotState)
  const { formatSectionDate } = useDateLabels()
  const kind = getEditorialDayKind(dayKey, new Date(useStore(currentDayState)))
  return kind === "date" ? formatSectionDate(dayKey) : polyglot.t(SECTION_LABEL_KEYS[kind])
}

export const EditorialSection = ({ dayKey }) => (
  <div className="editorial-section" data-editorial-module="section" role="listitem">
    <h2 className="editorial-section-title">{useDayLabel(dayKey)}</h2>
  </div>
)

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

export const tintStyle = (entry) => {
  const { accent, tint } = fallbackTint(entry.feed_id ?? entry.feed?.id)
  return { "--imm-glow": accent, "--imm-bg": tint }
}

// `tile` puts the image above the text, for the half-width cells of a pair. A medium story on its own
// row keeps the image beside the text at every width: above it, a wide pane would give the image the
// whole row, larger than the lead's.
function mediumModule(image, prominence, tile) {
  const text = image === EDITORIAL_IMAGE_CLASSES.NONE
  const base = text ? TILE_TEXT_ENTRY : TILE_MEDIA_ENTRY
  return {
    ...base,
    prominence,
    presentationClassName: classNames("editorial-module editorial-medium", {
      "editorial-tile": tile && !text,
      "editorial-medium-row": !tile || text,
    }),
    presenterProps: {
      ...base.presenterProps,
      compactTime: true,
      deck: "never",
      excerpt: text ? 2 : 0,
    },
  }
}

// `grow`: across the fold, the story's share of what its column lacks beside the other one.
/**
 * @param {{ grow?: number, renderEntry: (entry: Object, props: Object) => import("react").ReactNode,
 *   row: Object }} props
 */
const EditorialListRow = ({ grow, renderEntry, row }) => {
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

  // Keep the frame for a failed cover. A text lead never reserves one.
  const textLead = row.image === EDITORIAL_IMAGE_CLASSES.NONE
  const leadModule = useMemo(
    () =>
      leadId === null
        ? null
        : Object.freeze({
            ...LEAD_ENTRY,
            prominence: row.prominence,
            presenterProps: Object.freeze({
              ...LEAD_ENTRY.presenterProps,
              ...(textLead ? { media: "none", deck: "never", excerpt: 3 } : {}),
              failedCover: isFailedLead,
              onCoverFailed: () => {
                recordFailedLeadCover(leadId, getDataSessionRevision())
                rerender()
              },
            }),
          }),
    [leadId, textLead, isFailedLead, row.prominence],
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
            style={tintStyle(entry)}
          >
            {renderEntry(entry, mediumModule(row.images[index], row.prominence[index], true))}
          </div>
        ))}
      </div>
    )
  }

  const { type } = row
  const medium = type === EDITORIAL_MODULES.MEDIUM

  return (
    <div
      className={`editorial-item editorial-item-${type}`}
      data-editorial-module={type}
      role="listitem"
      style={{
        ...(leadId !== null || medium ? tintStyle(row.entry) : {}),
        ...(grow ? { flexGrow: grow } : {}),
      }}
    >
      {renderEntry(
        row.entry,
        medium
          ? mediumModule(row.image, row.prominence, false)
          : (leadModule ?? SINGLE_ENTRY_MODULES[type]),
      )}
    </div>
  )
}

export default EditorialListRow
