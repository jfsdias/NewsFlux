import "./RailActionCell.css"

/**
 * A button of a rail with its name written under it, in the list's rail and in the reader's. The
 * rail says whether the words are drawn (`data-rail-words`); without them the cell takes no box.
 * It is there either way, so the button is not mounted again when the words come or go.
 *
 * @param {{ children: import("react").ReactNode, hidden?: boolean, word?: string | null }} props
 */
const RailActionCell = ({ children, hidden = false, word = null }) => (
  <span className="rail-action-cell" hidden={hidden}>
    {children}
    {word && (
      <span aria-hidden="true" className="rail-action-word">
        {word}
      </span>
    )}
  </span>
)

export default RailActionCell
