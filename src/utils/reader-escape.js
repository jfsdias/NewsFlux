const READER_TRANSIENT_SELECTOR = ".article-content .arco-dropdown-popup-visible"
// The Aa, More and summary sheets, and the first-run coach mark, are portalled out of
// .article-content; while one is mounted Escape belongs to it (closing it must not also leave
// the article).
const READER_SHEET_SELECTOR = ".reader-sheet-wrap, .summary-sheet-wrap, .reader-coach-wrap"

// Any other dialog opened from the story (mute the source, a confirmation) closes on its own Escape.
const DIALOG_SELECTOR = '[role="dialog"]'

const shouldDeferReaderEscape = (event, documentRef = globalThis.document) =>
  Boolean(
    event?.defaultPrevented ||
    event?.target?.closest?.(DIALOG_SELECTOR) ||
    documentRef?.querySelector?.(READER_TRANSIENT_SELECTOR) ||
    documentRef?.querySelector?.(READER_SHEET_SELECTOR),
  )

export default shouldDeferReaderEscape
