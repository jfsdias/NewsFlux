import classNames from "classnames"

/** A row of the list while selecting: the checkbox, and the story beside it. */
const ArticleSelectionShell = ({
  children,
  disabled,
  entryId,
  label,
  selected,
  onCheckboxFocus,
  onToggle,
}) => (
  <div
    className={classNames("article-entry-shell article-entry-shell-selection-mode", {
      "bulk-selection-selected": selected,
    })}
  >
    <label className="article-selection-checkbox-target">
      <input
        data-bulk-entry-checkbox
        aria-label={label}
        checked={selected}
        className="article-selection-checkbox"
        data-bulk-entry-id={entryId}
        disabled={disabled}
        type="checkbox"
        onChange={() => onToggle?.(entryId)}
        onClick={(event) => event.stopPropagation()}
        onFocus={() => onCheckboxFocus?.(entryId)}
      />
      <span className="a11y-visually-hidden">{label}</span>
    </label>
    {children}
  </div>
)

export default ArticleSelectionShell
