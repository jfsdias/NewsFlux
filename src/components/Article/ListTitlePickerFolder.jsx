import { IconDown } from "@arco-design/web-react/icon"
import { useId } from "react"

/**
 * A folder in the title menu. Its row goes to the folder's list in one tap; the down arrow at its
 * end opens its sources in place, right under it. A folder with no source to show has no arrow.
 */
const ListTitlePickerFolder = ({ children, expandable, label, open, row, onToggle }) => {
  const sourcesId = useId()

  return (
    <li>
      <div className="list-title-picker-folder-head">
        {row}
        {expandable && (
          <button
            aria-controls={sourcesId}
            aria-expanded={open}
            aria-label={label}
            className="list-title-picker-expand"
            type="button"
            onClick={onToggle}
          >
            <IconDown aria-hidden="true" />
          </button>
        )}
      </div>
      {expandable && (
        <ul
          className="list-title-picker-list list-title-picker-folder-sources"
          hidden={!open}
          id={sourcesId}
        >
          {children}
        </ul>
      )}
    </li>
  )
}

export default ListTitlePickerFolder
