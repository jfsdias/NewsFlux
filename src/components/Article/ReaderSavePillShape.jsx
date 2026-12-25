// The labelled Save button's box without the button, out of sight: its width decides what fits in
// the bar before the bar is laid out. Both labels are CSS content, so no text is added to the page.
const ReaderSavePillShape = ({ labels, ref }) => (
  <span ref={ref} aria-hidden="true" className="reader-pill reader-pill--shape">
    <span className="reader-rail__icon" />
    <span className="reader-pill__label" data-other={labels.saved} data-shape={labels.unsaved} />
  </span>
)

export default ReaderSavePillShape
