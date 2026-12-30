/**
 * The middle of a page footer: where the reader is ("Cities · 1 / 7"; nothing at the end), and over
 * it, while it shows, the undo toast (`children`), which so never covers a story. It has the height
 * of the longest of all the pages' `texts` on every page: a footer that changed its height with the
 * text or the toast would change the page's, and cut the pages again under the reader.
 */
const PageFooterCentre = ({ children = null, index, texts }) => {
  const longest = Math.max(0, ...texts.map(({ length }) => length))
  return (
    <div className="mag-footer-centre" data-covered={children ? true : undefined}>
      <span
        aria-hidden="true"
        className="mag-page-indicator"
        data-text={texts.find(({ length }) => length === longest)}
      />
      <p className="mag-page-indicator" data-testid="magazine-indicator">
        {texts[index]}
      </p>
      {children}
    </div>
  )
}

export default PageFooterCentre
