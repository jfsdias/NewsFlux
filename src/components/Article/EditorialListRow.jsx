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
import { articleCardSettingsState } from "@/store/settingsState"
import { fallbackTint } from "@/utils/card-tint"
import {
  EDITORIAL_IMAGE_CLASSES,
  EDITORIAL_MODULES,
  getEditorialDayKind,
} from "@/utils/editorial-layout"

import "./EditorialList.css"
import "./ListCover.css"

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

const useDayLabel = (dayKey) => {
  const { polyglot } = useStore(polyglotState)
  const { formatSectionDate } = useDateLabels()
  const kind = getEditorialDayKind(dayKey, new Date(useStore(currentDayState)))
  return kind === "date" ? formatSectionDate(dayKey) : polyglot.t(SECTION_LABEL_KEYS[kind])
}

const EditorialSection = ({ dayKey }) => (
  <div className="editorial-section" data-editorial-module="section" role="listitem">
    <h2 className="editorial-section-title">{useDayLabel(dayKey)}</h2>
  </div>
)

// The photo stands where the first day's heading was: assistive tech still finds it, in the cover.
const CoverSection = ({ dayKey }) => <h2 className="a11y-visually-hidden">{useDayLabel(dayKey)}</h2>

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

const tintStyle = (entry) => {
  const { accent, tint } = fallbackTint(entry.feed_id ?? entry.feed?.id)
  return { "--imm-glow": accent, "--imm-bg": tint }
}

// `tile` puts the image above the text, for the half-width cells of a pair. A medium story on its own
// row keeps the image beside the text at every width: above it, a wide pane would give the image the
// whole row, larger than the lead's.
function mediumModule(image, prominence, summaryLines, tile) {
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
      excerptLines: text ? summaryLines : 0,
    },
  }
}

// `coverSection`: this story's photo opens the list, from the top edge of the screen down to its
// headline (ListCover.css), over this row, the first day's heading. `coverOffset` is how far below
// that edge the rows start. `underCover`: the row of that heading itself, left empty.
const EditorialListRow = ({
  coverOffset = 0,
  coverSection,
  renderEntry,
  row,
  underCover = false,
}) => {
  const cover = Boolean(coverSection)
  const { summaryLines } = useStore(articleCardSettingsState)
  const [, rerender] = useReducer((count) => count + 1, 0)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const leadId = cover || row.type === EDITORIAL_MODULES.LEAD ? row.entry.id : null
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
            presentationClassName: classNames(LEAD_ENTRY.presentationClassName, {
              "editorial-cover": cover,
            }),
            prominence: row.prominence,
            presenterProps: Object.freeze({
              ...LEAD_ENTRY.presenterProps,
              ...(textLead ? { media: "none", deck: "never", excerptLines: 3 } : {}),
              failedCover: isFailedLead,
              onCoverFailed: () => {
                recordFailedLeadCover(leadId, getDataSessionRevision())
                rerender()
              },
            }),
          }),
    [cover, leadId, textLead, isFailedLead, row.prominence],
  )

  if (row.type === EDITORIAL_MODULES.SECTION) {
    return underCover ? <div role="presentation" /> : <EditorialSection dayKey={row.dayKey} />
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
            {renderEntry(
              entry,
              mediumModule(row.images[index], row.prominence[index], summaryLines, true),
            )}
          </div>
        ))}
      </div>
    )
  }

  const { type } = row
  const medium = !cover && type === EDITORIAL_MODULES.MEDIUM

  return (
    <div
      data-editorial-module={type}
      role="listitem"
      className={classNames("editorial-item", `editorial-item-${type}`, {
        "editorial-item-cover": cover,
      })}
      style={{
        ...(leadId !== null || medium ? tintStyle(row.entry) : {}),
        ...(cover ? { "--list-cover-offset": `${coverOffset}px` } : {}),
      }}
    >
      {cover && <CoverSection dayKey={coverSection.dayKey} />}
      {renderEntry(
        row.entry,
        medium
          ? mediumModule(row.image, row.prominence, summaryLines, false)
          : (leadModule ?? SINGLE_ENTRY_MODULES[type]),
      )}
    </div>
  )
}

export default EditorialListRow
