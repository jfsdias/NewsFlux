// How tall a story of the editorial list will be on one page of an open book, from what decides it:
// its kind, its photo, its words, the width of its column and the size of the text. Nothing is
// measured, so the list can be laid out before its first paint. See
// docs/design/EDITORIAL_LIST_LAYOUT.md ("The open iPhone Duo").

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { EDITORIAL_IMAGE_CLASSES, EDITORIAL_MODULES } from "./editorial-layout.js"

const { BRIEF, LEAD, MEDIUM, SECTION } = EDITORIAL_MODULES

const INSET = 32
const ROOT_SIZE = 16
// The time beside a source's name, as most stories have it: "12 h", or in full on a lead. Always the
// same one, so a page does not change as its stories grow old.
const SHORT_TIME = "12 h"
const LONG_TIME = "12 hours ago"

// The advance of a glyph, in ems of the system font; its weights differ by a hundredth or two.
/** @type {Array<[RegExp, number]>} */
const ADVANCES = [
  [/[ijlíI|]/u, 0.25],
  [/[.,:;'’·!]/u, 0.3],
  [/[ftr()]/u, 0.38],
  [/[1“”-]/u, 0.47],
  [/[mM—]/u, 0.88],
  [/[W%]/u, 0.97],
  [/w/u, 0.79],
  [/[CDGHNOQU]/u, 0.73],
  [/[\p{Lu}\d]/u, 0.64],
  [/[bdghnopqu]/u, 0.6],
  [
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}]/u,
    1,
  ],
]
const OTHER_ADVANCE = 0.55
const SPACE = 0.25

/** @type {Map<string, number>} */
const advances = new Map()
const getAdvance = (/** @type {string} */ glyph) => {
  const known = advances.get(glyph)
  if (known !== undefined) {
    return known
  }
  const advance = ADVANCES.find(([glyphs]) => glyphs.test(glyph))?.[1] ?? OTHER_ADVANCE
  advances.set(glyph, advance)
  return advance
}

const getTextWidth = (/** @type {string} */ text, /** @type {number} */ size) => {
  let width = 0
  for (const glyph of text) {
    width += glyph === " " ? SPACE : getAdvance(glyph)
  }
  return width * size
}

/**
 * The lines a text takes, broken between words, or inside one that is wider than the column.
 *
 * @param {string} text
 * @param {{ size: number, start?: number, width: number }} box `start`: what the first line already
 *   holds (the dot of an unread story, the mark of its source).
 */
export const countLines = (text, { size, start = 0, width }) => {
  const words = text.trim().split(/\s+/u).filter(Boolean)
  let lines = 1
  let used = start
  let isLineEmpty = true
  for (const word of words) {
    const wordWidth = getTextWidth(word, size)
    const gap = isLineEmpty ? 0 : SPACE * size
    if (used + gap + wordWidth <= width) {
      used += gap + wordWidth
    } else if (wordWidth <= width) {
      lines += 1
      used = wordWidth
    } else {
      // It breaks where the column ends: after a word it starts a line of its own.
      const filled = (isLineEmpty ? used : 0) + wordWidth
      lines += Math.ceil(filled / width) - (isLineEmpty ? 1 : 0)
      used = filled % width
    }
    isLineEmpty = false
  }
  return lines
}

/** The line over a lead's or a medium's headline: the source, and the time with its ⋯ beside it. */
const getCardMetaHeight = (source, { scale, time, width }) => {
  const size = 13 * scale
  const mark = 27
  const actions = 44
  const trailing = getTextWidth(time, size) + actions
  if (mark + getTextWidth(source, size) + 8 + trailing <= width) {
    return actions
  }
  const lines = countLines(source, { size, width: width - mark })
  return Math.max(20, lines * size * 1.35) + 8 + actions
}

/** The deck under a lead's headline: the first candidate that fits two lines, or none. */
const getDeckHeight = ({ cardDeckCandidates, cardDeckFallback }, { scale, width }) => {
  for (const candidate of [...(cardDeckCandidates ?? []), cardDeckFallback]) {
    if (candidate?.text) {
      const lines = countLines(candidate.text, { size: 15 * scale, width })
      if (lines <= 2) {
        return 10 + lines * 21.75 * scale
      }
    }
  }
  return 0
}

/** The first lines of its text that a story without a photo shows. */
const getExcerptHeight = ({ previewLongText, previewText }, { lineHeight, most, scale, width }) => {
  const text = previewText || previewLongText
  return text
    ? 10 + Math.min(most, countLines(text, { size: 15 * scale, width })) * 15 * lineHeight * scale
    : 0
}

const hasPhoto = (/** @type {Record<string, any>} */ { image }) =>
  Boolean(image) && image !== EDITORIAL_IMAGE_CLASSES.NONE

const getMediumPhotoSize = (/** @type {number} */ width) => Math.min((width - INSET) * 0.32, 144)

const estimateLead = ({ entry, source, title }, { photo, scale, width }) => {
  const room = width - INSET - (photo ? 0 : INSET)
  const meta = getCardMetaHeight(source, { scale, time: LONG_TIME, width: room })
  const headline = countLines(title, { size: 22 * scale, width: room - 12 }) * 28 * scale
  const text = photo
    ? getDeckHeight(entry, { scale, width: room })
    : getExcerptHeight(entry, { lineHeight: 1.45, most: 3, scale, width: room })
  const cover = photo ? ((width - INSET) * 9) / 16 + 12 : 10
  return 28 + cover + meta + 10 + headline + text + 10 + 18 + 12
}

