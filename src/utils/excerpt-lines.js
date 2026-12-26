// How many lines of a story's excerpt a list shows (DESIGN.md §5.1): the reader's choice for its
// source, else the layout's own number. Pure helpers only: native Node ESM tests import this file.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import { sanitizeSourceChoices, setSourceChoice } from "./source-choices.js"
/* eslint-enable import/extensions */

const EXCERPT_LINES_AUTO = "auto"
export const EXCERPT_LINES_CHOICES = Object.freeze([EXCERPT_LINES_AUTO, 0, 1, 2, 3, 4])
const MAX_EXCERPT_LINES = 4

// Without a photo the excerpt is all there is under a headline: two lines, unless asked otherwise.
const TEXT_ONLY_LINES = 2

const isStoredChoice = (choice) =>
  choice !== EXCERPT_LINES_AUTO && EXCERPT_LINES_CHOICES.includes(choice)

/** The whole sentences that fit, for a list that shows three or four lines; "" when none does. */
export const keepWholeSentences = (text, maxLength) =>
  text.length <= maxLength
    ? text
    : (text.slice(0, maxLength + 1).match(/^.*[.!?](?=\s)/su)?.[0] ?? "")

/** The `excerptLinesBySource` setting: a source id with its number of lines. */
export const sanitizeExcerptLines = (value, fallback) =>
  sanitizeSourceChoices(value, isStoredChoice, fallback)

export const getExcerptLinesChoice = (choices, sourceId) => choices[sourceId] ?? EXCERPT_LINES_AUTO

export const setExcerptLinesChoice = (choices, sourceId, choice) =>
  setSourceChoice(choices, sourceId, choice, isStoredChoice)

/**
 * The lines to show, 0 for none.
 *
 * @param {object} story
 * @param {Record<string, number>} story.choices - The `excerptLinesBySource` setting.
 * @param {boolean} story.hasImage
 * @param {number} story.lines - What the layout shows when nothing was chosen for the source.
 * @param {number} [story.max] - The most the layout has room for: it cuts a choice, never raises it.
 * @param {number | string} story.sourceId
 * @param {number} [story.textLines] - The most a story without a photo shows unless asked otherwise.
 */
export const excerptLinesFor = ({
  choices,
  hasImage,
  lines,
  max = MAX_EXCERPT_LINES,
  sourceId,
  textLines = TEXT_ONLY_LINES,
}) => Math.min(max, choices[sourceId] ?? (hasImage ? lines : Math.min(textLines, lines)))
