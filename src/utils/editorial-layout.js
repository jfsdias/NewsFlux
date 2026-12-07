// Editorial list layout: maps the displayed entries to a small vocabulary of modules (lead, row,
// pair of tiles, brief) separated by day sections. See docs/design/EDITORIAL_LIST_LAYOUT.md.
//
// The assignment is a left fold over the entries: each decision depends only on the entries before
// it, so appending a page never changes earlier modules. Decisions are also frozen per scope through
// `previous`, so an entry keeps its module when it is marked read, starred or when a neighbour is
// removed (mute, filter).

export const EDITORIAL_MODULES = Object.freeze({
  BRIEF: "brief",
  LEAD: "lead",
  PAIR: "pair",
  ROW: "row",
  SECTION: "section",
})

export const EDITORIAL_WIDTHS = Object.freeze({ NARROW: "narrow", WIDE: "wide" })

export const EDITORIAL_IMAGE_CLASSES = Object.freeze({
  NONE: "none",
  STRONG: "strong",
  THUMB: "thumb",
})

// Owner-tunable thresholds. Changing them changes the look of the feed, not its correctness.
export const EDITORIAL_RULES = Object.freeze({
  // A section's lead is the first eligible entry among its first `leadWindow` entries.
  leadWindow: 3,
  // Standard modules (rows and briefs) between two features.
  featureInterval: Object.freeze({ narrow: 6, wide: 4 }),
  // A "strong" image can carry a lead or a tile.
  strongImageMinWidth: 560,
  strongImageMinAspect: 1.15,
  strongImageMaxAspect: 2.4,
  // The list pane is "wide" when it fits this many card-grid columns (two 300 px columns).
  wideMinColumns: 2,
})

const STRONG_UNSIZED_KINDS = new Set(["figure-image"])
const UNDATED_DAY_KEY = "undated"

// Internal per-entry decisions; pairs record which side of the pair the entry is on.
const DECISIONS = Object.freeze({
  BRIEF: "brief",
  LEAD: "lead",
  PAIR_END: "pair-end",
  PAIR_START: "pair-start",
  ROW: "row",
})

const toPositiveNumber = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

const getCoverCandidates = (entry) => {
  if (Array.isArray(entry?.coverCardCandidates)) {
    return entry.coverCardCandidates
  }
  if (Array.isArray(entry?.coverCandidates) && entry.coverCandidates.length > 0) {
    return entry.coverCandidates
  }
  return entry?.coverSource
    ? [{ height: entry.coverHeight, src: entry.coverSource, width: entry.coverWidth }]
    : []
}

const isFeedPreferred = (candidate) =>
  candidate.isFeedPreferred === true ||
  (typeof candidate.reason === "string" && candidate.reason.includes("feed-specific-primary-image"))

/** Classifies the entry's best cover as strong (lead/tile), thumb (row thumbnail) or none. */
export const getEditorialImageClass = (entry, rules = EDITORIAL_RULES) => {
  const candidate = getCoverCandidates(entry).find((item) => item?.src)
  if (!candidate) {
    return EDITORIAL_IMAGE_CLASSES.NONE
  }

  const width = toPositiveNumber(candidate.width)
  const height = toPositiveNumber(candidate.height)
  const resolutionHint = toPositiveNumber(candidate.resolutionHint)

  if (width && height) {
    const aspectRatio = width / height
    return width >= rules.strongImageMinWidth &&
      aspectRatio >= rules.strongImageMinAspect &&
      aspectRatio <= rules.strongImageMaxAspect
      ? EDITORIAL_IMAGE_CLASSES.STRONG
      : EDITORIAL_IMAGE_CLASSES.THUMB
  }

  if (Math.max(width ?? 0, resolutionHint ?? 0) >= rules.strongImageMinWidth) {
    return EDITORIAL_IMAGE_CLASSES.STRONG
  }

  if (
    !width &&
    !height &&
    (STRONG_UNSIZED_KINDS.has(candidate.kind) || isFeedPreferred(candidate))
  ) {
    return EDITORIAL_IMAGE_CLASSES.STRONG
  }

  return EDITORIAL_IMAGE_CLASSES.THUMB
}

const padDatePart = (value) => String(value).padStart(2, "0")

