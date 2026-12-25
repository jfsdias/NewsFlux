/** The checkbox of a story while selecting. Its label fills the column beside the story. */
const ArticleSelectionCheckbox = ({ checked, disabled, entryId, label, onFocus, onToggle }) => (
  <label className="article-selection-checkbox-target">
    <input
      data-bulk-entry-checkbox
      aria-label={label}
      checked={checked}
      className="article-selection-checkbox"
      data-bulk-entry-id={entryId}
      disabled={disabled}
      type="checkbox"
      onChange={() => onToggle?.(entryId)}
      onClick={(event) => event.stopPropagation()}
      onFocus={() => onFocus?.(entryId)}
    />
    <span className="a11y-visually-hidden">{label}</span>
  </label>
)

export default ArticleSelectionCheckbox
