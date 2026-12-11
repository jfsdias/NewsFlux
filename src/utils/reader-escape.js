const READER_TRANSIENT_SELECTOR = ".article-content .arco-dropdown-popup-visible"
// The Aa, More and summary sheets, and the first-run coach mark, are portalled out of
// .article-content; while one is mounted Escape belongs to it (closing it must not also leave
// the article).
const READER_SHEET_SELECTOR = ".reader-sheet-wrap, .summary-sheet-wrap, .reader-coach-wrap"

const shouldDeferReaderEscape = (event, documentRef = globalThis.document) =>
  Boolean(
    event?.defaultPrevented ||
    documentRef?.querySelector?.(READER_TRANSIENT_SELECTOR) ||
    documentRef?.querySelector?.(READER_SHEET_SELECTOR),
  )

export default shouldDeferReaderEscape
