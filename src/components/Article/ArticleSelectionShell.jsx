import classNames from "classnames"

/**
 * A row of the list while selecting: the checkbox, and the story beside it. The rest of the props go
 * to the element, because the menu of the row opens through them.
 */
const ArticleSelectionShell = ({
  children,
  disabled,
  entryId,
  label,
  selected,
  onCheckboxFocus,
  onToggle,
  className,
  ...rowProps
}) => (
  <div
    {...rowProps}
    className={classNames("article-entry-shell article-entry-shell-selection-mode", className, {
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
