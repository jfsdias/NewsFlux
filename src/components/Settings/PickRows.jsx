import { useStore } from "@nanostores/react"
import classNames from "classnames"

import { polyglotState } from "@/hooks/useLanguage"

/**
 * The shared checkbox-row list of a Settings picker (the bottom bar's destinations, the list
 * rail's buttons): one labelled checkbox row per key, with the action's own icon. Extracted
 * from BottomBarPicker.jsx so both pickers render the same rows; each picker passes its own test
 * id prefix and its own lock rule.
 */
/**
 * @param {Object} props
 * @param {(key: string, checked: boolean) => boolean} [props.disabledRow]
 * @param {string} props.groupLabel
 * @param {string} props.groupTestId
 * @param {string} [props.hintId]
 * @param {(key: string) => void} props.onToggle
 * @param {Array<{ key: string, Icon: import("react").ComponentType<{ className?: string, "aria-hidden"?: boolean | string }>, labelKey: string }>} props.rows
 * @param {string[]} props.selected
 * @param {string} props.testIdPrefix
 */
const PickRows = ({
  disabledRow,
  groupLabel,
  groupTestId,
  hintId,
  onToggle,
  rows,
  selected,
  testIdPrefix,
}) => {
  const { polyglot } = useStore(polyglotState)

  return (
    <div
      aria-label={groupLabel}
      className="bottom-bar-picker-rows"
      data-testid={groupTestId}
      role="group"
    >
      {rows.map(({ key, Icon, labelKey }) => {
        const checked = selected.includes(key)
        const disabled = disabledRow ? disabledRow(key, checked) : false
        const label = polyglot.t(labelKey)

        return (
          <label
            key={key}
            data-nav-key={key}
            className={classNames("bottom-bar-picker-row", {
              "bottom-bar-picker-row-on": checked,
              "bottom-bar-picker-row-disabled": disabled,
            })}
          >
            <input
              aria-describedby={disabled ? hintId : undefined}
              checked={checked}
              className="bottom-bar-picker-checkbox"
              data-testid={`${testIdPrefix}-${key}`}
              disabled={disabled}
              type="checkbox"
              onChange={() => onToggle(key)}
            />
            <Icon aria-hidden="true" className="bottom-bar-picker-icon" />
            <span className="bottom-bar-picker-label">{label}</span>
          </label>
        )
      })}
    </div>
  )
}

export default PickRows
