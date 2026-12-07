const READER_TRANSIENT_SELECTOR = ".article-content .arco-dropdown-popup-visible"
// The Aa sheet is portalled out of .article-content; while it is mounted Escape belongs to it.
const READER_SHEET_SELECTOR = ".reader-sheet-wrap"

const shouldDeferReaderEscape = (event, documentRef = globalThis.document) =>
  Boolean(
    event?.defaultPrevented ||
    documentRef?.querySelector?.(READER_TRANSIENT_SELECTOR) ||
    documentRef?.querySelector?.(READER_SHEET_SELECTOR),
  )

export default shouldDeferReaderEscape