/** Local calendar day (YYYY-MM-DD) of a date value, or "undated". */
export const getEditorialDayKey = (value) => {
  if ([null, undefined, ""].includes(value)) {
    return UNDATED_DAY_KEY
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return UNDATED_DAY_KEY
  }
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`
}

/** "today", "yesterday", "undated" or "date" for a day key relative to `now`. */
export const getEditorialDayKind = (dayKey, now = new Date()) => {
  if (dayKey === UNDATED_DAY_KEY) {
    return "undated"
  }
  if (dayKey === getEditorialDayKey(now)) {
    return "today"
  }
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  return dayKey === getEditorialDayKey(yesterday) ? "yesterday" : "date"
}

/** Width class of the list pane from the card-grid column count it fits. */
export const getEditorialWidth = (columnCount, rules = EDITORIAL_RULES) =>
  Number(columnCount) >= rules.wideMinColumns ? EDITORIAL_WIDTHS.WIDE : EDITORIAL_WIDTHS.NARROW

const normalizeWidth = (width) =>
  width === EDITORIAL_WIDTHS.WIDE ? EDITORIAL_WIDTHS.WIDE : EDITORIAL_WIDTHS.NARROW

const decideNewEntry = ({ entry, image, rules, section, sinceFeature, width }) => {
  const isUnread = entry.status === "unread"
  const isStrong = image === EDITORIAL_IMAGE_CLASSES.STRONG

  if (isUnread && isStrong && !section.leadTaken && section.count < rules.leadWindow) {
    return DECISIONS.LEAD
  }
  if (isUnread && isStrong && sinceFeature >= rules.featureInterval[width]) {
    return width === EDITORIAL_WIDTHS.WIDE ? DECISIONS.PAIR_START : DECISIONS.LEAD
  }
  return isUnread ? DECISIONS.ROW : DECISIONS.BRIEF
}

/**
 * Assigns editorial modules to the displayed entries.
 *
 * @param {Array<object>} entries Displayed entries in display order.
 * @param {object} [options]
 * @param {"narrow"|"wide"} [options.width] Width class of the list pane.
 * @param {string} [options.dateField] Entry field used for day sections (the active sort field).
 * @param {object|null} [options.previous] A previous result for the same scope; its decisions are
 *   kept for entries that are still displayed.
 * @param {object} [options.rules] Thresholds, EDITORIAL_RULES by default.
 * @returns {{width: string, dateField: string, decisions: Map, rows: Array<object>,
 *   rowIndexByEntryId: Map}}
 */
export const assignEditorialLayout = (
  entries,
  { width = EDITORIAL_WIDTHS.NARROW, dateField = "published_at", previous = null, rules } = {},
) => {
  const activeRules = rules ?? EDITORIAL_RULES
  const activeWidth = normalizeWidth(width)
  const previousDecisions =
    previous?.width === activeWidth && previous?.dateField === dateField ? previous.decisions : null
  const decisions = new Map()
  const rows = []
  const rowIndexByEntryId = new Map()
  const seenIds = new Set()

  let section = null
  let sinceFeature = 0
  let pendingPair = null

  const closePendingPair = () => {
    if (pendingPair) {
      pendingPair.closed = true
      pendingPair = null
    }
  }

  const pushEntryRow = (type, entry, image) => {
    rowIndexByEntryId.set(entry.id, rows.length)
    rows.push({ type, key: `entry-${entry.id}`, entry, image })
  }

  const openPair = (entry, image) => {
    pendingPair = {
      type: EDITORIAL_MODULES.PAIR,
      key: `pair-${entry.id}`,
      entries: [entry],
      images: [image],
      closed: false,
      index: rows.length,
    }
    rowIndexByEntryId.set(entry.id, rows.length)
    rows.push(pendingPair)
  }

  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || entry.id === undefined || entry.id === null || seenIds.has(entry.id)) {
      continue
    }
    seenIds.add(entry.id)

    const dayKey = getEditorialDayKey(entry[dateField] ?? entry.published_at)
    if (section?.dayKey !== dayKey) {
      closePendingPair()
      section = { dayKey, count: 0, leadTaken: false }
      // Every section may open with a lead.
      sinceFeature = activeRules.featureInterval[activeWidth]
      rows.push({ type: EDITORIAL_MODULES.SECTION, key: `section-${dayKey}`, dayKey })
    }

    const known = previousDecisions?.get(entry.id) ?? null
    const image = known?.image ?? getEditorialImageClass(entry, activeRules)
    let decision = known?.decision ?? null

    if (decision === null) {
      decision = pendingPair
        ? DECISIONS.PAIR_END
        : decideNewEntry({
            entry,
            image,
            rules: activeRules,
            section,
            sinceFeature,
            width: activeWidth,
          })
    }

    switch (decision) {
      case DECISIONS.PAIR_END: {
        if (pendingPair) {
          pendingPair.entries.push(entry)
          pendingPair.images.push(image)
          rowIndexByEntryId.set(entry.id, pendingPair.index)
          pendingPair = null
        } else {
          // Its first tile is gone (muted or filtered out): keep the tile on its own.
          openPair(entry, image)
          closePendingPair()
        }
        break
      }
      case DECISIONS.PAIR_START: {
        closePendingPair()
        openPair(entry, image)
        sinceFeature = 0
        break
      }
      case DECISIONS.LEAD: {
        closePendingPair()
        pushEntryRow(EDITORIAL_MODULES.LEAD, entry, image)
        section.leadTaken = true
        sinceFeature = 0
        break
      }
      default: {
        closePendingPair()
        pushEntryRow(
          decision === DECISIONS.BRIEF ? EDITORIAL_MODULES.BRIEF : EDITORIAL_MODULES.ROW,
          entry,
          image,
        )
        sinceFeature += 1
      }
    }

    section.count += 1
    decisions.set(entry.id, { decision, image })
  }

  return { width: activeWidth, dateField, decisions, rows, rowIndexByEntryId }
}

/** Module of one entry in a result ("lead", "row", "brief" or "pair"), or null. */
export const getEditorialModule = (result, entryId) => {
  const decision = result?.decisions.get(entryId)?.decision
  if (!decision) {
    return null
  }
  return decision === DECISIONS.PAIR_START || decision === DECISIONS.PAIR_END
    ? EDITORIAL_MODULES.PAIR
    : decision
}

/**
 * Keeps the last result per scope so callers (the list hook) get frozen decisions without holding
 * the previous result themselves. A new `scopeKey` starts a fresh assignment.
 */
export const createEditorialLayoutSession = () => {
  let last = null
  return (entries, { scopeKey = null, ...options } = {}) => {
    const previous = last !== null && last.scopeKey === scopeKey ? last.result : null
    const result = assignEditorialLayout(entries, { ...options, previous })
    last = { scopeKey, result }
    return result
  }
}
