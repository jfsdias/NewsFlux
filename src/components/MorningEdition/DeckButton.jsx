import classNames from "classnames"

/**
 * One desk-mode deck key: a 32px icon, the label, and its keyboard accelerator ("ArrowLeft K
 * PageUp"). The hint is visual only; the button's name is its label.
 */
const DeckButton = ({ actionKey, disabled, hint, Icon, label, onClick, ref, shortcut }) => (
  <button
    ref={ref}
    aria-keyshortcuts={shortcut}
    className={classNames("morning-deck-button", `morning-deck-button--${actionKey}`)}
    disabled={disabled}
    type="button"
    onClick={onClick}
  >
    <Icon aria-hidden="true" className="morning-deck-icon" />
    <span className="morning-deck-label">{label}</span>
    <span aria-hidden="true" className="morning-deck-hint">
      {hint}
    </span>
  </button>
)

export default DeckButton