const estimateMedium = ({ entry, source, title }, { photo, scale, width }) => {
  const photoSize = photo ? getMediumPhotoSize(width) : 0
  const room = width - INSET - (photo ? photoSize + 12 : INSET)
  const meta = getCardMetaHeight(source, { scale, time: SHORT_TIME, width: room })
  const headline = countLines(title, { size: 19 * scale, width: room - 12 }) * 25 * scale
  const text = photo ? 0 : getExcerptHeight(entry, { lineHeight: 1.5, most: 2, scale, width: room })
  const copy = (photo ? 12 : 10) + meta + 10 + headline + text + 10 + 18 + 12
  return 24 + Math.max(photoSize, copy)
}

const estimateBrief = ({ source, title }, { scale, width }) => {
  const room = width - INSET
  const metaRoom = room - 36
  const mark = 22
  const size = 13 * scale
  const sourceWidth = getTextWidth(source, size)
  const time = 6 + 4 + 6 + getTextWidth(SHORT_TIME, size)
  let meta = 1
  if (mark + sourceWidth + time > metaRoom) {
    // The mark, the name and the time each go down a line when they do not fit after the last one.
    const nameLines = countLines(source, { size, width: metaRoom })
    meta = (mark + sourceWidth > metaRoom ? 1 : 0) + nameLines
    const isTimeBeside = nameLines === 1 && sourceWidth + time <= metaRoom
    meta += isTimeBeside ? 0 : 1
  }
  const headline = countLines(title, { size: 14 * scale, width: room })
  return Math.max(44, 22 + (meta * 18 + headline * 20) * scale + (meta - 1) * 6)
}

const estimateRow = ({ source, title }, { photo, scale, width }) => {
  const room = width - INSET - (photo ? 88 : 0)
  const meta = countLines(`${source} · ${SHORT_TIME.replace(" ", "\u00A0")}`, {
    size: 13 * scale,
    start: 22,
    width: room - 36,
  })
  const headline = countLines(title, { size: 17 * scale, start: 14, width: room })
  // The source's mark makes its line a little taller.
  const mark = Math.max(0, 4.6 - (scale - 1) * 4.6)
  return Math.max(photo ? 100 : 44, 24 + (meta * 18 + headline * 22) * scale + mark + 6)
}

/**
 * The height of an editorial row on a page `width` px wide, with `rem` px to the root's em.
 *
 * @param {Record<string, any>} row
 * @param {number} width
 * @param {number} [rem]
 */
export const estimateRowHeight = (row, width, rem = ROOT_SIZE) => {
  if (row.type === SECTION) {
    return 26 + 16 * (rem / ROOT_SIZE)
  }
  const { entry = {}, type } = row
  const story = { entry, source: entry.feed?.title ?? "", title: entry.title ?? "" }
  const metrics = { photo: hasPhoto(row), scale: rem / ROOT_SIZE, width }
  switch (type) {
    case BRIEF: {
      return estimateBrief(story, metrics)
    }
    case LEAD: {
      return estimateLead(story, metrics)
    }
    case MEDIUM: {
      return estimateMedium(story, metrics)
    }
    default: {
      return estimateRow(story, metrics)
    }
  }
}

/**
 * How much taller a row's photo may grow to even two pages out: a lead's from 16:9 to 4:3, so that
 * its headline stays on the first screen; a medium's to half as tall again. A row's small square
 * never does.
 *
 * @param {Record<string, any>} row
 * @param {number} width
 */
export const getPhotoGrowth = (row, width) => {
  if (!hasPhoto(row)) {
    return 0
  }
  if (row.type === LEAD) {
    return ((width - INSET) * 3) / 16
  }
  return row.type === MEDIUM ? getMediumPhotoSize(width) / 2 : 0
}

/**
 * The height of a story in the block of what is not news: its card, with the reason under it.
 *
 * @param {Record<string, any>} entry
 * @param {{ hideSource: boolean, rem?: number, width: number }} options
 */
export const estimateAsideHeight = (entry, { hideSource, rem = ROOT_SIZE, width }) => {
  const scale = rem / ROOT_SIZE
  const covers = entry.coverCardCandidates ?? entry.coverCandidates ?? []
  const photo = Boolean(covers.length > 0 || entry.coverSource)
  const room = width - 40 - (photo ? 120 : 36)
  const headline = countLines(entry.title ?? "", { size: 18 * scale, width: room }) * 24 * scale
  const source = hideSource ? "" : (entry.feed?.title ?? "")
  const meta =
    countLines(`${source} ${SHORT_TIME}`, { size: 13 * scale, start: 23, width: room }) * 18 * scale
  // Its label, the reason and the button, on two lines.
  const reason = 58
  return 22 + Math.max(photo ? 104 : 0, headline + 10 + meta) + reason
}

/**
 * The height of that block's own row: its name, and how many of each kind it holds.
 *
 * @param {string} breakdown
 * @param {{ rem?: number, width: number }} options
 */
export const estimateAsideToggleHeight = (breakdown, { rem = ROOT_SIZE, width }) => {
  const scale = rem / ROOT_SIZE
  const lines = countLines(breakdown, { size: 13 * scale, width: width - 68 })
  return 28 + (21 + lines * 18) * scale
}
