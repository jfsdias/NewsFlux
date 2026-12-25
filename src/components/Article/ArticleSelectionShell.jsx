import classNames from "classnames"
import { forwardRef } from "react"

/**
 * A row of the list while selecting: the checkbox, and the story beside it. The ref and the rest of
 * the props go to the element, because the menu of the row opens through them and beside it.
 *
 * @type {import("react").ForwardRefExoticComponent<Record<string, any>>}
 */
const ArticleSelectionShell = forwardRef(function ArticleSelectionShell(
  {
    children,
    className,
    disabled,
    entryId,
    label,
    selected,
    onCheckboxFocus,
    onToggle,
    ...rowProps
  },
  ref,
) {
  return (
    <div
      {...rowProps}
      ref={ref}
      className={classNames(
        "article-entry-shell article-entry-shell-selection-mode",
        { "bulk-selection-selected": selected },
        className,
      )}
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
})

export default ArticleSelectionShell
