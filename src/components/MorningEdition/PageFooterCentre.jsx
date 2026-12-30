// The last page of each folder: with the numbers left out, a folder's pages read the same.
const longestOfEachFolder = (texts) => [
  ...new Map(texts.map((text) => [text.replaceAll(/\d+/gu, ""), text])).values(),
]

/**
 * The middle of a page footer: where the reader is ("Cities · 1 / 7"; nothing at the end), and over
 * it, while it shows, the undo toast (`children`), which so never covers a story. On every page it
 * has the height that the tallest of all the pages' `texts` needs: a footer that changed its height
 * with the text or the toast would change the page's, and cut the pages again under the reader.
 */
const PageFooterCentre = ({ children = null, index, texts }) => (
  <div className="mag-footer-centre" data-covered={children ? true : undefined}>
    {longestOfEachFolder(texts).map((text) => (
      <span key={text} aria-hidden="true" className="mag-page-indicator" data-text={text} />
    ))}
    <p className="mag-page-indicator" data-testid="magazine-indicator">
      {texts[index]}
    </p>
    {children}
  </div>
)

export default PageFooterCentre
